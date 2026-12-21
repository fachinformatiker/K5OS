#include "k5os_codeplug.h"

#include <string.h>

#include "driver/eeprom.h"

bool gK5OS_CodeplugValid = false;
bool gK5OS_AprsEnabled = false;
bool gK5OS_AutoBeaconActive = true;
uint8_t gK5OS_AprsPresetIdx = 0;
bool gK5OS_AllowCodeplugWrite = false;

static uint32_t crc32_update(uint32_t crc, const uint8_t *buf, uint16_t len)
{
    for (uint16_t i = 0; i < len; i++) {
        crc ^= buf[i];
        for (uint8_t b = 0; b < 8; b++) {
            const uint32_t mask = -(crc & 1u);
            crc = (crc >> 1) ^ (0xEDB88320u & mask);
        }
    }
    return crc;
}

uint32_t K5OS_Codeplug_ComputeCrc32(void)
{
    uint8_t  chunk[32];
    uint32_t crc = 0xFFFFFFFFu;

    for (uint16_t addr = K5OS_HEADER_SIZE; addr < K5OS_CODEPLUG_SIZE; addr += sizeof(chunk)) {
        EEPROM_ReadBuffer(addr, chunk, sizeof(chunk));
        crc = crc32_update(crc, chunk, sizeof(chunk));
    }
    return ~crc;
}

bool K5OS_Codeplug_HasValidHeader(void)
{
    K5OS_Header_t hdr;
    EEPROM_ReadBuffer(K5OS_HEADER_OFFSET, &hdr, sizeof(hdr));

    if (hdr.magic[0] != 'K' || hdr.magic[1] != '5' ||
        hdr.magic[2] != 'O' || hdr.magic[3] != 'S') {
        return false;
    }
    if (hdr.schema_version != K5OS_SCHEMA_VERSION) {
        return false;
    }
    return hdr.crc32 == K5OS_Codeplug_ComputeCrc32();
}

bool K5OS_Codeplug_ReadSettings(K5OS_Settings_t *out)
{
    if (!out) {
        return false;
    }
    EEPROM_ReadBuffer(K5OS_SETTINGS_OFFSET, out, sizeof(*out));
    return true;
}

bool K5OS_Codeplug_WriteSettings(const K5OS_Settings_t *in)
{
    if (!in || !gK5OS_CodeplugValid) {
        return false;
    }
    uint8_t buf[16];
    EEPROM_ReadBuffer(K5OS_SETTINGS_OFFSET, buf, sizeof(buf));
    memcpy(buf, in, sizeof(*in));
    gK5OS_AllowCodeplugWrite = true;
    EEPROM_WriteBuffer(K5OS_SETTINGS_OFFSET, buf);
    EEPROM_WriteBuffer(K5OS_SETTINGS_OFFSET + 8u, buf + 8u);

    /* Reseal header CRC-32 without ever touching 0x1E00..0x1FFF calibration */
    K5OS_Header_t hdr;
    EEPROM_ReadBuffer(K5OS_HEADER_OFFSET, &hdr, sizeof(hdr));
    hdr.crc32 = K5OS_Codeplug_ComputeCrc32();
    EEPROM_WriteBuffer(K5OS_HEADER_OFFSET + 24u, ((const uint8_t *)&hdr) + 24u);
    gK5OS_AllowCodeplugWrite = false;
    return true;
}

bool K5OS_Codeplug_ReadZone(uint8_t zone_idx, K5OS_Zone_t *out)
{
    if (!out || zone_idx >= K5OS_ZONE_COUNT) {
        return false;
    }
    const uint16_t addr = (uint16_t)(K5OS_ZONES_OFFSET + (uint16_t)zone_idx * K5OS_ZONE_SIZE);
    EEPROM_ReadBuffer(addr, out, sizeof(*out));
    return (out->flags & 0x01u) != 0;
}

bool K5OS_Codeplug_ReadChannel(uint8_t ch_idx, K5OS_Channel_t *out)
{
    if (!out || ch_idx >= K5OS_CHANNEL_COUNT) {
        return false;
    }
    const uint16_t addr = (uint16_t)(K5OS_CHANNELS_OFFSET + (uint16_t)ch_idx * K5OS_CHANNEL_SIZE);
    EEPROM_ReadBuffer(addr, out, sizeof(*out));
    return (out->flags & 0x01u) != 0;
}

bool K5OS_Codeplug_ReadAprsConfig(K5OS_APRS_Config_t *out)
{
    if (!out) {
        return false;
    }
    EEPROM_ReadBuffer(K5OS_APRS_OFFSET, out, sizeof(*out));
    return (out->flags & 0x01u) != 0;
}

bool K5OS_Codeplug_ReadAprsPreset(uint8_t idx, char out[32])
{
    if (!out || idx >= K5OS_APRS_PRESET_COUNT) {
        return false;
    }
    const uint16_t addr = (uint16_t)(K5OS_APRS_PRESET_OFFSET + (uint16_t)idx * K5OS_APRS_PRESET_SIZE);
    EEPROM_ReadBuffer(addr, out, K5OS_APRS_PRESET_SIZE);
    out[K5OS_APRS_PRESET_SIZE - 1u] = '\0';
    return out[0] != '\0';
}

bool K5OS_Codeplug_IsAprsFreqAllowed(uint32_t freq_10hz)
{
    uint32_t freqs[K5OS_APRS_FREQ_COUNT];
    EEPROM_ReadBuffer(K5OS_APRS_FREQS_OFFSET, freqs, sizeof(freqs));
    bool any = false;
    for (uint8_t i = 0; i < K5OS_APRS_FREQ_COUNT; i++) {
        if (freqs[i] != 0u) {
            any = true;
            if (freqs[i] == freq_10hz) {
                return true;
            }
        }
    }
    if (any) {
        return false;
    }
    /* Built-in defaults when codeplug has no custom list (10 Hz units) */
    return freq_10hz == 14480000u || freq_10hz == 14439000u || freq_10hz == 14517500u ||
           freq_10hz == 14466000u || freq_10hz == 43250000u || freq_10hz == 43380000u;
}

bool K5OS_Codeplug_ReadFoxConfig(K5OS_Fox_Config_t *out)
{
    if (!out) {
        return false;
    }
    EEPROM_ReadBuffer(K5OS_FOX_OFFSET, out, sizeof(*out));
    out->text[sizeof(out->text) - 1u] = '\0';
    return out->text[0] != '\0';
}

static void k5os_reseal_crc(void)
{
    K5OS_Header_t hdr;
    EEPROM_ReadBuffer(K5OS_HEADER_OFFSET, &hdr, sizeof(hdr));
    hdr.crc32 = K5OS_Codeplug_ComputeCrc32();
    EEPROM_WriteBuffer(K5OS_HEADER_OFFSET + 24u, ((const uint8_t *)&hdr) + 24u);
}

static bool k5os_write_block(uint16_t addr, const void *data, uint16_t len)
{
    if (!data || !gK5OS_CodeplugValid || (uint32_t)addr + len > K5OS_CAL_START) {
        return false;
    }
    const uint8_t *src = (const uint8_t *)data;
    gK5OS_AllowCodeplugWrite = true;
    for (uint16_t off = 0; off < len; off += 8u) {
        EEPROM_WriteBuffer((uint16_t)(addr + off), src + off);
    }
    k5os_reseal_crc();
    gK5OS_AllowCodeplugWrite = false;
    return true;
}

bool K5OS_Codeplug_WriteAprsConfig(const K5OS_APRS_Config_t *in)
{
    return k5os_write_block(K5OS_APRS_OFFSET, in, sizeof(*in));
}

bool K5OS_Codeplug_WriteFoxConfig(const K5OS_Fox_Config_t *in)
{
    return k5os_write_block(K5OS_FOX_OFFSET, in, sizeof(*in));
}

bool K5OS_Codeplug_ReadVfoState(uint8_t vfo, K5OS_VfoState_t *out)
{
    if (!out || vfo >= 2u) {
        return false;
    }
    EEPROM_ReadBuffer((uint16_t)(K5OS_VFO_STATE_OFFSET + vfo * K5OS_VFO_STATE_SIZE), out, sizeof(*out));
    return (out->flags & 0x01u) != 0u;
}

bool K5OS_Codeplug_WriteVfoState(uint8_t vfo, const K5OS_VfoState_t *in)
{
    if (vfo >= 2u) {
        return false;
    }
    return k5os_write_block((uint16_t)(K5OS_VFO_STATE_OFFSET + vfo * K5OS_VFO_STATE_SIZE), in, sizeof(*in));
}

bool K5OS_Codeplug_ReadWelcome(char line0[16], char line1[16])
{
    if (!line0 || !line1) {
        return false;
    }
    EEPROM_ReadBuffer(K5OS_WELCOME_OFFSET, line0, K5OS_WELCOME_SIZE);
    EEPROM_ReadBuffer(K5OS_WELCOME_OFFSET + K5OS_WELCOME_SIZE, line1, K5OS_WELCOME_SIZE);
    line0[15] = '\0';
    line1[15] = '\0';
    return line0[0] != '\0' || line1[0] != '\0';
}

bool K5OS_Codeplug_BitmapHas(const uint8_t bitmap[20], uint8_t ch_idx)
{
    if (ch_idx >= K5OS_CHANNEL_COUNT) {
        return false;
    }
    return (bitmap[ch_idx >> 3] & (uint8_t)(1u << (ch_idx & 7u))) != 0;
}
