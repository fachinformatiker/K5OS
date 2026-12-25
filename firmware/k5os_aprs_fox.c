/* K5OS v2.0 APRS TX/RX + Foxhunt CW Mode built cleanly on mallu-firmware APIs. */
#include "k5os_aprs_fox.h"

#include <string.h>

#include "ARMCM0.h"
#include "clock.h"
#include "driver/bk4819.h"
#include "driver/st7565.h"
#include "driver/system.h"
#include "external/printf/printf.h"
#include "gfx.h"
#include "k5os_aprs.h"
#include "settings.h"

#define K5OS_BELL202_MARK   12389u
#define K5OS_BELL202_SPACE  22713u
#define K5OS_AFSK_TICKS     40000u   /* 48 MHz / 1200 bps exact */
#define K5OS_INBOX_SIZE     8u
#define K5OS_RX_MAX_FRAME   160u

typedef struct {
    char call[10];
    char text[22];
} k5os_inbox_entry_t;

typedef struct {
    uint8_t  prev_raw;
    uint8_t  ones;
    uint8_t  shift;
    uint8_t  bit_cnt;
    bool     in_frame;
    uint16_t len;
    uint8_t  buf[K5OS_RX_MAX_FRAME];
} hdlc_rx_t;

static hdlc_rx_t          s_hdlc;
static k5os_inbox_entry_t s_inbox[K5OS_INBOX_SIZE];
static uint8_t            s_inbox_count = 0u;
static uint8_t            s_scroll = 0u;
static bool               s_rx_armed = false;
static bool               s_capturing = false;
static uint8_t            s_idle_ticks = 0u;
static bool               s_fox_on = false;
static uint32_t           s_fox_next = 0u;
static char               s_status[24] = "READY";

static const uint8_t kMorseAZ[26] = {
    0x05, 0x18, 0x1A, 0x0C, 0x02, 0x12, 0x0E, 0x10, 0x04, 0x17,
    0x0D, 0x14, 0x07, 0x06, 0x0F, 0x16, 0x1D, 0x0A, 0x08, 0x03,
    0x09, 0x11, 0x0B, 0x19, 0x1B, 0x1C
};
static const uint8_t kMorse09[10] = {
    0x3F, 0x2F, 0x27, 0x23, 0x21, 0x20, 0x30, 0x38, 0x3C, 0x3E
};

static uint32_t systick_delta(uint32_t prev, uint32_t cur, uint32_t load)
{
    return (prev >= cur) ? (prev - cur) : (prev + (load - cur) + 1u);
}

static uint8_t morse_code(char c)
{
    if (c >= 'a' && c <= 'z') c = (char)(c - 32);
    if (c >= 'A' && c <= 'Z') return kMorseAZ[c - 'A'];
    if (c >= '0' && c <= '9') return kMorse09[c - '0'];
    if (c == '/') return 0x32u;
    if (c == '-') return 0x61u;
    return 0u;
}

static void hdlc_reset(void)
{
    s_hdlc.in_frame = false;
    s_hdlc.ones = 0u;
    s_hdlc.shift = 0u;
    s_hdlc.bit_cnt = 0u;
    s_hdlc.len = 0u;
}

static uint16_t hdlc_feed_bit(uint8_t raw_bit, uint8_t *out_frame, uint16_t out_cap)
{
    const uint8_t bit = (raw_bit == s_hdlc.prev_raw) ? 1u : 0u;
    s_hdlc.prev_raw = raw_bit & 1u;

    if (bit) {
        if (++s_hdlc.ones >= 7u) { hdlc_reset(); return 0u; }
    } else {
        if (s_hdlc.ones == 6u) {
            uint16_t done = 0u;
            if (s_hdlc.in_frame && s_hdlc.len >= 17u) {
                const uint16_t plen = (uint16_t)(s_hdlc.len - 2u);
                const uint16_t got_fcs = (uint16_t)s_hdlc.buf[plen] | ((uint16_t)s_hdlc.buf[plen + 1u] << 8);
                if (got_fcs == K5OS_AX25_Crc16(s_hdlc.buf, plen) && plen <= out_cap) {
                    memcpy(out_frame, s_hdlc.buf, plen);
                    done = plen;
                }
            }
            s_hdlc.in_frame = true;
            s_hdlc.ones = s_hdlc.shift = s_hdlc.bit_cnt = 0u;
            s_hdlc.len = 0u;
            return done;
        }
        if (s_hdlc.ones == 5u) { s_hdlc.ones = 0u; return 0u; }
        s_hdlc.ones = 0u;
    }

    if (!s_hdlc.in_frame) return 0u;
    s_hdlc.shift = (uint8_t)((s_hdlc.shift >> 1) | (bit ? 0x80u : 0x00u));
    if (++s_hdlc.bit_cnt == 8u) {
        s_hdlc.bit_cnt = 0u;
        if (s_hdlc.len < K5OS_RX_MAX_FRAME) s_hdlc.buf[s_hdlc.len++] = s_hdlc.shift;
        else hdlc_reset();
    }
    return 0u;
}

static void store_ax25(const uint8_t *frame, uint16_t len)
{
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
                if (ssid >= 10u && n < 9u) { src[n++] = '1'; src[n++] = (char)('0' + (ssid - 10u)); }
                else if (n < 9u) { src[n++] = (char)('0' + ssid); }
            }
            src[n] = '\0';
        }
        pos += 7u;
        addr_idx++;
        if (a[6] & 1u) break;
    }
    if (src[0] == '\0' || pos + 2u > len || frame[pos] != 0x03u || frame[pos + 1u] != 0xF0u) return;
    pos += 2u;

    if (s_inbox_count < K5OS_INBOX_SIZE) s_inbox_count++;
    for (int i = (int)s_inbox_count - 1; i > 0; i--) s_inbox[i] = s_inbox[i - 1];
    strncpy(s_inbox[0].call, src, 9u);
    s_inbox[0].call[9] = '\0';
    uint8_t t = 0u;
    while (pos < len && t < 21u) {
        const char ch = (char)frame[pos++];
        if (ch >= 0x20 && ch < 0x7F) s_inbox[0].text[t++] = ch;
    }
    s_inbox[0].text[t] = '\0';
    s_scroll = 0u;
    strcpy(s_status, "RX FRAME OK");
}

static void rx_arm(void)
{
    hdlc_reset();
    s_capturing = false;
    s_idle_ticks = 0u;
    BK4819_WriteRegister(0x51u, 0u);
    /* Proven BK4819 raw bit-pipe setup (fanlessfan/UV-K5-APRS) */
    BK4819_WriteRegister(0x58u, (1u << 13) | (7u << 10) | (3u << 8) | (3u << 6) | (1u << 1) | 1u);
    BK4819_WriteRegister(0x5Au, 0xFEFEu);
    BK4819_WriteRegister(0x5Cu, 0xAA30u);
    BK4819_WriteRegister(0x5Du, (uint16_t)(239u << 8));
    BK4819_WriteRegister(0x5Eu, (64u << 3) | 4u);
    BK4819_WriteRegister(0x3Fu, (uint16_t)(BK4819_ReadRegister(0x3Fu) | 0xF000u));
    BK4819_WriteRegister(0x59u, 0x4000u);
    BK4819_WriteRegister(0x59u, 0x1000u);
    s_rx_armed = true;
}

static void rx_stop(void)
{
    if (!s_rx_armed) return;
    BK4819_WriteRegister(0x59u, 0u);
    BK4819_WriteRegister(0x58u, 0u);
    s_rx_armed = false;
    s_capturing = false;
}

static void drain_words(uint8_t words)
{
    uint8_t frame[K5OS_RX_MAX_FRAME];
    while (words--) {
        const uint16_t w = BK4819_ReadRegister(0x5Fu);
        for (uint8_t half = 0u; half < 2u; half++) {
            const uint8_t b = (uint8_t)(half ? (w >> 8) : w);
            for (int8_t i = 7; i >= 0; i--) {
                const uint16_t flen = hdlc_feed_bit((uint8_t)((b >> i) & 1u), frame, sizeof(frame));
                if (flen > 0u) store_ax25(frame, flen);
            }
        }
    }
}

static void send_aprs_beacon(const Vfo_t *v)
{
    const char *mycall = gSettings.call[0] ? gSettings.call : "K5OS";
    Vfo_t target = *v;
    const int aprs_ch = RADIO_FindKind("APRS", -1, NULL);
    if (aprs_ch >= 0) RADIO_LoadChannel(aprs_ch, &target);
    if (!RADIO_TxAllowed(&target)) {
        strcpy(s_status, "TX BLOCKED");
        return;
    }

    K5OS_AX25_Addr_t dest = { "APZ001", 0 };
    K5OS_AX25_Addr_t src  = { {0}, 7 };
    K5OS_AX25_Addr_t path = { "WIDE1", 1 };
    strncpy(src.call, mycall, 6u);
    const char *info = ">K5OS v2.0 (mallu)";
    uint8_t frame[K5OS_APRS_MAX_FRAME_BYTES];
    uint8_t bits[K5OS_APRS_MAX_BITSTREAM];
    const uint16_t flen = K5OS_AX25_BuildUIFrame(&dest, &src, &path, 1u, (const uint8_t *)info, (uint16_t)strlen(info), frame, sizeof(frame));
    const uint16_t nbits = K5OS_APRS_EncodeNRZI(frame, flen, 40u, 6u, bits, sizeof(bits));
    if (nbits == 0u) return;

    rx_stop();
    strcpy(s_status, "TX APRS...");
    K5OS_Draw();
    RADIO_StartTx(&target, false);
    BK4819_WriteRegister(0x70u, (1u << 15) | (52u << 8));
    BK4819_WriteRegister(0x71u, K5OS_BELL202_MARK);
    BK4819_SetAF(BK4819_AF_MUTE);

    const uint32_t load = SysTick->LOAD;
    uint32_t prev = SysTick->VAL, accum = 0u, target_t = 0u;
    uint8_t last = 2u;
    for (uint16_t i = 0; i < nbits; i++) {
        const uint8_t cur = (uint8_t)((bits[i >> 3] >> (7u - (i & 7u))) & 1u);
        if (cur != last) {
            BK4819_WriteRegister(0x71u, cur ? K5OS_BELL202_MARK : K5OS_BELL202_SPACE);
            last = cur;
        }
        target_t += K5OS_AFSK_TICKS;
        while (accum < target_t) {
            const uint32_t now = SysTick->VAL;
            accum += systick_delta(prev, now, load);
            prev = now;
        }
    }

    BK4819_WriteRegister(0x70u, 0u);
    RADIO_StopTx(&target);
    RADIO_SetupRx(v);
    rx_arm();
    strcpy(s_status, "BEACON SENT");
}

static void send_fox_cw(const Vfo_t *v)
{
    if (!RADIO_TxAllowed(v)) {
        s_fox_on = false;
        strcpy(s_status, "FOX TX BLOCKED");
        return;
    }
    const char *text = gSettings.call[0] ? gSettings.call : "MOE";
    rx_stop();
    strcpy(s_status, "TX FOX CW...");
    K5OS_Draw();
    RADIO_StartTx(v, false);
    BK4819_WriteRegister(0x70u, (1u << 15) | (64u << 8));
    BK4819_WriteRegister(0x71u, 8259u); /* ~800 Hz */
    const uint16_t dot = 80u; /* 15 WPM */
    for (uint8_t i = 0; text[i] != '\0'; i++) {
        if (text[i] == ' ') { SYSTEM_DelayMs(dot * 4u); continue; }
        const uint8_t code = morse_code(text[i]);
        if (!code) continue;
        int8_t bit = 7;
        while (bit > 0 && !((code >> bit) & 1u)) bit--;
        for (bit--; bit >= 0; bit--) {
            BK4819_WriteRegister(0x70u, (1u << 15) | (64u << 8));
            SYSTEM_DelayMs(((code >> bit) & 1u) ? (dot * 3u) : dot);
            BK4819_WriteRegister(0x70u, 0u);
            SYSTEM_DelayMs(dot);
        }
        SYSTEM_DelayMs(dot * 2u);
    }
    BK4819_WriteRegister(0x70u, 0u);
    RADIO_StopTx(v);
    RADIO_SetupRx(v);
    rx_arm();
    strcpy(s_status, "FOX ARMED 30S");
}

bool K5OS_FoxActive(void) { return s_fox_on; }

void K5OS_FoxStop(void)
{
    if (!s_fox_on) return;
    s_fox_on = false;
    strcpy(s_status, "FOX STOPPED");
}

void K5OS_Open(const Vfo_t *v)
{
    (void)v;
    s_scroll = 0u;
    strcpy(s_status, "APRS RX ARMED");
    rx_arm();
}

bool K5OS_Key(KEY_Code_t key, const Vfo_t *v, uint32_t now)
{
    switch (key) {
    case KEY_EXIT:
        K5OS_FoxStop();
        rx_stop();
        return false;
    case KEY_MENU:
        send_aprs_beacon(v);
        return true;
    case KEY_0:
        s_fox_on = !s_fox_on;
        s_fox_next = now + 200u; /* 2 s delay before first CW burst */
        strcpy(s_status, s_fox_on ? "FOX ON (30S)" : "FOX OFF");
        return true;
    case KEY_UP:
        if (s_scroll > 0u) s_scroll--;
        return true;
    case KEY_DOWN:
        if (s_scroll + 1u < s_inbox_count) s_scroll++;
        return true;
    default:
        return true;
    }
}

void K5OS_Tick(const Vfo_t *v, uint32_t now)
{
    if (s_rx_armed) {
        uint16_t raw = 0u;
        for (uint8_t i = 0; i < 4u; i++) {
            if (!(BK4819_ReadRegister(0x0Cu) & 1u)) break;
            BK4819_WriteRegister(0x02u, 0u);
            raw |= BK4819_ReadRegister(0x02u);
        }
        if (raw & 0x3000u) {
            s_capturing = true;
            s_idle_ticks = 0u;
            drain_words(4u);
        } else if (s_capturing && ++s_idle_ticks >= 4u) {
            drain_words(4u);
            s_capturing = false;
            s_idle_ticks = 0u;
            BK4819_WriteRegister(0x59u, 0x4000u);
            BK4819_WriteRegister(0x59u, 0x1000u);
        }
    }
    if (s_fox_on && CLOCK_Passed(now, s_fox_next)) {
        send_fox_cw(v);
        s_fox_next = now + 3000u; /* 30 s repeat */
    }
}

void K5OS_Draw(void)
{
    GFX_Clear();
    char hdr[16];
    sprintf(hdr, "%u/%u", (unsigned int)s_inbox_count, (unsigned int)K5OS_INBOX_SIZE);
    GFX_Header("K5OS APRS/FOX", s_fox_on ? "FOX" : NULL, hdr);
    GFX_Frame(1, 13, 126, 39);

    if (s_inbox_count == 0u) {
        GFX_Small(8, 20, "Listening APRS...");
        GFX_Tiny(8, 34, "MENU:TX BEACON  0:FOX");
    } else {
        const k5os_inbox_entry_t *e = &s_inbox[s_scroll];
        GFX_Small(5, 16, e->call);
        char line1[18];
        strncpy(line1, e->text, 17u);
        line1[17] = '\0';
        GFX_Small(5, 28, line1);
        char foot[24];
        sprintf(foot, "#%u  MENU:TX  0:FOX", (unsigned int)(s_scroll + 1u));
        GFX_Tiny(5, 42, foot);
    }
    GFX_Tiny(2, 56, s_status);
    GFX_Flush();
}
