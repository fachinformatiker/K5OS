/**
 * UV-K5 V1 (DP32G030) Web Serial DFU firmware flasher.
 * Uses the real Quansheng bootloader protocol (38400 8N1, XOR + CRC-16/XMODEM):
 *   1. Radio in DFU mode (PTT + Power On, flashlight LED on) emits 0x0518 beacon
 *   2. Host sends 0x0530 handshake/version packet
 *   3. Host sends 256 B pages via 0x0519 and WAITS for 0x051A ACK per page
 *   4. Host sends 0x05DD reboot (or radio reboots automatically after last page)
 */

import type { SerialPortLike } from "./uvk5-protocol";

const OBFUSCATION = new Uint8Array([
  0x16, 0x6c, 0x14, 0xe6, 0x2e, 0x91, 0x0d, 0x40,
  0x21, 0x35, 0xd5, 0x40, 0x13, 0x03, 0xe9, 0x80,
]);

const FW_OBFUSCATION = new Uint8Array([
  0x47, 0x22, 0xc0, 0x52, 0x5d, 0x57, 0x48, 0x94, 0xb1, 0x60, 0x60, 0xdb, 0x6f, 0xe3, 0x4c, 0x7c,
  0xd8, 0x4a, 0xd6, 0x8b, 0x30, 0xec, 0x25, 0xe0, 0x4c, 0xd9, 0x00, 0x7f, 0xbf, 0xe3, 0x54, 0x05,
  0xe9, 0x3a, 0x97, 0x6b, 0xb0, 0x6e, 0x0c, 0xfb, 0xb1, 0x1a, 0xe2, 0xc9, 0xc1, 0x56, 0x47, 0xe9,
  0xba, 0xf1, 0x42, 0xb6, 0x67, 0x5f, 0x0f, 0x96, 0xf7, 0xc9, 0x3c, 0x84, 0x1b, 0x26, 0xe1, 0x4e,
  0x3b, 0x6f, 0x66, 0xe6, 0xa0, 0x6a, 0xb0, 0xbf, 0xc6, 0xa5, 0x70, 0x3a, 0xba, 0x18, 0x9e, 0x27,
  0x1a, 0x53, 0x5b, 0x71, 0xb1, 0x94, 0x1e, 0x18, 0xf2, 0xd6, 0x81, 0x02, 0x22, 0xfd, 0x5a, 0x28,
  0x91, 0xdb, 0xba, 0x5d, 0x64, 0xc6, 0xfe, 0x86, 0x83, 0x9c, 0x50, 0x1c, 0x73, 0x03, 0x11, 0xd6,
  0xaf, 0x30, 0xf4, 0x2c, 0x77, 0xb2, 0x7d, 0xbb, 0x3f, 0x29, 0x28, 0x57, 0x22, 0xd6, 0x92, 0x8b,
]);

const MSG_BL_BEACON = 0x0518;
const MSG_BL_BEACON_V5 = 0x057d;
const MSG_BL_VERSION = 0x0530;
const MSG_FLASH_PAGE = 0x0519;
const MSG_FLASH_ACK = 0x051a;

function crc16Xmodem(data: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i] << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function xorObfuscate(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = data[i] ^ OBFUSCATION[i % OBFUSCATION.length];
  }
  return out;
}

function packCommand(payload: Uint8Array): Uint8Array {
  const crc = crc16Xmodem(payload);
  const body = new Uint8Array(payload.length + 2);
  body.set(payload, 0);
  body[payload.length] = crc & 0xff;
  body[payload.length + 1] = (crc >> 8) & 0xff;
  const enc = xorObfuscate(body);
  const frame = new Uint8Array(4 + enc.length + 2);
  frame[0] = 0xab;
  frame[1] = 0xcd;
  frame[2] = payload.length & 0xff;
  frame[3] = (payload.length >> 8) & 0xff;
  frame.set(enc, 4);
  frame[frame.length - 2] = 0xdc;
  frame[frame.length - 1] = 0xba;
  return frame;
}

export interface UnpackedFirmware {
  raw: Uint8Array;
  /** Raw 16-byte header from 0x2000..0x2010 (e.g. "*K5OS v1.0") */
  rawVersion: string;
  /** Display label with leading '*' stripped (e.g. "K5OS v1.0") */
  version: string;
}

/**
 * Unpack a UV-K5 *.packed.bin image (validates CRC-16/XMODEM, extracts 16 B version header,
 * and returns the raw firmware bytes padded to a 256-byte page boundary).
 */
export function unpackFirmwareWithMeta(packed: Uint8Array): UnpackedFirmware {
  if (packed.length < 0x2012) {
    throw new Error("Firmware file is too small to be a valid .packed.bin image.");
  }
  const body = packed.subarray(0, packed.length - 2);
  const storedCrc = packed[packed.length - 2] | (packed[packed.length - 1] << 8);
  const actualCrc = crc16Xmodem(body);
  if (storedCrc !== actualCrc) {
    throw new Error(
      `Firmware CRC-16/XMODEM mismatch (stored=0x${storedCrc.toString(16)}, actual=0x${actualCrc.toString(16)}).`,
    );
  }
  const plain = new Uint8Array(body.length);
  for (let i = 0; i < body.length; i++) {
    plain[i] = body[i] ^ FW_OBFUSCATION[i % FW_OBFUSCATION.length];
  }
  const verSlice = plain.subarray(0x2000, 0x2010);
  const nulIdx = verSlice.indexOf(0);
  const rawVersion = new TextDecoder()
    .decode(nulIdx >= 0 ? verSlice.subarray(0, nulIdx) : verSlice)
    .replace(/[^\x20-\x7e]/g, "")
    .trim();
  const version = rawVersion.replace(/^\*+/, "").trim();
  const raw = new Uint8Array(plain.length - 16);
  raw.set(plain.subarray(0, 0x2000), 0);
  raw.set(plain.subarray(0x2010), 0x2000);
  if (raw.length > 0xf000) {
    throw new Error(`Firmware exceeds 60 KB flash ceiling (${raw.length} B).`);
  }
  const paddedLen = Math.ceil(raw.length / 256) * 256;
  const padded = new Uint8Array(paddedLen);
  padded.set(raw, 0);
  return { raw: padded, rawVersion, version };
}

export function unpackFirmware(packed: Uint8Array): Uint8Array {
  return unpackFirmwareWithMeta(packed).raw;
}

async function readFrame(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  rxBuf: number[],
  timeoutMs: number,
): Promise<{ id: number; payload: Uint8Array }> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    while (rxBuf.length >= 2 && !(rxBuf[0] === 0xab && rxBuf[1] === 0xcd)) {
      rxBuf.shift();
    }
    if (rxBuf.length >= 4) {
      const len = rxBuf[2] | (rxBuf[3] << 8);
      const total = 4 + len + 2 + 2;
      if (len <= 256 && rxBuf.length >= total) {
        if (rxBuf[total - 2] === 0xdc && rxBuf[total - 1] === 0xba) {
          const decoded = xorObfuscate(new Uint8Array(rxBuf.slice(4, 4 + len + 2)));
          rxBuf.splice(0, total);
          const payload = decoded.slice(0, len);
          const id = payload[0] | (payload[1] << 8);
          return { id, payload };
        }
        rxBuf.shift();
        continue;
      }
    }
    const { value, done } = await Promise.race([
      reader.read(),
      new Promise<ReadableStreamReadResult<Uint8Array>>((_, reject) =>
        setTimeout(() => reject(new Error("DFU read timeout")), Math.max(50, deadline - performance.now())),
      ),
    ]);
    if (done) throw new Error("Serial stream closed.");
    if (value) {
      for (const b of value) rxBuf.push(b);
    }
  }
  throw new Error("Timed out waiting for UV-K5 bootloader response.");
}

export async function flashFirmwareDFU(
  port: SerialPortLike,
  packed: Uint8Array,
  onProgress: (fraction: number, status: string) => void,
  onLog?: (msg: string) => void,
): Promise<void> {
  const { raw, rawVersion, version } = unpackFirmwareWithMeta(packed);
  const fwLabel = version || "firmware";
  onLog?.(`Unpacked firmware "${fwLabel}": ${raw.length} B (${raw.length / 256} pages of 256 B).`);
  await port.open({ baudRate: 38400 });
  if (!port.readable || !port.writable) {
    throw new Error("Serial port streams are unavailable.");
  }

  const reader = port.readable.getReader();
  const writer = port.writable.getWriter();
  const rxBuf: number[] = [];

  try {
    // 1. Wait for real bootloader beacon (0x0518)
    onProgress(0, "Waiting for bootloader beacon (hold PTT + Power On)...");
    let beacon;
    try {
      beacon = await readFrame(reader, rxBuf, 4500);
    } catch {
      throw new Error(
        "No DFU bootloader beacon received! Turn the radio OFF, hold PTT, turn ON (flashlight LED must stay lit), then click Flash.",
      );
    }

    if (beacon.id === MSG_BL_BEACON_V5) {
      throw new Error(
        "Detected newer v5+ bootloader (0x057D). This flasher currently supports classic UV-K5 V1 bootloaders (0x0518).",
      );
    }
    if (beacon.id !== MSG_BL_BEACON) {
      throw new Error(
        `Unexpected reply 0x${beacon.id.toString(16)} — radio does not appear to be in DFU mode.`,
      );
    }

    const verBytes = beacon.payload.slice(20, 36);
    const z = verBytes.indexOf(0);
    const blVer = new TextDecoder().decode(z >= 0 ? verBytes.slice(0, z) : verBytes);
    onLog?.(`Bootloader beacon 0x${beacon.id.toString(16)}: version="${blVer || "unknown"}"`);
    onProgress(0.02, `Bootloader ready (${blVer || "unknown"}). Sending handshake...`);

    // 2. Send 0x0530 handshake/version packet
    const hello = new Uint8Array(20);
    const hv = new DataView(hello.buffer);
    hv.setUint16(0, MSG_BL_VERSION, true);
    hv.setUint16(2, 16, true);
    const helloVer = (rawVersion || "*K5OS").slice(0, 16);
    hello.set(new TextEncoder().encode(helloVer), 4);
    await writer.write(packCommand(hello));

    // 3. Write 256-byte pages via 0x0519 and WAIT for 0x051A ACK on every page
    const totalPages = raw.length / 256;
    const ts = (Date.now() & 0xffffffff) >>> 0;
    for (let page = 0; page < totalPages; page++) {
      const cmd = new Uint8Array(16 + 256);
      const dv = new DataView(cmd.buffer);
      dv.setUint16(0, MSG_FLASH_PAGE, true);
      dv.setUint16(2, 12 + 256, true);
      dv.setUint32(4, ts, true);
      dv.setUint16(8, page, true);
      dv.setUint16(10, totalPages, true);
      dv.setUint16(12, 256, true);
      dv.setUint16(14, 0, true);
      cmd.set(raw.subarray(page * 256, (page + 1) * 256), 16);

      await writer.write(packCommand(cmd));

      let ack = await readFrame(reader, rxBuf, 2000);
      while (ack.id === MSG_BL_BEACON) {
        ack = await readFrame(reader, rxBuf, 2000);
      }
      if (ack.id !== MSG_FLASH_ACK) {
        throw new Error(
          `Page ${page + 1}/${totalPages} rejected (reply ID 0x${ack.id.toString(16)}).`,
        );
      }
      const ackedPage = ack.payload[8] | (ack.payload[9] << 8);
      const errCode = ack.payload[10] | (ack.payload[11] << 8);
      if (ackedPage !== page) {
        throw new Error(
          `Page mismatch: sent ${page}, bootloader echoed ${ackedPage} (err=${errCode}).`,
        );
      }
      if (errCode !== 0) {
        throw new Error(`Bootloader reported error ${errCode} on page ${page + 1}/${totalPages}.`);
      }

      onProgress((page + 1) / totalPages, `Verified page ${page + 1}/${totalPages}...`);
    }

    onProgress(1, `Flash verified complete! Radio is rebooting into ${fwLabel}.`);
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
    reader.releaseLock();
    writer.releaseLock();
    await port.close().catch(() => {});
  }
}
