#ifndef K5OS_APRS_RX_H
#define K5OS_APRS_RX_H

#include <stdbool.h>
#include <stdint.h>

#define K5OS_INBOX_SIZE 8u

typedef struct {
    char call[10];   /* e.g. "DL1ABC-7" */
    char text[22];   /* truncated info/message text */
} K5OS_AprsInboxEntry_t;

/** Arm/disarm the proven BK4819 FFSK 1200/1800 raw bit-pipe APRS RX engine. */
void K5OS_APRS_RX_Arm(void);
void K5OS_APRS_RX_Stop(void);

/** Poll FSK FIFO; call from main loop / 10ms tick. Returns true if a valid frame arrived. */
bool K5OS_APRS_RX_Poll(void);

/** Feed a single decoded raw bit (MSB-first from modem) into the NRZI/HDLC decoder (host-testable). */
uint16_t K5OS_APRS_RX_FeedBit(uint8_t raw_bit, uint8_t *out_frame, uint16_t out_cap);

/** Show the compact heard-stations / APRS inbox screen (bound to F + 4). */
void K5OS_APRS_RX_ShowInbox(void);

/** Number of stored entries (0..K5OS_INBOX_SIZE). */
uint8_t K5OS_APRS_RX_GetCount(void);
const K5OS_AprsInboxEntry_t *K5OS_APRS_RX_GetEntry(uint8_t idx);

#endif /* K5OS_APRS_RX_H */
