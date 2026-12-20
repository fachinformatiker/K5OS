#ifndef K5OS_ZONES_H
#define K5OS_ZONES_H

#include <stdbool.h>
#include <stdint.h>

#include "k5os_codeplug.h"

void        K5OS_Zones_Init(void);
uint8_t     K5OS_Zones_GetActive(void);
const char *K5OS_Zones_GetActiveName(void);
bool        K5OS_Zones_Select(uint8_t zone_idx);
uint8_t     K5OS_Zones_Cycle(int8_t dir);
void        K5OS_Zones_CycleNext(void);
bool        K5OS_Zones_ContainsChannel(uint8_t ch_idx);

#endif /* K5OS_ZONES_H */
