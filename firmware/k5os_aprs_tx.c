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
#include "k5os_kiss.h"
#include "misc.h"
#include "radio.h"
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

void K5OS_APRS_TriggerBeacon(void)
{
    K5OS_APRS_Config_t cfg;
    if (!K5OS_Codeplug_HasValidHeader()) {
        return;
    }
    if (!K5OS_Codeplug_ReadAprsConfig(&cfg) || cfg.callsign[0] == '\0') {
        return;
    }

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

    UI_DisplayClear();
    UI_PrintStringSmallNormal("TX APRS", 0, 127, 1);
    UI_PrintStringSmallNormal(comment, 0, 127, 3);
    ST7565_BlitFullScreen();

    RADIO_SetTxParameters();
    BK4819_ToggleGpioOut(BK4819_GPIO5_PIN1_RED, true);

    K5OS_APRS_SendPositionBeacon(
        &src,
        &path,
        path_len,
        cfg.lat_e4,
        cfg.lon_e4,
        cfg.sym_table ? cfg.sym_table : '/',
        cfg.sym_code ? cfg.sym_code : '>',
        comment);

    BK4819_ToggleGpioOut(BK4819_GPIO1_PIN29_PA_ENABLE, false);
    BK4819_ToggleGpioOut(BK4819_GPIO5_PIN1_RED, false);
    RADIO_SetupRegisters(true);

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

    UI_DisplayClear();
    UI_PrintStringSmallNormal(title, 0, 127, 1);
    UI_PrintStringSmallNormal(text, 0, 127, 3);
    ST7565_BlitFullScreen();
    SYSTEM_DelayMs(900);

    gUpdateStatus = true;
    gUpdateDisplay = true;
}

void K5OS_APRS_AutoBeaconTick1s(bool channel_busy)
{
    static uint16_t s_elapsed = 0;

    if (!gK5OS_AprsEnabled || !gK5OS_AutoBeaconActive) {
        s_elapsed = 0;
        return;
    }

    K5OS_APRS_Config_t cfg;
    if (!K5OS_Codeplug_ReadAprsConfig(&cfg) || cfg.beacon_sec == 0u) {
        s_elapsed = 0;
        return;
    }

    if (s_elapsed < cfg.beacon_sec) {
        s_elapsed++;
        return;
    }

    /* Defer transmission if the channel is currently busy (carrier sense) */
    if (channel_busy) {
        return;
    }

    s_elapsed = 0;
    K5OS_APRS_TriggerBeacon();
}

bool K5OS_KISS_PollByte(uint8_t byte)
{
    static uint8_t         s_rx_buf[K5OS_APRS_MAX_FRAME_BYTES];
    static K5OS_KISS_Rx_t  s_kiss;
    static bool            s_inited = false;

    if (!s_inited) {
        K5OS_KISS_RxInit(&s_kiss, s_rx_buf, sizeof(s_rx_buf));
        s_inited = true;
    }

    if (!K5OS_KISS_RxFeedByte(&s_kiss, byte)) {
        return false;
    }
    if (s_kiss.len < 15u || (s_kiss.buf[0] & 0x0Fu) != K5OS_KISS_DATA) {
        return false;
    }

    /* Payload starts after KISS command byte; append AX.25 FCS */
    uint8_t frame[K5OS_APRS_MAX_FRAME_BYTES];
    const uint16_t plen = (uint16_t)(s_kiss.len - 1u);
    if ((uint16_t)(plen + 2u) > sizeof(frame)) {
        return false;
    }
    memcpy(frame, s_kiss.buf + 1u, plen);
    const uint16_t fcs = K5OS_AX25_Crc16(frame, plen);
    frame[plen] = (uint8_t)(fcs & 0xFFu);
    frame[plen + 1u] = (uint8_t)((fcs >> 8) & 0xFFu);

    uint8_t bits[K5OS_APRS_MAX_BITSTREAM];
    const uint16_t bit_count = K5OS_APRS_EncodeNRZI(frame, (uint16_t)(plen + 2u), 24u, 4u, bits, sizeof(bits));
    if (bit_count == 0u) {
        return false;
    }

    RADIO_SetTxParameters();
    BK4819_ToggleGpioOut(BK4819_GPIO5_PIN1_RED, true);
    K5OS_APRS_TransmitBitstream(bits, bit_count);
    BK4819_ToggleGpioOut(BK4819_GPIO1_PIN29_PA_ENABLE, false);
    BK4819_ToggleGpioOut(BK4819_GPIO5_PIN1_RED, false);
    RADIO_SetupRegisters(true);
    return true;
}
