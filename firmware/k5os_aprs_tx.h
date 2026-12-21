#ifndef K5OS_APRS_TX_H
#define K5OS_APRS_TX_H

#include <stdbool.h>
#include <stdint.h>

#include "k5os_aprs.h"

/**
 * Transmit an NRZI-encoded AX.25 bitstream as Bell 202 AFSK1200
 * (1200 Hz mark / 2200 Hz space, 833 us per bit) using BK4819 Tone 1.
 * Caller is responsible for keying TX/PA on before calling and off after.
 */
void K5OS_APRS_TransmitBitstream(const uint8_t *bits, uint16_t bit_count);

/**
 * Format, frame, NRZI-encode, and transmit a single uncompressed APRS
 * position beacon. Returns true on success.
 */
bool K5OS_APRS_SendPositionBeacon(
    const K5OS_AX25_Addr_t *src,
    const K5OS_AX25_Addr_t *path,
    uint8_t                 path_len,
    int32_t                 lat_e4,
    int32_t                 lon_e4,
    char                    sym_table,
    char                    sym_code,
    const char             *comment);

/**
 * Action-table entry point: loads APRS config from the K5OS Codeplug,
 * keys TX/PA, transmits a single AFSK1200 position beacon, and returns to RX.
 */
void K5OS_APRS_TriggerBeacon(void);
void K5OS_APRS_CyclePreset(void);
void K5OS_APRS_ToggleAutoBeacon(void);

/**
 * Call once per second from the main loop/scheduler to handle smart
 * auto-beaconing using beacon_sec from K5OS_APRS_Config_t.
 */
void K5OS_APRS_AutoBeaconTick1s(bool channel_busy);
uint16_t K5OS_APRS_GetBeaconCountdown(void);
uint8_t  K5OS_APRS_GetBeaconMenuIdx(void);
void     K5OS_APRS_SetBeaconMenuIdx(uint8_t idx);
uint16_t K5OS_APRS_GetBeaconMenuSec(uint8_t idx);

void K5OS_Fox_Toggle(void);
void K5OS_Fox_Stop(void);
uint16_t K5OS_Fox_GetCountdown(void);
void K5OS_Fox_Tick1s(bool channel_busy);
uint8_t  K5OS_Fox_GetRepIdx(void);
void     K5OS_Fox_SetRepIdx(uint8_t idx);
uint16_t K5OS_Fox_GetRepSec(uint8_t idx);
uint8_t  K5OS_Fox_GetWpmIdx(void);
void     K5OS_Fox_SetWpmIdx(uint8_t idx);
uint8_t  K5OS_Fox_GetWpmVal(uint8_t idx);

#endif /* K5OS_APRS_TX_H */
