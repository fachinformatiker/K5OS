#ifndef K5OS_CODEPLUG_H
#define K5OS_CODEPLUG_H

#include <stdbool.h>
#include <stdint.h>

#define K5OS_CODEPLUG_SIZE      0x1E00u
#define K5OS_HEADER_OFFSET      0x0000u
#define K5OS_HEADER_SIZE        32u
#define K5OS_SETTINGS_OFFSET    0x0020u
#define K5OS_SETTINGS_SIZE      128u
#define K5OS_ZONES_OFFSET       0x00A0u
#define K5OS_ZONE_COUNT         16u
#define K5OS_ZONE_SIZE          32u
#define K5OS_SCANLISTS_OFFSET   0x02A0u
#define K5OS_SCANLIST_COUNT     8u
#define K5OS_SCANLIST_SIZE      32u
#define K5OS_CHANNELS_OFFSET    0x03A0u
#define K5OS_CHANNEL_COUNT      160u
#define K5OS_CHANNEL_SIZE       32u
#define K5OS_APRS_OFFSET        0x17A0u
#define K5OS_APRS_SIZE          64u
#define K5OS_APRS_PRESET_OFFSET 0x17E0u
#define K5OS_APRS_PRESET_COUNT  3u
#define K5OS_APRS_PRESET_SIZE   32u
#define K5OS_APRS_FREQS_OFFSET  0x1840u
#define K5OS_APRS_FREQ_COUNT    8u
#define K5OS_FOX_OFFSET         0x1860u
#define K5OS_FOX_SIZE           32u
#define K5OS_VFO_STATE_OFFSET   0x1880u
#define K5OS_VFO_STATE_SIZE     16u
#define K5OS_WELCOME_OFFSET     0x18C0u
#define K5OS_WELCOME_SIZE       16u
#define K5OS_CAL_START          0x1E00u

#define K5OS_SCHEMA_VERSION     1u

typedef struct __attribute__((packed)) {
    char     magic[4];
    uint16_t schema_version;
    uint16_t flags;
    uint16_t channel_capacity;
    uint8_t  zone_capacity;
    uint8_t  scan_list_capacity;
    uint8_t  reserved[16];
    uint32_t crc32;
} K5OS_Header_t;

typedef struct __attribute__((packed)) {
    uint8_t squelch_level;
    uint8_t tx_timeout;
    uint8_t mic_sensitivity;
    uint8_t backlight_min;
    uint8_t backlight_max;
    uint8_t backlight_time;
    uint8_t battery_save;
    uint8_t dual_watch;
    uint8_t channel_display_mode;
    uint8_t tail_tone_elim;
    uint8_t active_zone;
} K5OS_Settings_t;

typedef struct __attribute__((packed)) {
    char    name[10];
    uint8_t flags;
    uint8_t reserved;
    uint8_t member_bitmap[20];
} K5OS_Zone_t;

typedef struct __attribute__((packed)) {
    char    name[10];
    uint8_t flags;
    uint8_t priority_ch;
    uint8_t member_bitmap[20];
} K5OS_ScanList_t;

typedef struct __attribute__((packed)) {
    uint32_t rx_freq_10hz;
    int32_t  tx_offset_10hz;
    uint16_t rx_tone;
    uint16_t tx_tone;
    uint8_t  flags;
    uint8_t  tx_power;
    uint8_t  step_idx;
    uint8_t  squelch_override;
    char     name[12];
    uint8_t  reserved[4];
} K5OS_Channel_t;

#define K5OS_APRS_FLAG_ENABLED      0x01u
#define K5OS_APRS_FLAG_FREQ_GUARD   0x02u

typedef struct __attribute__((packed)) {
    char     callsign[7];
    uint8_t  ssid;
    char     path[7];
    uint8_t  path_ssid;
    int32_t  lat_e4;
    int32_t  lon_e4;
    char     sym_table;
    char     sym_code;
    uint16_t beacon_sec;
    uint8_t  flags;
    char     comment[35];
} K5OS_APRS_Config_t;

typedef struct __attribute__((packed)) {
    uint16_t repeat_sec;
    uint8_t  flags;
    uint8_t  wpm;
    char     text[28];
} K5OS_Fox_Config_t;

typedef struct __attribute__((packed)) {
    uint32_t rx_freq_10hz;
    uint8_t  step_idx;
    uint8_t  modulation;
    uint8_t  bandwidth;
    uint8_t  tx_power;
    uint8_t  band;
    uint8_t  is_mr;
    uint8_t  mr_ch;
    uint8_t  flags;
    uint8_t  reserved[4];
} K5OS_VfoState_t;

extern bool gK5OS_CodeplugValid;
extern bool gK5OS_AprsEnabled;
extern bool gK5OS_AutoBeaconActive;
extern uint8_t gK5OS_AprsPresetIdx;
extern bool gK5OS_AllowCodeplugWrite;

bool     K5OS_Codeplug_HasValidHeader(void);
uint32_t K5OS_Codeplug_ComputeCrc32(void);
bool     K5OS_Codeplug_ReadSettings(K5OS_Settings_t *out);
bool     K5OS_Codeplug_WriteSettings(const K5OS_Settings_t *in);
bool     K5OS_Codeplug_ReadZone(uint8_t zone_idx, K5OS_Zone_t *out);
bool     K5OS_Codeplug_ReadChannel(uint8_t ch_idx, K5OS_Channel_t *out);
bool     K5OS_Codeplug_ReadAprsConfig(K5OS_APRS_Config_t *out);
bool     K5OS_Codeplug_WriteAprsConfig(const K5OS_APRS_Config_t *in);
bool     K5OS_Codeplug_ReadAprsPreset(uint8_t idx, char out[32]);
bool     K5OS_Codeplug_IsAprsFreqAllowed(uint32_t freq_10hz);
bool     K5OS_Codeplug_ReadFoxConfig(K5OS_Fox_Config_t *out);
bool     K5OS_Codeplug_WriteFoxConfig(const K5OS_Fox_Config_t *in);
bool     K5OS_Codeplug_ReadVfoState(uint8_t vfo, K5OS_VfoState_t *out);
bool     K5OS_Codeplug_WriteVfoState(uint8_t vfo, const K5OS_VfoState_t *in);
bool     K5OS_Codeplug_ReadWelcome(char line0[16], char line1[16]);
bool     K5OS_Codeplug_BitmapHas(const uint8_t bitmap[20], uint8_t ch_idx);

#endif /* K5OS_CODEPLUG_H */
