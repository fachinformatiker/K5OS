#ifndef K5OS_POCSAG_H
#define K5OS_POCSAG_H

#include <stdbool.h>
#include <stdint.h>

#define K5OS_POCSAG_SYNC 0x7CD215D8u
#define K5OS_POCSAG_IDLE 0x7A89C197u

/** Compute BCH(31,21) + even parity POCSAG codeword from 21-bit payload (bits 31..11). */
uint32_t K5OS_POCSAG_EncodeWord(uint32_t data21);

/** Encode an address codeword for a 21-bit RIC (function 0..3). */
uint32_t K5OS_POCSAG_AddrWord(uint32_t ric, uint8_t func);

/** Transmit a short POCSAG 1200 alphanumeric page on the active TX frequency. */
bool K5OS_POCSAG_SendText(uint32_t ric, const char *text);

#endif /* K5OS_POCSAG_H */
