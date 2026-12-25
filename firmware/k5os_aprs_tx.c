#include "k5os_aprs_tx.h"

#include <string.h>

#include "ARMCM0.h"
#include "audio.h"
#include "driver/bk4819.h"
#include "driver/bk4819-regs.h"
#include "driver/st7565.h"
#include "driver/system.h"
#include "driver/systick.h"
#include "k5os_codeplug.h"
#include "misc.h"
#include "radio.h"
#include "settings.h"
#include "ui/helper.h"

/* Precomputed BK4819 REG_71 values via (((freq * 1353245u) + (1u << 16)) >> 17) */
#define K5OS_BELL202_MARK_1200  12389u
#define K5OS_BELL202_SPACE_2200 22713u
/* Exact 48 MHz / 1200 bps = 40,000 SysTick cycles per bit (0% drift) */
#define K5OS_AFSK1200_TICKS     40000u

static uint32_t systick_delta(uint32_t prev, uint32_t cur, uint32_t load)
{
    return (prev >= cur) ? (prev - cur) : (prev + (load - cur) + 1u);
}

void K5OS_APRS_TransmitBitstream(const uint8_t *bits, uint16_t bit_count)
{
    if (!bits || bit_count == 0) {
        return;
    }

    BK4819_TransmitTone(false, 1200u);
    /* Clean deviation (~52/127) to avoid over-deviating narrow APRS receivers */
    BK4819_WriteRegister(BK4819_REG_70,
        BK4819_REG_70_MASK_ENABLE_TONE1 | (52u << BK4819_REG_70_SHIFT_TONE1_TUNING_GAIN));
    BK4819_ExitTxMute();

    const uint32_t load = SysTick->LOAD;
    uint32_t prev = SysTick->VAL;
    uint32_t accum = 0;
    uint32_t target = 0;
    uint8_t last = 2u; /* Force initial write */

    for (uint16_t i = 0; i < bit_count; i++) {
        const uint8_t cur = (uint8_t)((bits[i >> 3] >> (7u - (i & 7u))) & 1u);
        if (cur != last) {
            BK4819_WriteRegister(
                BK4819_REG_71,
                cur ? K5OS_BELL202_MARK_1200 : K5OS_BELL202_SPACE_2200);
            last = cur;
        }
        target += K5OS_AFSK1200_TICKS;
        while (accum < target) {
            const uint32_t now = SysTick->VAL;
            accum += systick_delta(prev, now, load);
            prev = now;
        }
    }

    BK4819_EnterTxMute();
    BK4819_WriteRegister(BK4819_REG_70, 0);
}

bool K5OS_APRS_SendPositionBeacon(
    const K5OS_AX25_Addr_t *src,
    const K5OS_AX25_Addr_t *path,
    uint8_t                 path_len,
    int32_t                 lat_e4,
    int32_t                 lon_e4,
    char                    sym_table,
    char                    sym_code,
    const char             *comment)
{
    static const K5OS_AX25_Addr_t dest = { "APZ001", 0 };
    char    info[80];
    uint8_t frame[K5OS_APRS_MAX_FRAME_BYTES];
    uint8_t bits[K5OS_APRS_MAX_BITSTREAM];

    const uint16_t info_len = K5OS_APRS_FormatPosition(
        lat_e4, lon_e4, sym_table, sym_code, comment, info, sizeof(info));
    if (info_len == 0) {
        return false;
    }

    const uint16_t frame_len = K5OS_AX25_BuildUIFrame(
        &dest, src, path, path_len, (const uint8_t *)info, info_len, frame, sizeof(frame));
    if (frame_len == 0) {
        return false;
    }

    const uint16_t bit_count = K5OS_APRS_EncodeNRZI(
        frame, frame_len, 40u, 6u, bits, sizeof(bits));
    if (bit_count == 0) {
        return false;
    }

    K5OS_APRS_TransmitBitstream(bits, bit_count);
    return true;
}

static void aprs_show_banner(const char *title, const char *text)
{
    UI_DisplayClear();
    UI_PrintStringSmallNormal(title, 0, 127, 1);
    UI_PrintStringSmallNormal(text, 0, 127, 3);
    ST7565_BlitFullScreen();
}

static void aprs_show_banner_hold(const char *title, const char *text)
{
    aprs_show_banner(title, text);
    SYSTEM_DelayMs(900);
    gUpdateStatus = true;
    gUpdateDisplay = true;
}

static void aprs_tx_begin(void)
{
    RADIO_SetTxParameters();
    BK4819_ToggleGpioOut(BK4819_GPIO5_PIN1_RED, true);
}

static void aprs_tx_end(void)
{
    BK4819_ToggleGpioOut(BK4819_GPIO1_PIN29_PA_ENABLE, false);
    BK4819_ToggleGpioOut(BK4819_GPIO5_PIN1_RED, false);
    RADIO_SetupRegisters(true);
}

static uint16_t s_beacon_countdown = 0;
static uint8_t  s_beacon_menu_idx = 0xFFu; /* 0xFF = follow codeplug beacon_sec */
static const uint16_t kBeaconMenuOpts[6] = { 0u, 30u, 60u, 120u, 300u, 600u };

uint16_t K5OS_APRS_GetBeaconMenuSec(uint8_t idx)
{
    return (idx < 6u) ? kBeaconMenuOpts[idx] : 0u;
}

static uint16_t get_effective_beacon_sec(void)
{
    if (s_beacon_menu_idx < 6u) {
        return kBeaconMenuOpts[s_beacon_menu_idx];
    }
    K5OS_APRS_Config_t cfg;
    return K5OS_Codeplug_ReadAprsConfig(&cfg) ? cfg.beacon_sec : 0u;
}

uint8_t K5OS_APRS_GetBeaconMenuIdx(void)
{
    if (s_beacon_menu_idx < 6u) {
        return s_beacon_menu_idx;
    }
    const uint16_t sec = get_effective_beacon_sec();
    for (uint8_t i = 0; i < 6u; i++) {
        if (kBeaconMenuOpts[i] == sec) {
            return i;
        }
    }
    return 0u;
}

void K5OS_APRS_SetBeaconMenuIdx(uint8_t idx)
{
    if (idx >= 6u) {
        idx = 0u;
    }
    s_beacon_menu_idx = idx;
    const uint16_t sec = kBeaconMenuOpts[idx];
    gK5OS_AutoBeaconActive = (sec > 0u);
    s_beacon_countdown = sec;
    if (gK5OS_CodeplugValid) {
        K5OS_APRS_Config_t cfg;
        (void)K5OS_Codeplug_ReadAprsConfig(&cfg);
        cfg.beacon_sec = sec;
        (void)K5OS_Codeplug_WriteAprsConfig(&cfg);
    }
    gUpdateStatus = true;
    gUpdateDisplay = true;
}

uint16_t K5OS_APRS_GetBeaconCountdown(void)
{
    return s_beacon_countdown;
}

static uint32_t find_aprs_channel_freq(void)
{
    for (uint8_t i = 0; i < K5OS_CHANNEL_COUNT; i++) {
        K5OS_Channel_t ch;
        if (!K5OS_Codeplug_ReadChannel(i, &ch)) continue;
        /* Case-insensitive substring search for "APRS" in channel name */
        for (uint8_t p = 0; p + 4u <= 12u && ch.name[p] != '\0'; p++) {
            const char c0 = (char)(ch.name[p] & ~0x20);
            const char c1 = (char)(ch.name[p + 1u] & ~0x20);
            const char c2 = (char)(ch.name[p + 2u] & ~0x20);
            const char c3 = (char)(ch.name[p + 3u] & ~0x20);
            if (c0 == 'A' && c1 == 'P' && c2 == 'R' && c3 == 'S') {
                return ch.rx_freq_10hz + (uint32_t)ch.tx_offset_10hz;
            }
        }
    }
    return 0u;
}

void K5OS_APRS_TriggerBeacon(void)
{
    K5OS_APRS_Config_t cfg;
    if (!gK5OS_CodeplugValid) {
        return;
    }
    if (!K5OS_Codeplug_ReadAprsConfig(&cfg) || cfg.callsign[0] == '\0') {
        return;
    }

    uint32_t orig_freq = (gTxVfo && gTxVfo->pTX) ? gTxVfo->pTX->Frequency : 0u;
    uint32_t route_freq = 0u;
    if (orig_freq != 0u && !K5OS_Codeplug_IsAprsFreqAllowed(orig_freq)) {
        route_freq = find_aprs_channel_freq();
        if (route_freq == 0u && (cfg.flags & K5OS_APRS_FLAG_FREQ_GUARD)) {
            aprs_show_banner_hold("APRS GUARD", "NON-APRS FREQ");
            return;
        }
    }

    s_beacon_countdown = get_effective_beacon_sec();

    K5OS_AX25_Addr_t src = { {0}, cfg.ssid };
    memcpy(src.call, cfg.callsign, 6);

    K5OS_AX25_Addr_t path = { {0}, cfg.path_ssid };
    uint8_t path_len = 0;
    if (cfg.path[0] != '\0') {
        memcpy(path.call, cfg.path, 6);
        path_len = 1;
    }

    char preset_buf[32];
    const char *comment = cfg.comment;
    if (K5OS_Codeplug_ReadAprsPreset(gK5OS_AprsPresetIdx, preset_buf)) {
        comment = preset_buf;
    }

    aprs_show_banner("TX APRS", comment);
    aprs_tx_begin();
    if (route_freq != 0u) {
        BK4819_SetFrequency(route_freq);
        BK4819_PickRXFilterPathBasedOnFrequency(route_freq);
    }

    K5OS_APRS_SendPositionBeacon(
        &src,
        &path,
        path_len,
        cfg.lat_e4,
        cfg.lon_e4,
        cfg.sym_table ? cfg.sym_table : '/',
        cfg.sym_code ? cfg.sym_code : '>',
        comment);

    aprs_tx_end();

    SYSTEM_DelayMs(900);
    gUpdateStatus = true;
    gUpdateDisplay = true;
}

void K5OS_APRS_CyclePreset(void)
{
    gK5OS_AprsPresetIdx = (uint8_t)((gK5OS_AprsPresetIdx + 1u) % K5OS_APRS_PRESET_COUNT);
    gBeepToPlay = BEEP_500HZ_60MS_DOUBLE_BEEP_OPTIONAL;

    char title[12] = "APRS P1";
    title[6] = (char)('1' + gK5OS_AprsPresetIdx);
    char text[32];
    if (!K5OS_Codeplug_ReadAprsPreset(gK5OS_AprsPresetIdx, text)) {
        strcpy(text, "(default)");
    }

    aprs_show_banner_hold(title, text);
}

void K5OS_APRS_ToggleAutoBeacon(void)
{
    gK5OS_AutoBeaconActive = !gK5OS_AutoBeaconActive;
    gBeepToPlay = BEEP_500HZ_60MS_DOUBLE_BEEP_OPTIONAL;

    const char *state = "OFF";
    if (gK5OS_AutoBeaconActive) {
        const uint16_t sec = get_effective_beacon_sec();
        if (sec > 0u) {
            s_beacon_countdown = sec;
            state = "ON";
        } else {
            s_beacon_countdown = 0u;
            state = "NO INTERVAL";
        }
    } else {
        s_beacon_countdown = 0u;
    }

    aprs_show_banner_hold("AUTO BEACON", state);
}

void K5OS_APRS_AutoBeaconTick1s(bool channel_busy)
{
    if (!gK5OS_AprsEnabled || !gK5OS_AutoBeaconActive) {
        s_beacon_countdown = 0;
        return;
    }

    const uint16_t sec = get_effective_beacon_sec();
    if (sec == 0u) {
        s_beacon_countdown = 0;
        return;
    }

    if (s_beacon_countdown == 0u) {
        s_beacon_countdown = sec;
        gUpdateDisplay = true;
        return;
    }

    if (s_beacon_countdown > 1u) {
        s_beacon_countdown--;
        gUpdateDisplay = true;
        return;
    }

    /* Defer transmission if the channel is currently busy (carrier sense) */
    if (channel_busy) {
        s_beacon_countdown = 1u;
        return;
    }

    K5OS_APRS_TriggerBeacon();
}

/* --- Compact CW Foxhunt Mode (F + 0) --- */
/* Sentinel-1 Morse encoding: scan from MSB '1' down; remaining bits 0=dot, 1=dash */
static const uint8_t kMorseAZ[26] = {
    0x05, 0x18, 0x1A, 0x0C, 0x02, 0x12, 0x0E, 0x10, 0x04, 0x17, /* A-J */
    0x0D, 0x14, 0x07, 0x06, 0x0F, 0x16, 0x1D, 0x0A, 0x08, 0x03, /* K-T */
    0x09, 0x11, 0x0B, 0x19, 0x1B, 0x1C                          /* U-Z */
};
static const uint8_t kMorse09[10] = {
    0x3F, 0x2F, 0x27, 0x23, 0x21, 0x20, 0x30, 0x38, 0x3C, 0x3E  /* 0-9 */
};

static bool     s_fox_active = false;
static uint16_t s_fox_countdown = 0;
static uint8_t  s_fox_rep_idx = 0xFFu;
static uint8_t  s_fox_wpm_idx = 0xFFu;
static const uint16_t kFoxRepOpts[6] = { 10u, 15u, 30u, 60u, 120u, 300u };
static const uint8_t  kFoxWpmOpts[6] = { 10u, 12u, 15u, 18u, 20u, 25u };

uint16_t K5OS_Fox_GetRepSec(uint8_t idx) { return idx < 6u ? kFoxRepOpts[idx] : 30u; }
uint8_t  K5OS_Fox_GetWpmVal(uint8_t idx) { return idx < 6u ? kFoxWpmOpts[idx] : 15u; }

uint8_t K5OS_Fox_GetRepIdx(void)
{
    if (s_fox_rep_idx < 6u) return s_fox_rep_idx;
    K5OS_Fox_Config_t cfg;
    const uint16_t sec = (gK5OS_CodeplugValid && K5OS_Codeplug_ReadFoxConfig(&cfg) && cfg.repeat_sec > 0u) ? cfg.repeat_sec : 30u;
    for (uint8_t i = 0; i < 6u; i++) if (kFoxRepOpts[i] == sec) return i;
    return 2u;
}

void K5OS_Fox_SetRepIdx(uint8_t idx)
{
    s_fox_rep_idx = idx < 6u ? idx : 2u;
    if (s_fox_active) s_fox_countdown = kFoxRepOpts[s_fox_rep_idx];
    if (gK5OS_CodeplugValid) {
        K5OS_Fox_Config_t cfg;
        (void)K5OS_Codeplug_ReadFoxConfig(&cfg);
        cfg.repeat_sec = kFoxRepOpts[s_fox_rep_idx];
        (void)K5OS_Codeplug_WriteFoxConfig(&cfg);
    }
}

uint8_t K5OS_Fox_GetWpmIdx(void)
{
    if (s_fox_wpm_idx < 6u) return s_fox_wpm_idx;
    K5OS_Fox_Config_t cfg;
    const uint8_t wpm = (gK5OS_CodeplugValid && K5OS_Codeplug_ReadFoxConfig(&cfg) && cfg.wpm > 0u) ? cfg.wpm : 15u;
    for (uint8_t i = 0; i < 6u; i++) if (kFoxWpmOpts[i] == wpm) return i;
    return 2u;
}

void K5OS_Fox_SetWpmIdx(uint8_t idx)
{
    s_fox_wpm_idx = idx < 6u ? idx : 2u;
    if (gK5OS_CodeplugValid) {
        K5OS_Fox_Config_t cfg;
        (void)K5OS_Codeplug_ReadFoxConfig(&cfg);
        cfg.wpm = kFoxWpmOpts[s_fox_wpm_idx];
        (void)K5OS_Codeplug_WriteFoxConfig(&cfg);
    }
}

static uint8_t morse_code(char c)
{
    if (c >= 'a' && c <= 'z') c = (char)(c - 32);
    if (c >= 'A' && c <= 'Z') return kMorseAZ[c - 'A'];
    if (c >= '0' && c <= '9') return kMorse09[c - '0'];
    if (c == '/') return 0x32u; /* -..-. */
    if (c == '-') return 0x61u; /* -....- */
    return 0u;
}

static void fox_tx_cw(const char *text, uint8_t wpm)
{
    const uint16_t dot_ms = (uint16_t)(1200u / (wpm >= 5u && wpm <= 40u ? wpm : 15u));
    aprs_show_banner("TX FOX CW", text);
    aprs_tx_begin();
    BK4819_TransmitTone(false, 800u);
    BK4819_WriteRegister(BK4819_REG_70,
        BK4819_REG_70_MASK_ENABLE_TONE1 | (64u << BK4819_REG_70_SHIFT_TONE1_TUNING_GAIN));

    for (uint8_t i = 0; text[i] != '\0'; i++) {
        if (text[i] == ' ') {
            SYSTEM_DelayMs(dot_ms * 4u);
            continue;
        }
        const uint8_t code = morse_code(text[i]);
        if (code == 0u) continue;
        int8_t bit = 7;
        while (bit > 0 && ((code >> bit) & 1u) == 0u) bit--;
        for (bit--; bit >= 0; bit--) {
            BK4819_ExitTxMute();
            SYSTEM_DelayMs(((code >> bit) & 1u) ? (dot_ms * 3u) : dot_ms);
            BK4819_EnterTxMute();
            SYSTEM_DelayMs(dot_ms);
        }
        SYSTEM_DelayMs(dot_ms * 2u);
    }

    BK4819_WriteRegister(BK4819_REG_70, 0);
    aprs_tx_end();
    gUpdateStatus = true;
    gUpdateDisplay = true;
}

static uint16_t fox_load_cfg(K5OS_Fox_Config_t *cfg)
{
    if (!gK5OS_CodeplugValid || !K5OS_Codeplug_ReadFoxConfig(cfg)) {
        cfg->repeat_sec = 30u;
        cfg->wpm = 15u;
        strcpy(cfg->text, "MOE");
    }
    if (s_fox_rep_idx < 6u) cfg->repeat_sec = kFoxRepOpts[s_fox_rep_idx];
    if (s_fox_wpm_idx < 6u) cfg->wpm = kFoxWpmOpts[s_fox_wpm_idx];
    return cfg->repeat_sec > 0u ? cfg->repeat_sec : 30u;
}

uint16_t K5OS_Fox_GetCountdown(void)
{
    return s_fox_active ? s_fox_countdown : 0u;
}

void K5OS_Fox_Stop(void)
{
    if (!s_fox_active) return;
    s_fox_active = false;
    s_fox_countdown = 0u;
    gBeepToPlay = BEEP_500HZ_60MS_DOUBLE_BEEP_OPTIONAL;
    aprs_show_banner_hold("FOX MODE", "STOPPED");
}

void K5OS_Fox_Toggle(void)
{
    s_fox_active = !s_fox_active;
    gBeepToPlay = BEEP_500HZ_60MS_DOUBLE_BEEP_OPTIONAL;
    if (s_fox_active) {
        K5OS_Fox_Config_t cfg;
        (void)fox_load_cfg(&cfg);
        s_fox_countdown = 2u; /* brief delay before first CW burst */
        aprs_show_banner_hold("FOX MODE ON", cfg.text);
    } else {
        s_fox_countdown = 0u;
        aprs_show_banner_hold("FOX MODE", "OFF");
    }
}

void K5OS_Fox_Tick1s(bool channel_busy)
{
    if (!s_fox_active) return;
    if (s_fox_countdown > 1u) {
        s_fox_countdown--;
        gUpdateDisplay = true;
        return;
    }
    if (channel_busy) {
        s_fox_countdown = 1u;
        return;
    }
    K5OS_Fox_Config_t cfg;
    s_fox_countdown = fox_load_cfg(&cfg);
    fox_tx_cw(cfg.text, cfg.wpm);
}
