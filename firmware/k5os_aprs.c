#include "k5os_aprs.h"

#include <string.h>

static void encode_addr(const K5OS_AX25_Addr_t *addr, bool is_last, uint8_t out[7])
{
    uint8_t i = 0;
    for (; i < 6 && addr->call[i] != '\0'; i++) {
        out[i] = (uint8_t)((uint8_t)addr->call[i] << 1);
    }
    for (; i < 6; i++) {
        out[i] = (uint8_t)(' ' << 1);
    }
    /* Reserved bits 6..5 = 11, SSID in bits 4..1, last-address bit in bit 0 */
    out[6] = (uint8_t)(0x60u | ((addr->ssid & 0x0Fu) << 1) | (is_last ? 0x01u : 0x00u));
}

uint16_t K5OS_AX25_Crc16(const uint8_t *data, uint16_t len)
{
    uint16_t crc = 0xFFFFu;
    for (uint16_t i = 0; i < len; i++) {
        crc ^= data[i];
        for (uint8_t b = 0; b < 8; b++) {
            if (crc & 1u) {
                crc = (uint16_t)((crc >> 1) ^ 0x8408u);
            } else {
                crc = (uint16_t)(crc >> 1);
            }
        }
    }
    return (uint16_t)(~crc);
}

uint16_t K5OS_AX25_BuildUIFrame(
    const K5OS_AX25_Addr_t *dest,
    const K5OS_AX25_Addr_t *src,
    const K5OS_AX25_Addr_t *path,
    uint8_t                 path_len,
    const uint8_t          *info,
    uint16_t                info_len,
    uint8_t                *out,
    uint16_t                out_cap)
{
    if (!dest || !src || !out) {
        return 0;
    }
    const uint16_t total = (uint16_t)((2u + path_len) * 7u + 2u + info_len + 2u);
    if (total > out_cap) {
        return 0;
    }

    uint16_t pos = 0;
    encode_addr(dest, false, out + pos);
    pos += 7;
    encode_addr(src, path_len == 0, out + pos);
    pos += 7;

    for (uint8_t i = 0; i < path_len; i++) {
        encode_addr(&path[i], (uint8_t)(i + 1u) == path_len, out + pos);
        pos += 7;
    }

    out[pos++] = 0x03u; /* UI frame */
    out[pos++] = 0xF0u; /* No layer 3 protocol */

    if (info && info_len > 0) {
        memcpy(out + pos, info, info_len);
        pos += info_len;
    }

    const uint16_t fcs = K5OS_AX25_Crc16(out, pos);
    out[pos++] = (uint8_t)(fcs & 0xFFu);
    out[pos++] = (uint8_t)((fcs >> 8) & 0xFFu);
    return pos;
}

typedef struct {
    uint8_t *buf;
    uint16_t cap_bytes;
    uint16_t bit_count;
    uint8_t  nrzi_state;
    uint8_t  ones_run;
    bool     overflow;
} BitWriter_t;

static void bw_push_raw_bit(BitWriter_t *bw, uint8_t raw_bit)
{
    if (bw->bit_count >= (uint16_t)(bw->cap_bytes * 8u)) {
        bw->overflow = true;
        return;
    }
    if (!raw_bit) {
        bw->nrzi_state ^= 1u; /* NRZI: 0 = transition, 1 = no transition */
    }
    if (bw->nrzi_state) {
        bw->buf[bw->bit_count >> 3] |= (uint8_t)(1u << (7u - (bw->bit_count & 7u)));
    }
    bw->bit_count++;
}

static void bw_push_flag(BitWriter_t *bw)
{
    const uint8_t flag = 0x7Eu;
    for (uint8_t b = 0; b < 8; b++) {
        bw_push_raw_bit(bw, (uint8_t)((flag >> b) & 1u));
    }
    bw->ones_run = 0;
}

static void bw_push_byte_stuffed(BitWriter_t *bw, uint8_t byte)
{
    for (uint8_t b = 0; b < 8; b++) {
        const uint8_t bit = (uint8_t)((byte >> b) & 1u); /* AX.25 sends LSB first */
        bw_push_raw_bit(bw, bit);
        if (bit) {
            bw->ones_run++;
            if (bw->ones_run == 5u) {
                bw_push_raw_bit(bw, 0u);
                bw->ones_run = 0;
            }
        } else {
            bw->ones_run = 0;
        }
    }
}

uint16_t K5OS_APRS_EncodeNRZI(
    const uint8_t *frame,
    uint16_t       frame_len,
    uint8_t        preamble_flags,
    uint8_t        tail_flags,
    uint8_t       *out_bits,
    uint16_t       out_cap_bytes)
{
    if (!frame || !out_bits || out_cap_bytes == 0) {
        return 0;
    }
    memset(out_bits, 0, out_cap_bytes);

    BitWriter_t bw = {
        .buf = out_bits,
        .cap_bytes = out_cap_bytes,
        .bit_count = 0,
        .nrzi_state = 0,
        .ones_run = 0,
        .overflow = false,
    };

    for (uint8_t i = 0; i < preamble_flags; i++) {
        bw_push_flag(&bw);
    }
    for (uint16_t i = 0; i < frame_len; i++) {
        bw_push_byte_stuffed(&bw, frame[i]);
    }
    for (uint8_t i = 0; i < tail_flags; i++) {
        bw_push_flag(&bw);
    }
    return bw.overflow ? 0 : bw.bit_count;
}

static void write_digits(char *out, uint32_t val, uint8_t count)
{
    for (int8_t i = (int8_t)(count - 1); i >= 0; i--) {
        out[i] = (char)('0' + (val % 10u));
        val /= 10u;
    }
}

uint16_t K5OS_APRS_FormatPosition(
    int32_t     lat_e4,
    int32_t     lon_e4,
    char        sym_table,
    char        sym_code,
    const char *comment,
    char       *out,
    uint16_t    out_cap)
{
    const uint16_t base_len = 19u; /* !DDMM.hhN/DDDMM.hhW> */
    if (!out || out_cap < base_len) {
        return 0;
    }

    const char lat_hemi = (lat_e4 >= 0) ? 'N' : 'S';
    const char lon_hemi = (lon_e4 >= 0) ? 'E' : 'W';
    const uint32_t abs_lat = (uint32_t)((lat_e4 >= 0) ? lat_e4 : -lat_e4);
    const uint32_t abs_lon = (uint32_t)((lon_e4 >= 0) ? lon_e4 : -lon_e4);

    const uint32_t lat_deg = abs_lat / 10000u;
    const uint32_t lat_min_x100 = ((abs_lat % 10000u) * 60u) / 100u;
    const uint32_t lon_deg = abs_lon / 10000u;
    const uint32_t lon_min_x100 = ((abs_lon % 10000u) * 60u) / 100u;

    uint16_t p = 0;
    out[p++] = '!';
    write_digits(out + p, lat_deg, 2);           p += 2;
    write_digits(out + p, lat_min_x100 / 100u, 2); p += 2;
    out[p++] = '.';
    write_digits(out + p, lat_min_x100 % 100u, 2); p += 2;
    out[p++] = lat_hemi;
    out[p++] = sym_table;
    write_digits(out + p, lon_deg, 3);           p += 3;
    write_digits(out + p, lon_min_x100 / 100u, 2); p += 2;
    out[p++] = '.';
    write_digits(out + p, lon_min_x100 % 100u, 2); p += 2;
    out[p++] = lon_hemi;
    out[p++] = sym_code;

    if (comment) {
        while (*comment != '\0' && p < out_cap) {
            out[p++] = *comment++;
        }
    }
    return p;
}
