#include "k5os_zones.h"

#include <string.h>

#include "audio.h"
#include "misc.h"

static uint8_t     gActiveZoneIdx = 0;
static K5OS_Zone_t gActiveZone;
static bool        gZoneLoaded = false;

void K5OS_Zones_Init(void)
{
    gActiveZoneIdx = 0;
    gZoneLoaded = false;
    if (!gK5OS_CodeplugValid) {
        return;
    }
    K5OS_Settings_t s;
    if (K5OS_Codeplug_ReadSettings(&s) && s.active_zone < K5OS_ZONE_COUNT) {
        if (K5OS_Zones_Select(s.active_zone)) {
            return;
        }
    }
    for (uint8_t i = 0; i < K5OS_ZONE_COUNT; i++) {
        if (K5OS_Zones_Select(i)) {
            return;
        }
    }
}

uint8_t K5OS_Zones_GetActive(void)
{
    return gActiveZoneIdx;
}

const char *K5OS_Zones_GetActiveName(void)
{
    if (!gZoneLoaded || gActiveZone.name[0] == '\0') {
        return "ALL";
    }
    return gActiveZone.name;
}

bool K5OS_Zones_Select(uint8_t zone_idx)
{
    if (zone_idx >= K5OS_ZONE_COUNT) {
        return false;
    }
    K5OS_Zone_t z;
    if (!K5OS_Codeplug_ReadZone(zone_idx, &z)) {
        return false;
    }
    gActiveZone = z;
    gActiveZoneIdx = zone_idx;
    gZoneLoaded = true;
    return true;
}

uint8_t K5OS_Zones_Cycle(int8_t dir)
{
    for (uint8_t step = 1; step <= K5OS_ZONE_COUNT; step++) {
        const int next = ((int)gActiveZoneIdx + (dir >= 0 ? step : -(int)step) + K5OS_ZONE_COUNT) % K5OS_ZONE_COUNT;
        if (K5OS_Zones_Select((uint8_t)next)) {
            return gActiveZoneIdx;
        }
    }
    return gActiveZoneIdx;
}

void K5OS_Zones_CycleNext(void)
{
    (void)K5OS_Zones_Cycle(1);
    gBeepToPlay = BEEP_500HZ_60MS_DOUBLE_BEEP_OPTIONAL;
    gUpdateStatus = true;
    gUpdateDisplay = true;
}

bool K5OS_Zones_ContainsChannel(uint8_t ch_idx)
{
    if (!gZoneLoaded) {
        return true; /* Fallback: allow all channels when no K5OS Zone loaded */
    }
    return K5OS_Codeplug_BitmapHas(gActiveZone.member_bitmap, ch_idx);
}
