#ifndef K5OS_APRS_FOX_H
#define K5OS_APRS_FOX_H

#include <stdbool.h>
#include <stdint.h>

#include "driver/keyboard.h"
#include "radio.h"

void K5OS_Open(const Vfo_t *v);
bool K5OS_Key(KEY_Code_t key, const Vfo_t *v, uint32_t now);   /* false = closed */
void K5OS_Tick(const Vfo_t *v, uint32_t now);
void K5OS_Draw(void);
void K5OS_FoxStop(void);
bool K5OS_FoxActive(void);

#endif /* K5OS_APRS_FOX_H */
