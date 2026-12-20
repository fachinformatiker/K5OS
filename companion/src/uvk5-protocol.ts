/**
 * Read-only UV-K5 serial protocol client over Web Serial (38400 8N1).
 * Matches firmware/app/uart.c framing and XOR obfuscation.
 */

const OBFUSCATION = new Uint8Array([
  0x16, 0x6c, 0x14, 0xe6, 0x2e, 0x91, 0x0d, 0x40,
  0x21, 0x35, 0xd5, 0x40, 0x13, 0x03, 0xe9, 0x80,
]);

export const EEPROM_SIZE = 0x2000; // 8 KB stock EEPROM
export const CAL_START = 0x1e00;   // Factory calibration start
export const CAL_SIZE = 0x0200;    // 512 B factory calibration sectors
const READ_CHUNK = 0x80;           // 128 B max per CMD_051B

const CMD_HELLO = 0x0514;
const REPLY_HELLO = 0x0515;
const CMD_READ_EEPROM = 0x051b;
const REPLY_READ_EEPROM = 0x051c;
const CMD_WRITE_EEPROM = 0x051d;
const REPLY_WRITE_EEPROM = 0x051e;
const WRITE_CHUNK = 0x80; // 128 B max per CMD_051D

function crc16Ccitt(data: Uint8Array): number {
  let crc = 0x0000;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i] << 8;
    for (let bit = 0; bit < 8; bit++) {
      if (crc & 0x8000) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc;
}

function xorObfuscate(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = bytes[i] ^ OBFUSCATION[i % OBFUSCATION.length];
  }
  return out;
}

function buildFrame(payload: Uint8Array): Uint8Array {
  const crc = crc16Ccitt(payload);
  const body = new Uint8Array(payload.length + 2);
  body.set(payload, 0);
  body[payload.length] = crc & 0xff;
  body[payload.length + 1] = (crc >> 8) & 0xff;

  const obfuscated = xorObfuscate(body);
  const frame = new Uint8Array(4 + obfuscated.length + 2);
  frame[0] = 0xab;
  frame[1] = 0xcd;
  frame[2] = payload.length & 0xff;
  frame[3] = (payload.length >> 8) & 0xff;
  frame.set(obfuscated, 4);
  frame[frame.length - 2] = 0xdc;
  frame[frame.length - 1] = 0xba;
  return frame;
}

export interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

export interface HandshakeInfo {
  version: string;
  hasCustomAesKey: boolean;
  isLocked: boolean;
}

export class Uvk5Client {
  private port: SerialPortLike;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private rxBuf: number[] = [];
  private timestamp = 0x64573264;

  constructor(port: SerialPortLike) {
    this.port = port;
  }

  async open(): Promise<void> {
    await this.port.open({ baudRate: 38400 });
    if (!this.port.readable || !this.port.writable) {
      throw new Error("Serial port streams are unavailable.");
    }
    this.reader = this.port.readable.getReader();
  }

  async close(): Promise<void> {
    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch {
        // Ignore close cancellation errors
      }
      this.reader.releaseLock();
      this.reader = null;
    }
    await this.port.close();
  }

  private async send(payload: Uint8Array): Promise<void> {
    if (!this.port.writable) {
      throw new Error("Serial port is not writable.");
    }
    const writer = this.port.writable.getWriter();
    try {
      await writer.write(buildFrame(payload));
    } finally {
      writer.releaseLock();
    }
  }

  private async readFrame(timeoutMs = 2000): Promise<Uint8Array> {
    if (!this.reader) {
      throw new Error("Serial port is not open.");
    }
    const deadline = performance.now() + timeoutMs;

    while (performance.now() < deadline) {
      // Scan rxBuf for 0xAB 0xCD ... 0xDC 0xBA
      while (this.rxBuf.length >= 2) {
        if (this.rxBuf[0] === 0xab && this.rxBuf[1] === 0xcd) {
          break;
        }
        this.rxBuf.shift();
      }

      if (this.rxBuf.length >= 4) {
        const len = this.rxBuf[2] | (this.rxBuf[3] << 8);
        const total = 4 + len + 2 + 2;
        if (len <= 256 && this.rxBuf.length >= total) {
          const footer0 = this.rxBuf[total - 2];
          const footer1 = this.rxBuf[total - 1];
          if (footer0 === 0xdc && footer1 === 0xba) {
            const rawBody = new Uint8Array(this.rxBuf.slice(4, 4 + len + 2));
            this.rxBuf.splice(0, total);
            const decoded = xorObfuscate(rawBody);
            return decoded.slice(0, len);
          }
          // Resync past bogus header
          this.rxBuf.shift();
          continue;
        }
      }

      const { value, done } = await Promise.race([
        this.reader.read(),
        new Promise<ReadableStreamReadResult<Uint8Array>>((_, reject) =>
          setTimeout(() => reject(new Error("Serial read timeout")), Math.max(50, deadline - performance.now())),
        ),
      ]);
      if (done) {
        throw new Error("Serial stream closed.");
      }
      if (value) {
        for (const b of value) {
          this.rxBuf.push(b);
        }
      }
    }

    throw new Error("Timed out waiting for UV-K5 response frame.");
  }

  async handshake(): Promise<HandshakeInfo> {
    this.timestamp = (Date.now() & 0xffffffff) >>> 0;
    const payload = new Uint8Array(8);
    const dv = new DataView(payload.buffer);
    dv.setUint16(0, CMD_HELLO, true);
    dv.setUint16(2, 4, true);
    dv.setUint32(4, this.timestamp, true);

    await this.send(payload);
    const reply = await this.readFrame(2500);
    const rv = new DataView(reply.buffer, reply.byteOffset, reply.byteLength);
    const id = rv.getUint16(0, true);
    if (id !== REPLY_HELLO) {
      throw new Error(`Unexpected handshake reply ID: 0x${id.toString(16)}`);
    }

    const versionBytes = reply.slice(4, 20);
    const zeroIdx = versionBytes.indexOf(0);
    const version = new TextDecoder().decode(
      zeroIdx >= 0 ? versionBytes.slice(0, zeroIdx) : versionBytes,
    );
    return {
      version,
      hasCustomAesKey: reply[20] !== 0,
      isLocked: reply[21] !== 0,
    };
  }

  async readChunk(offset: number, size: number): Promise<Uint8Array> {
    const payload = new Uint8Array(12);
    const dv = new DataView(payload.buffer);
    dv.setUint16(0, CMD_READ_EEPROM, true);
    dv.setUint16(2, 8, true);
    dv.setUint16(4, offset, true);
    dv.setUint8(6, size);
    dv.setUint8(7, 0);
    dv.setUint32(8, this.timestamp, true);

    await this.send(payload);
    const reply = await this.readFrame(2000);
    const rv = new DataView(reply.buffer, reply.byteOffset, reply.byteLength);
    const id = rv.getUint16(0, true);
    if (id !== REPLY_READ_EEPROM) {
      throw new Error(`Unexpected read reply ID: 0x${id.toString(16)}`);
    }
    const rOffset = rv.getUint16(4, true);
    const rSize = rv.getUint8(6);
    if (rOffset !== offset || rSize !== size) {
      throw new Error(`Read mismatch: got offset=0x${rOffset.toString(16)} size=${rSize}`);
    }
    return reply.slice(8, 8 + rSize);
  }

  async readFullEeprom(onProgress?: (fraction: number) => void): Promise<Uint8Array> {
    const dump = new Uint8Array(EEPROM_SIZE);
    for (let offset = 0; offset < EEPROM_SIZE; offset += READ_CHUNK) {
      const chunk = await this.readChunk(offset, READ_CHUNK);
      dump.set(chunk, offset);
      onProgress?.((offset + READ_CHUNK) / EEPROM_SIZE);
    }
    return dump;
  }

  async writeChunk(offset: number, data: Uint8Array): Promise<void> {
    if (offset + data.length > CAL_START) {
      throw new Error(
        `Blocked unsafe write to calibration region (0x${offset.toString(16)} + ${data.length}).`,
      );
    }
    const payload = new Uint8Array(12 + data.length);
    const dv = new DataView(payload.buffer);
    dv.setUint16(0, CMD_WRITE_EEPROM, true);
    dv.setUint16(2, 8 + data.length, true);
    dv.setUint16(4, offset, true);
    dv.setUint8(6, data.length);
    dv.setUint8(7, 1); // bAllowPassword
    dv.setUint32(8, this.timestamp, true);
    payload.set(data, 12);

    await this.send(payload);
    const reply = await this.readFrame(2500);
    const rv = new DataView(reply.buffer, reply.byteOffset, reply.byteLength);
    const id = rv.getUint16(0, true);
    if (id !== REPLY_WRITE_EEPROM) {
      throw new Error(`Unexpected write reply ID: 0x${id.toString(16)}`);
    }
    const rOffset = rv.getUint16(4, true);
    if (rOffset !== offset) {
      throw new Error(`Write offset mismatch: got 0x${rOffset.toString(16)}, expected 0x${offset.toString(16)}`);
    }
  }

  async writeCodeplug(
    codeplug: Uint8Array,
    onProgress?: (fraction: number) => void,
  ): Promise<void> {
    if (codeplug.length !== CAL_START) {
      throw new Error(`Invalid codeplug length: ${codeplug.length} (expected ${CAL_START}).`);
    }
    for (let offset = 0; offset < CAL_START; offset += WRITE_CHUNK) {
      const slice = codeplug.subarray(offset, offset + WRITE_CHUNK);
      await this.writeChunk(offset, slice);
      onProgress?.((offset + WRITE_CHUNK) / CAL_START);
    }
  }

  async readCodeplug(onProgress?: (fraction: number) => void): Promise<Uint8Array> {
    const out = new Uint8Array(CAL_START);
    for (let offset = 0; offset < CAL_START; offset += READ_CHUNK) {
      const chunk = await this.readChunk(offset, READ_CHUNK);
      out.set(chunk, offset);
      onProgress?.((offset + READ_CHUNK) / CAL_START);
    }
    return out;
  }
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const buf = new Uint8Array(data).buffer;
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function arraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
