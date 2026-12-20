#ifndef K5OS_APRS_H
#define K5OS_APRS_H

#include <stdbool.h>
#include <stdint.h>

#define K5OS_APRS_MAX_FRAME_BYTES  192u
#define K5OS_APRS_MAX_BITSTREAM    320u

typedef struct {
    char    call[7];   /* Space-padded or NUL-terminated uppercase ASCII */
    uint8_t ssid;      /* 0..15 */
} K5OS_AX25_Addr_t;

/**
 * Compute AX.25 FCS (CRC-16/X.25, reflected poly 0x8408).
 */
uint16_t K5OS_AX25_Crc16(const uint8_t *data, uint16_t len);

/**
 * Build a complete AX.25 UI frame (addresses + control 0x03 + PID 0xF0 + info + FCS).
 * Returns total byte length written, or 0 if buffer is too small.
 */
uint16_t K5OS_AX25_BuildUIFrame(
    const K5OS_AX25_Addr_t *dest,
    const K5OS_AX25_Addr_t *src,
    const K5OS_AX25_Addr_t *path,
    uint8_t                 path_len,
    const uint8_t          *info,
    uint16_t                info_len,
    uint8_t                *out,
    uint16_t                out_cap);

/**
 * Bit-stuff and NRZI-encode an AX.25 frame wrapped in HDLC 0x7E flags.
 * Returns total bit count emitted into out_bits (MSB-first within each byte),
 * or 0 on overflow.
 */
uint16_t K5OS_APRS_EncodeNRZI(
    const uint8_t *frame,
    uint16_t       frame_len,
    uint8_t        preamble_flags,
    uint8_t        tail_flags,
    uint8_t       *out_bits,
    uint16_t       out_cap_bytes);

/**
 * Format an uncompressed APRS position beacon without float or printf:
 *   "!DDMM.hhN/DDDMM.hhW<symbol_code><comment>"
 * lat_e4/lon_e4 are signed degrees * 10000 (e.g. 52.5200 N -> 525200).
 * Returns bytes written (not NUL-terminated).
 */
uint16_t K5OS_APRS_FormatPosition(
    int32_t     lat_e4,
    int32_t     lon_e4,
    char        sym_table,
    char        sym_code,
    const char *comment,
    char       *out,
    uint16_t    out_cap);

#endif /* K5OS_APRS_H */
