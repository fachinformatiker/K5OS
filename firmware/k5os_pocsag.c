#include "k5os_pocsag.h"

#include <string.h>

#ifndef K5OS_HOST_TEST
#include "ARMCM0.h"
#include "driver/bk4819.h"
#include "driver/bk4819-regs.h"
#include "driver/st7565.h"
#include "driver/system.h"
#include "k5os_aprs_tx.h"
#include "misc.h"
#include "radio.h"
#include "ui/helper.h"
#endif

#define POCSAG_BCH_POLY   0x769u /* x^10+x^9+x^8+x^6+x^5+x^3+1 */
#define POCSAG_TICKS_1200 40000u

uint32_t K5OS_POCSAG_EncodeWord(uint32_t data21)
{
    uint32_t cw = (data21 & 0x1FFFFFu) << 11;
    uint32_t rem = cw;
    for (int i = 31; i >= 11; i--) {
        if (rem & (1u << i)) {
            rem ^= (POCSAG_BCH_POLY << (i - 10));
        }
    }
    cw |= (rem & 0x7FEu);
    /* Even parity in LSB (bit 0) */
    uint8_t parity = 0u;
    for (uint8_t i = 1u; i < 32u; i++) {
        parity ^= (uint8_t)((cw >> i) & 1u);
    }
    return cw | parity;
}

uint32_t K5OS_POCSAG_AddrWord(uint32_t ric, uint8_t func)
{
    /* Address codeword: MSB=0, bits 30..13 = ric >> 3, bits 12..11 = func */
    return K5OS_POCSAG_EncodeWord(((ric >> 3) << 2) | (func & 3u));
}

#ifndef K5OS_HOST_TEST
static uint32_t systick_delta(uint32_t prev, uint32_t cur, uint32_t load)
{
    return (prev >= cur) ? (prev - cur) : (prev + (load - cur) + 1u);
}

static void tx_bits_u32(uint32_t word, uint32_t load, uint32_t *prev, uint32_t *accum, uint32_t *target)
{
    for (int8_t i = 31; i >= 0; i--) {
        const uint8_t bit = (uint8_t)((word >> i) & 1u);
        /* Standard FSK: 0 = +4.5 kHz, 1 = -4.5 kHz (tone proxy via REG_71) */
        BK4819_WriteRegister(BK4819_REG_71, bit ? 12389u : 22713u);
        *target += POCSAG_TICKS_1200;
        while (*accum < *target) {
            const uint32_t now = SysTick->VAL;
            *accum += systick_delta(*prev, now, load);
            *prev = now;
        }
    }
}

bool K5OS_POCSAG_SendText(uint32_t ric, const char *text)
{
    if (!text || text[0] == '\0') return false;

    uint32_t batch[16];
    for (uint8_t i = 0; i < 16u; i++) batch[i] = K5OS_POCSAG_IDLE;

    const uint8_t frame_slot = (uint8_t)((ric & 7u) * 2u);
    batch[frame_slot] = K5OS_POCSAG_AddrWord(ric, 3u); /* alpha = func 3 */

    uint8_t wi = (uint8_t)(frame_slot + 1u);
    uint32_t acc = 0u;
    uint8_t bits = 0u;
    const size_t len = strlen(text);
    for (size_t i = 0; i <= len && wi < 16u; i++) {
        const uint8_t ch = (i < len) ? (uint8_t)(text[i] & 0x7Fu) : 0x04u; /* EOT */
        for (uint8_t b = 0u; b < 7u; b++) {
            acc = (acc << 1) | ((ch >> b) & 1u);
            if (++bits == 20u) {
                batch[wi++] = K5OS_POCSAG_EncodeWord((1u << 20) | acc);
                acc = 0u;
                bits = 0u;
                if (wi >= 16u) break;
            }
        }
    }
    if (bits > 0u && wi < 16u) {
        acc <<= (20u - bits);
        batch[wi++] = K5OS_POCSAG_EncodeWord((1u << 20) | acc);
    }

    UI_DisplayClear();
    UI_PrintStringSmallNormal("TX POCSAG", 0, 127, 1);
    UI_PrintStringSmallNormal(text, 0, 127, 3);
    ST7565_BlitFullScreen();

    RADIO_SetTxParameters();
    BK4819_ToggleGpioOut(BK4819_GPIO5_PIN1_RED, true);
    BK4819_TransmitTone(false, 1200u);
    BK4819_WriteRegister(BK4819_REG_70,
        BK4819_REG_70_MASK_ENABLE_TONE1 | (60u << BK4819_REG_70_SHIFT_TONE1_TUNING_GAIN));
    BK4819_ExitTxMute();

    const uint32_t load = SysTick->LOAD;
    uint32_t prev = SysTick->VAL;
    uint32_t accum = 0u;
    uint32_t target = 0u;

    /* 576-bit preamble (18 x 32 bits of 0xAAAAAAAA) */
    for (uint8_t p = 0; p < 18u; p++) tx_bits_u32(0xAAAAAAAAu, load, &prev, &accum, &target);
    tx_bits_u32(K5OS_POCSAG_SYNC, load, &prev, &accum, &target);
    for (uint8_t w = 0; w < 16u; w++) tx_bits_u32(batch[w], load, &prev, &accum, &target);

    BK4819_EnterTxMute();
    BK4819_WriteRegister(BK4819_REG_70, 0u);
    BK4819_ToggleGpioOut(BK4819_GPIO1_PIN29_PA_ENABLE, false);
    BK4819_ToggleGpioOut(BK4819_GPIO5_PIN1_RED, false);
    RADIO_SetupRegisters(true);
    SYSTEM_DelayMs(600);
    gUpdateStatus = true;
    gUpdateDisplay = true;
    return true;
}
#endif
