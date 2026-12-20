#ifndef K5OS_KISS_H
#define K5OS_KISS_H

#include <stdbool.h>
#include <stdint.h>

#define K5OS_KISS_FEND   0xC0u
#define K5OS_KISS_FESC   0xDBu
#define K5OS_KISS_TFEND  0xDCu
#define K5OS_KISS_TFESC  0xDDu
#define K5OS_KISS_DATA   0x00u

/**
 * Encode a raw AX.25 frame (without FCS) into a standard KISS data frame:
 *   FEND 0x00 <escaped payload> FEND
 * Returns encoded byte length, or 0 if out_cap is insufficient.
 */
uint16_t K5OS_KISS_Encode(
    const uint8_t *ax25,
    uint16_t       ax25_len,
    uint8_t       *out,
    uint16_t       out_cap);

typedef struct {
    uint8_t *buf;
    uint16_t cap;
    uint16_t len;
    bool     in_frame;
    bool     escaped;
} K5OS_KISS_Rx_t;

void K5OS_KISS_RxInit(K5OS_KISS_Rx_t *rx, uint8_t *buf, uint16_t cap);

/**
 * Feed one UART byte into the KISS decoder.
 * Returns true when a complete frame is in rx->buf[0..rx->len-1]
 * (byte 0 is the KISS command/port byte; payload starts at rx->buf[1]).
 */
bool K5OS_KISS_RxFeedByte(K5OS_KISS_Rx_t *rx, uint8_t byte);

#endif /* K5OS_KISS_H */
