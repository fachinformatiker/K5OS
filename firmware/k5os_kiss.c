#include "k5os_kiss.h"

uint16_t K5OS_KISS_Encode(
    const uint8_t *ax25,
    uint16_t       ax25_len,
    uint8_t       *out,
    uint16_t       out_cap)
{
    if (!ax25 || !out || out_cap < 3u) {
        return 0;
    }

    uint16_t p = 0;
    out[p++] = K5OS_KISS_FEND;
    out[p++] = K5OS_KISS_DATA;

    for (uint16_t i = 0; i < ax25_len; i++) {
        const uint8_t b = ax25[i];
        if (b == K5OS_KISS_FEND) {
            if ((uint16_t)(p + 2u) >= out_cap) return 0;
            out[p++] = K5OS_KISS_FESC;
            out[p++] = K5OS_KISS_TFEND;
        } else if (b == K5OS_KISS_FESC) {
            if ((uint16_t)(p + 2u) >= out_cap) return 0;
            out[p++] = K5OS_KISS_FESC;
            out[p++] = K5OS_KISS_TFESC;
        } else {
            if ((uint16_t)(p + 1u) >= out_cap) return 0;
            out[p++] = b;
        }
    }

    if (p >= out_cap) {
        return 0;
    }
    out[p++] = K5OS_KISS_FEND;
    return p;
}

void K5OS_KISS_RxInit(K5OS_KISS_Rx_t *rx, uint8_t *buf, uint16_t cap)
{
    if (!rx) return;
    rx->buf = buf;
    rx->cap = cap;
    rx->len = 0;
    rx->in_frame = false;
    rx->escaped = false;
}

bool K5OS_KISS_RxFeedByte(K5OS_KISS_Rx_t *rx, uint8_t byte)
{
    if (!rx || !rx->buf) return false;

    if (byte == K5OS_KISS_FEND) {
        const bool ready = rx->in_frame && rx->len > 1u;
        rx->in_frame = true;
        rx->escaped = false;
        if (!ready) {
            rx->len = 0;
        }
        return ready;
    }

    if (!rx->in_frame) {
        return false;
    }

    if (rx->escaped) {
        rx->escaped = false;
        if (byte == K5OS_KISS_TFEND) {
            byte = K5OS_KISS_FEND;
        } else if (byte == K5OS_KISS_TFESC) {
            byte = K5OS_KISS_FESC;
        } else {
            rx->in_frame = false;
            rx->len = 0;
            return false;
        }
    } else if (byte == K5OS_KISS_FESC) {
        rx->escaped = true;
        return false;
    }

    if (rx->len < rx->cap) {
        rx->buf[rx->len++] = byte;
    } else {
        rx->in_frame = false;
        rx->len = 0;
    }
    return false;
}
