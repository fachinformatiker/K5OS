/**
 * Standard KISS TNC framing helpers matching firmware/k5os_kiss.c.
 */

export const KISS_FEND = 0xc0;
export const KISS_FESC = 0xdb;
export const KISS_TFEND = 0xdc;
export const KISS_TFESC = 0xdd;
export const KISS_DATA = 0x00;

export function encodeKiss(ax25: Uint8Array, cmd = KISS_DATA): Uint8Array {
  const out: number[] = [KISS_FEND, cmd & 0xff];
  for (let i = 0; i < ax25.length; i++) {
    const b = ax25[i];
    if (b === KISS_FEND) {
      out.push(KISS_FESC, KISS_TFEND);
    } else if (b === KISS_FESC) {
      out.push(KISS_FESC, KISS_TFESC);
    } else {
      out.push(b);
    }
  }
  out.push(KISS_FEND);
  return new Uint8Array(out);
}

export function decodeKissStream(bytes: Uint8Array): Uint8Array[] {
  const frames: Uint8Array[] = [];
  let cur: number[] = [];
  let inFrame = false;
  let escaped = false;

  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === KISS_FEND) {
      if (inFrame && cur.length > 1) {
        frames.push(new Uint8Array(cur.slice(1))); // strip command byte
      }
      cur = [];
      inFrame = true;
      escaped = false;
      continue;
    }
    if (!inFrame) continue;
    if (escaped) {
      escaped = false;
      if (b === KISS_TFEND) cur.push(KISS_FEND);
      else if (b === KISS_TFESC) cur.push(KISS_FESC);
      else {
        inFrame = false;
        cur = [];
      }
    } else if (b === KISS_FESC) {
      escaped = true;
    } else {
      cur.push(b);
    }
  }
  return frames;
}
