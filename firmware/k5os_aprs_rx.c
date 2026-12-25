#include "k5os_aprs_rx.h"

#include <string.h>

#ifndef K5OS_HOST_TEST
#include "audio.h"
#include "driver/bk4819.h"
#include "driver/bk4819-regs.h"
#include "driver/keyboard.h"
#include "driver/st7565.h"
#include "driver/system.h"
#include "external/printf/printf.h"
#include "k5os_aprs.h"
#include "misc.h"
#include "ui/helper.h"
#else
extern uint16_t K5OS_AX25_Crc16(const uint8_t *data, uint16_t len);
#endif

#define K5OS_FSK_IRQ_MASK   (0x0001u | 0x0002u | 0x0010u | 0x0020u) /* SQUELCH_LOST/FOUND, FSK_RX_SYNC/FIN/FIFO */
#define K5OS_RX_MAX_FRAME   160u

typedef struct {
    uint8_t  prev_raw;
    uint8_t  ones;
    uint8_t  shift;
    uint8_t  bit_cnt;
    bool     in_frame;
    uint16_t len;
    uint8_t  buf[K5OS_RX_MAX_FRAME];
} hdlc_rx_t;

static hdlc_rx_t s_hdlc;
static K5OS_AprsInboxEntry_t s_inbox[K5OS_INBOX_SIZE];
static uint8_t s_inbox_count = 0;

uint8_t K5OS_APRS_RX_GetCount(void) { return s_inbox_count; }

const K5OS_AprsInboxEntry_t *K5OS_APRS_RX_GetEntry(uint8_t idx)
{
    return (idx < s_inbox_count) ? &s_inbox[idx] : NULL;
}

static void hdlc_reset(void)
{
    s_hdlc.in_frame = false;
    s_hdlc.ones = 0;
    s_hdlc.shift = 0;
    s_hdlc.bit_cnt = 0;
    s_hdlc.len = 0;
}

uint16_t K5OS_APRS_RX_FeedBit(uint8_t raw_bit, uint8_t *out_frame, uint16_t out_cap)
{
    /* NRZI decode: transition = 0, no transition = 1 */
    const uint8_t bit = (raw_bit == s_hdlc.prev_raw) ? 1u : 0u;
    s_hdlc.prev_raw = raw_bit & 1u;

    if (bit) {
        s_hdlc.ones++;
        if (s_hdlc.ones >= 7u) {
            hdlc_reset();
            return 0u;
        }
    } else {
        if (s_hdlc.ones == 6u) {
            /* HDLC flag 0x7E */
            uint16_t done = 0u;
            if (s_hdlc.in_frame && s_hdlc.len >= 17u) {
                const uint16_t plen = (uint16_t)(s_hdlc.len - 2u);
                const uint16_t got_fcs = (uint16_t)s_hdlc.buf[plen] | ((uint16_t)s_hdlc.buf[plen + 1u] << 8);
                if (got_fcs == K5OS_AX25_Crc16(s_hdlc.buf, plen) && out_frame && plen <= out_cap) {
                    memcpy(out_frame, s_hdlc.buf, plen);
                    done = plen;
                }
            }
            s_hdlc.in_frame = true;
            s_hdlc.ones = 0;
            s_hdlc.shift = 0;
            s_hdlc.bit_cnt = 0;
            s_hdlc.len = 0;
            return done;
        }
        if (s_hdlc.ones == 5u) {
            /* Stuffed zero bit — discard */
            s_hdlc.ones = 0;
            return 0u;
        }
        s_hdlc.ones = 0;
    }

    if (!s_hdlc.in_frame) return 0u;
    s_hdlc.shift = (uint8_t)((s_hdlc.shift >> 1) | (bit ? 0x80u : 0x00u));
    s_hdlc.bit_cnt++;
    if (s_hdlc.bit_cnt == 8u) {
        s_hdlc.bit_cnt = 0;
        if (s_hdlc.len < K5OS_RX_MAX_FRAME) {
            s_hdlc.buf[s_hdlc.len++] = s_hdlc.shift;
        } else {
            hdlc_reset();
        }
    }
    return 0u;
}

static void parse_and_store_ax25(const uint8_t *frame, uint16_t len)
{
    if (len < 16u) return;
    /* Find end of AX.25 address field (bit 0 == 1) */
    uint16_t pos = 0u;
    char src[10] = { 0 };
    uint8_t addr_idx = 0u;
    while (pos + 7u <= len) {
        const uint8_t *a = frame + pos;
        if (addr_idx == 1u) {
            uint8_t n = 0u;
            for (uint8_t i = 0; i < 6u; i++) {
                const char c = (char)(a[i] >> 1);
                if (c != ' ' && n < 6u) src[n++] = c;
            }
            const uint8_t ssid = (uint8_t)((a[6] >> 1) & 0x0Fu);
            if (ssid > 0u && n < 7u) {
                src[n++] = '-';
                if (ssid >= 10u && n < 9u) {
                    src[n++] = '1';
                    src[n++] = (char)('0' + (ssid - 10u));
                } else if (n < 9u) {
                    src[n++] = (char)('0' + ssid);
                }
            }
            src[n] = '\0';
        }
        pos += 7u;
        addr_idx++;
        if (a[6] & 1u) break;
    }
    if (src[0] == '\0' || pos + 2u > len) return;
    /* Skip UI control (0x03) and PID (0xF0) */
    if (frame[pos] != 0x03u || frame[pos + 1u] != 0xF0u) return;
    pos += 2u;

    /* Shift inbox down (newest at index 0) */
    if (s_inbox_count < K5OS_INBOX_SIZE) s_inbox_count++;
    for (int i = (int)s_inbox_count - 1; i > 0; i--) {
        s_inbox[i] = s_inbox[i - 1];
    }
    strncpy(s_inbox[0].call, src, sizeof(s_inbox[0].call) - 1u);
    s_inbox[0].call[sizeof(s_inbox[0].call) - 1u] = '\0';
    uint8_t tlen = 0u;
    while (pos < len && tlen < sizeof(s_inbox[0].text) - 1u) {
        const char ch = (char)frame[pos++];
        if (ch >= 0x20 && ch < 0x7F) s_inbox[0].text[tlen++] = ch;
    }
    s_inbox[0].text[tlen] = '\0';
}

#ifndef K5OS_HOST_TEST
static bool s_rx_armed = false;
static bool s_capturing = false;
static uint8_t s_idle_ticks = 0;

void K5OS_APRS_RX_Arm(void)
{
    hdlc_reset();
    s_capturing = false;
    s_idle_ticks = 0;
    BK4819_WriteRegister(BK4819_REG_51, 0u);
    /* Proven BK4819 raw bit-pipe setup (from fanlessfan/UV-K5-APRS) */
    BK4819_WriteRegister(BK4819_REG_58,
        (1u << 13) | (7u << 10) | (3u << 8) | (3u << 6) | (1u << 1) | 1u);
    BK4819_WriteRegister(BK4819_REG_5A, 0xFEFEu); /* NRZI 0x7E flag-run sync */
    BK4819_WriteRegister(BK4819_REG_5C, 0xAA30u); /* hardware CRC off */
    BK4819_WriteRegister(BK4819_REG_5D, (uint16_t)(239u << 8));
    BK4819_WriteRegister((BK4819_REGISTER_t)0x5Eu, (64u << 3) | 4u);
    const uint16_t mask = BK4819_ReadRegister(BK4819_REG_3F);
    BK4819_WriteRegister(BK4819_REG_3F, (uint16_t)(mask | 0xF000u));
    BK4819_WriteRegister(BK4819_REG_59, 0x4000u); /* clear RX FIFO */
    BK4819_WriteRegister(BK4819_REG_59, 0x1000u); /* FSK RX enable */
    s_rx_armed = true;
}

void K5OS_APRS_RX_Stop(void)
{
    if (!s_rx_armed) return;
    BK4819_WriteRegister(BK4819_REG_59, 0u);
    BK4819_WriteRegister(BK4819_REG_58, 0u);
    s_rx_armed = false;
    s_capturing = false;
}

static bool drain_fifo_words(uint8_t words)
{
    bool got = false;
    uint8_t frame[K5OS_RX_MAX_FRAME];
    while (words--) {
        const uint16_t w = BK4819_ReadRegister(BK4819_REG_5F);
        for (uint8_t half = 0u; half < 2u; half++) {
            const uint8_t b = (uint8_t)(half ? (w >> 8) : w);
            for (int8_t i = 7; i >= 0; i--) {
                const uint16_t flen = K5OS_APRS_RX_FeedBit((uint8_t)((b >> i) & 1u), frame, sizeof(frame));
                if (flen > 0u) {
                    parse_and_store_ax25(frame, flen);
                    got = true;
                }
            }
        }
    }
    return got;
}

bool K5OS_APRS_RX_Poll(void)
{
    if (!s_rx_armed) return false;
    uint16_t raw = 0u;
    for (uint8_t i = 0; i < 4u; i++) {
        if (!(BK4819_ReadRegister(BK4819_REG_0C) & 1u)) break;
        BK4819_WriteRegister(BK4819_REG_02, 0u);
        raw |= BK4819_ReadRegister(BK4819_REG_02);
    }
    bool got = false;
    if (raw & 0x3000u) {
        s_capturing = true;
        s_idle_ticks = 0;
        got = drain_fifo_words(4u);
    } else if (s_capturing) {
        s_idle_ticks++;
        if (s_idle_ticks >= 4u) {
            got = drain_fifo_words(4u);
            s_capturing = false;
            s_idle_ticks = 0;
            BK4819_WriteRegister(BK4819_REG_59, 0x4000u);
            BK4819_WriteRegister(BK4819_REG_59, 0x1000u);
        }
    }
    if (got) {
        gBeepToPlay = BEEP_500HZ_60MS_DOUBLE_BEEP_OPTIONAL;
        gUpdateDisplay = true;
    }
    return got;
}

void K5OS_APRS_RX_ShowInbox(void)
{
    UI_DisplayClear();
    char line[24];
    sprintf(line, "APRS RX (%u/%u)", (unsigned int)s_inbox_count, (unsigned int)K5OS_INBOX_SIZE);
    UI_PrintStringSmallNormal(line, 0, 127, 0);
    for (uint8_t x = 0; x < LCD_WIDTH; x++) gFrameBuffer[0][x] |= 0x80u;
    if (s_inbox_count == 0u) {
        UI_PrintStringSmallNormal("No frames yet", 0, 127, 3);
        UI_PrintStringSmallNormal("Press F+4 to arm", 0, 127, 4);
    } else {
        for (uint8_t i = 0; i < s_inbox_count && i < 3u; i++) {
            sprintf(line, "%s", s_inbox[i].call);
            line[17] = '\0';
            UI_PrintStringSmallNormal(line, 2, 127, (uint8_t)(1u + i * 2u));
            strncpy(line, s_inbox[i].text, 17u);
            line[17] = '\0';
            UI_PrintStringSmallNormal(line, 2, 127, (uint8_t)(2u + i * 2u));
        }
    }
    ST7565_BlitFullScreen();
    K5OS_APRS_RX_Arm();
    /* Keep listening until user presses EXIT */
    while (1) {
        K5OS_APRS_RX_Poll();
        const KEY_Code_t k = KEYBOARD_Poll();
        if (k == KEY_EXIT || k == KEY_STAR) {
            break;
        }
        SYSTEM_DelayMs(20);
    }
    K5OS_APRS_RX_Stop();
    gUpdateStatus = true;
    gUpdateDisplay = true;
}
#endif
