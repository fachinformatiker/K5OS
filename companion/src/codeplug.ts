/**
 * K5OS Codeplug v1 binary encoder / decoder.
 * Matches docs/codeplug-schema.md byte-for-byte (little-endian, CRC-32 protected).
 */

export const CODEPLUG_SIZE = 0x1e00;        // 7,680 B (0x0000..0x1DFF)
export const HEADER_OFFSET = 0x0000;
export const HEADER_SIZE = 32;
export const SETTINGS_OFFSET = 0x0020;
export const SETTINGS_SIZE = 128;
export const ZONES_OFFSET = 0x00a0;
export const ZONE_COUNT = 16;
export const ZONE_SIZE = 32;
export const SCANLISTS_OFFSET = 0x02a0;
export const SCANLIST_COUNT = 8;
export const SCANLIST_SIZE = 32;
export const CHANNELS_OFFSET = 0x03a0;
export const CHANNEL_COUNT = 160;
export const CHANNEL_SIZE = 32;
export const APRS_OFFSET = 0x17a0;
export const APRS_SIZE = 64;
export const APRS_PRESET_OFFSET = 0x17e0;
export const APRS_PRESET_COUNT = 3;
export const APRS_PRESET_SIZE = 32;
export const APRS_FREQS_OFFSET = 0x1840;
export const APRS_FREQ_COUNT = 8;
export const FOX_OFFSET = 0x1860;
export const FOX_SIZE = 32;
export const WELCOME_OFFSET = 0x18c0;
export const WELCOME_SIZE = 16;

export const MAGIC = "K5OS";
export const SCHEMA_VERSION = 1;

export type Modulation = "FM" | "AM" | "USB";
export type Bandwidth = "W" | "N" | "N+";

export interface K5Channel {
  index: number;
  valid: boolean;
  rxFreq10Hz: number;
  txOffset10Hz: number; // Signed offset in 10 Hz units
  rxTone: number;       // Packed: (codeType << 12) | codeIndex
  txTone: number;
  modulation: Modulation;
  bandwidth: Bandwidth;
  busyLock: boolean;
  reverse: boolean;
  txPower: number;
  stepIdx: number;
  squelchOverride: number;
  name: string;
}

export interface K5Zone {
  index: number;
  enabled: boolean;
  name: string;
  members: number[]; // Channel indices 0..159
}

export interface K5ScanList {
  index: number;
  flags: number;
  priorityCh: number; // 0..159 or 0xFF for none
  name: string;
  members: number[];  // Channel indices 0..159
}

export interface K5Settings {
  squelchLevel: number;
  txTimeout: number;
  micSensitivity: number;
  backlightMin: number;
  backlightMax: number;
  backlightTime: number;
  batterySave: number;
  dualWatch: number;
  channelDisplayMode: number;
  tailToneElim: boolean;
  activeZone: number;
}

export interface K5AprsConfig {
  enabled: boolean;
  freqGuard?: boolean;
  callsign: string;
  ssid: number;
  path: string;
  pathSsid: number;
  latE4: number;
  lonE4: number;
  symTable: string;
  symCode: string;
  beaconSec: number;
  comment: string;
}

export interface K5FoxConfig {
  repeatSec: number;
  enabled: boolean;
  wpm: number;
  text: string;
}

export interface K5Codeplug {
  version: number;
  settings: K5Settings;
  zones: K5Zone[];
  scanLists: K5ScanList[];
  channels: K5Channel[];
  aprs?: K5AprsConfig;
  aprsPresets?: string[];
  aprsAllowedFreqs?: number[]; // Up to 8 allowed APRS freqs in 10 Hz units
  fox?: K5FoxConfig;
  welcome?: [string, string];
}

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeAscii(target: Uint8Array, offset: number, maxLen: number, text: string): void {
  const enc = new TextEncoder().encode(text.slice(0, maxLen));
  target.fill(0, offset, offset + maxLen);
  target.set(enc, offset);
}

function readAscii(src: Uint8Array, offset: number, maxLen: number): string {
  let end = offset;
  while (end < offset + maxLen && src[end] >= 0x20 && src[end] <= 0x7e) {
    end++;
  }
  return new TextDecoder().decode(src.slice(offset, end)).trimEnd();
}

function writeBitmap(target: Uint8Array, offset: number, members: number[]): void {
  target.fill(0, offset, offset + 20);
  for (const ch of members) {
    if (ch >= 0 && ch < CHANNEL_COUNT) {
      target[offset + (ch >> 3)] |= 1 << (ch & 7);
    }
  }
}

function readBitmap(src: Uint8Array, offset: number): number[] {
  const out: number[] = [];
  for (let ch = 0; ch < CHANNEL_COUNT; ch++) {
    if (src[offset + (ch >> 3)] & (1 << (ch & 7))) {
      out.push(ch);
    }
  }
  return out;
}

const MOD_TO_BITS: Record<Modulation, number> = { FM: 0, AM: 1, USB: 2 };
const BITS_TO_MOD: Modulation[] = ["FM", "AM", "USB", "FM"];
const BW_TO_BITS: Record<Bandwidth, number> = { W: 0, N: 1, "N+": 2 };
const BITS_TO_BW: Bandwidth[] = ["W", "N", "N+", "W"];

export function encodeCodeplug(cp: K5Codeplug): Uint8Array {
  const buf = new Uint8Array(CODEPLUG_SIZE);
  const dv = new DataView(buf.buffer);

  // Settings (0x0020..0x009F)
  let s = SETTINGS_OFFSET;
  buf[s++] = cp.settings.squelchLevel & 0xff;
  buf[s++] = cp.settings.txTimeout & 0xff;
  buf[s++] = cp.settings.micSensitivity & 0xff;
  buf[s++] = cp.settings.backlightMin & 0xff;
  buf[s++] = cp.settings.backlightMax & 0xff;
  buf[s++] = cp.settings.backlightTime & 0xff;
  buf[s++] = cp.settings.batterySave & 0xff;
  buf[s++] = cp.settings.dualWatch & 0xff;
  buf[s++] = cp.settings.channelDisplayMode & 0xff;
  buf[s++] = cp.settings.tailToneElim ? 1 : 0;
  buf[s++] = cp.settings.activeZone & 0xff;

  // Zones (0x00A0..0x029F)
  for (const z of cp.zones) {
    if (z.index < 0 || z.index >= ZONE_COUNT) continue;
    const base = ZONES_OFFSET + z.index * ZONE_SIZE;
    writeAscii(buf, base, 10, z.name);
    buf[base + 10] = z.enabled ? 1 : 0;
    buf[base + 11] = 0;
    writeBitmap(buf, base + 12, z.members);
  }

  // Scan Lists (0x02A0..0x039F)
  for (const sl of cp.scanLists) {
    if (sl.index < 0 || sl.index >= SCANLIST_COUNT) continue;
    const base = SCANLISTS_OFFSET + sl.index * SCANLIST_SIZE;
    writeAscii(buf, base, 10, sl.name);
    buf[base + 10] = sl.flags & 0xff;
    buf[base + 11] = sl.priorityCh & 0xff;
    writeBitmap(buf, base + 12, sl.members);
  }

  // Channels (0x03A0..0x179F)
  for (const ch of cp.channels) {
    if (ch.index < 0 || ch.index >= CHANNEL_COUNT) continue;
    const base = CHANNELS_OFFSET + ch.index * CHANNEL_SIZE;
    dv.setUint32(base, ch.rxFreq10Hz >>> 0, true);
    dv.setInt32(base + 4, ch.txOffset10Hz | 0, true);
    dv.setUint16(base + 8, ch.rxTone & 0xffff, true);
    dv.setUint16(base + 10, ch.txTone & 0xffff, true);
    const flags =
      (ch.valid ? 0x01 : 0) |
      ((MOD_TO_BITS[ch.modulation] & 0x03) << 1) |
      ((BW_TO_BITS[ch.bandwidth] & 0x03) << 3) |
      (ch.busyLock ? 0x20 : 0) |
      (ch.reverse ? 0x40 : 0);
    buf[base + 12] = flags;
    buf[base + 13] = ch.txPower & 0xff;
    buf[base + 14] = ch.stepIdx & 0xff;
    buf[base + 15] = ch.squelchOverride & 0xff;
    writeAscii(buf, base + 16, 12, ch.name);
  }

  // APRS Config (0x17A0..0x17DF)
  if (cp.aprs) {
    const a = APRS_OFFSET;
    writeAscii(buf, a, 7, cp.aprs.callsign.toUpperCase());
    buf[a + 7] = cp.aprs.ssid & 0x0f;
    writeAscii(buf, a + 8, 7, cp.aprs.path.toUpperCase());
    buf[a + 15] = cp.aprs.pathSsid & 0x0f;
    dv.setInt32(a + 16, cp.aprs.latE4 | 0, true);
    dv.setInt32(a + 20, cp.aprs.lonE4 | 0, true);
    buf[a + 24] = (cp.aprs.symTable || "/").charCodeAt(0);
    buf[a + 25] = (cp.aprs.symCode || ">").charCodeAt(0);
    dv.setUint16(a + 26, cp.aprs.beaconSec & 0xffff, true);
    buf[a + 28] = (cp.aprs.enabled ? 0x01 : 0) | (cp.aprs.freqGuard ? 0x02 : 0);
    writeAscii(buf, a + 29, 35, cp.aprs.comment);
  }

  // APRS Comment Presets (0x17E0..0x183F)
  if (cp.aprsPresets) {
    for (let i = 0; i < APRS_PRESET_COUNT; i++) {
      writeAscii(buf, APRS_PRESET_OFFSET + i * APRS_PRESET_SIZE, APRS_PRESET_SIZE, cp.aprsPresets[i] || "");
    }
  }

  // Allowed APRS Frequencies (0x1840..0x185F, 8 x uint32 LE in 10 Hz units)
  if (cp.aprsAllowedFreqs) {
    for (let i = 0; i < APRS_FREQ_COUNT; i++) {
      dv.setUint32(APRS_FREQS_OFFSET + i * 4, (cp.aprsAllowedFreqs[i] || 0) >>> 0, true);
    }
  }

  // Fox Mode CW Beacon Config (0x1860..0x187F, 32 B)
  if (cp.fox) {
    const f = FOX_OFFSET;
    dv.setUint16(f, Math.max(0, Math.min(65535, cp.fox.repeatSec || 30)), true);
    buf[f + 2] = cp.fox.enabled ? 1 : 0;
    buf[f + 3] = Math.max(0, Math.min(40, cp.fox.wpm || 15));
    writeAscii(buf, f + 4, 27, cp.fox.text.toUpperCase());
  }

  // Welcome Banner (0x18C0..0x18DF, 2 x 16 B ASCII)
  if (cp.welcome) {
    writeAscii(buf, WELCOME_OFFSET, WELCOME_SIZE, cp.welcome[0] || "");
    writeAscii(buf, WELCOME_OFFSET + WELCOME_SIZE, WELCOME_SIZE, cp.welcome[1] || "");
  }

  // Header (0x0000..0x001F)
  writeAscii(buf, HEADER_OFFSET, 4, MAGIC);
  dv.setUint16(4, SCHEMA_VERSION, true);
  dv.setUint16(6, 0, true);
  dv.setUint16(8, CHANNEL_COUNT, true);
  dv.setUint8(10, ZONE_COUNT);
  dv.setUint8(11, SCANLIST_COUNT);
  const checksum = crc32(buf.subarray(HEADER_SIZE));
  dv.setUint32(28, checksum, true);

  return buf;
}

export function isK5Codeplug(raw: Uint8Array): boolean {
  if (raw.length < CODEPLUG_SIZE) return false;
  return (
    raw[0] === 0x4b &&
    raw[1] === 0x35 &&
    raw[2] === 0x4f &&
    raw[3] === 0x53
  );
}

export function decodeCodeplug(raw: Uint8Array): K5Codeplug {
  if (!isK5Codeplug(raw)) {
    throw new Error("Invalid K5OS codeplug magic.");
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const version = dv.getUint16(4, true);
  if (version !== SCHEMA_VERSION) {
    throw new Error(`Unsupported K5OS codeplug schema version: ${version}`);
  }
  const storedCrc = dv.getUint32(28, true);
  const actualCrc = crc32(raw.subarray(HEADER_SIZE, CODEPLUG_SIZE));
  if (storedCrc !== actualCrc) {
    throw new Error(
      `K5OS codeplug CRC-32 mismatch (stored=0x${storedCrc.toString(16)}, actual=0x${actualCrc.toString(16)}).`,
    );
  }

  let s = SETTINGS_OFFSET;
  const settings: K5Settings = {
    squelchLevel: raw[s++],
    txTimeout: raw[s++],
    micSensitivity: raw[s++],
    backlightMin: raw[s++],
    backlightMax: raw[s++],
    backlightTime: raw[s++],
    batterySave: raw[s++],
    dualWatch: raw[s++],
    channelDisplayMode: raw[s++],
    tailToneElim: raw[s++] !== 0,
    activeZone: raw[s++],
  };

  const zones: K5Zone[] = [];
  for (let i = 0; i < ZONE_COUNT; i++) {
    const base = ZONES_OFFSET + i * ZONE_SIZE;
    const enabled = (raw[base + 10] & 1) !== 0;
    const name = readAscii(raw, base, 10);
    const members = readBitmap(raw, base + 12);
    if (enabled || name.length > 0 || members.length > 0) {
      zones.push({ index: i, enabled, name, members });
    }
  }

  const scanLists: K5ScanList[] = [];
  for (let i = 0; i < SCANLIST_COUNT; i++) {
    const base = SCANLISTS_OFFSET + i * SCANLIST_SIZE;
    const name = readAscii(raw, base, 10);
    const flags = raw[base + 10];
    const priorityCh = raw[base + 11];
    const members = readBitmap(raw, base + 12);
    if (name.length > 0 || members.length > 0) {
      scanLists.push({ index: i, flags, priorityCh, name, members });
    }
  }

  const channels: K5Channel[] = [];
  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const base = CHANNELS_OFFSET + i * CHANNEL_SIZE;
    const flags = raw[base + 12];
    const valid = (flags & 0x01) !== 0;
    if (!valid) continue;
    channels.push({
      index: i,
      valid,
      rxFreq10Hz: dv.getUint32(base, true),
      txOffset10Hz: dv.getInt32(base + 4, true),
      rxTone: dv.getUint16(base + 8, true),
      txTone: dv.getUint16(base + 10, true),
      modulation: BITS_TO_MOD[(flags >> 1) & 0x03],
      bandwidth: BITS_TO_BW[(flags >> 3) & 0x03],
      busyLock: (flags & 0x20) !== 0,
      reverse: (flags & 0x40) !== 0,
      txPower: raw[base + 13],
      stepIdx: raw[base + 14],
      squelchOverride: raw[base + 15],
      name: readAscii(raw, base + 16, 12),
    });
  }

  // APRS Config (0x17A0..0x17DF)
  const a = APRS_OFFSET;
  const aprsCallsign = readAscii(raw, a, 7);
  const aprs: K5AprsConfig | undefined =
    aprsCallsign.length > 0 || (raw[a + 28] & 1) !== 0
      ? {
          enabled: (raw[a + 28] & 1) !== 0,
          freqGuard: (raw[a + 28] & 2) !== 0,
          callsign: aprsCallsign,
          ssid: raw[a + 7] & 0x0f,
          path: readAscii(raw, a + 8, 7) || "WIDE1",
          pathSsid: raw[a + 15] & 0x0f,
          latE4: dv.getInt32(a + 16, true),
          lonE4: dv.getInt32(a + 20, true),
          symTable: raw[a + 24] >= 0x20 ? String.fromCharCode(raw[a + 24]) : "/",
          symCode: raw[a + 25] >= 0x20 ? String.fromCharCode(raw[a + 25]) : ">",
          beaconSec: dv.getUint16(a + 26, true),
          comment: readAscii(raw, a + 29, 35),
        }
      : undefined;

  const aprsPresets: string[] = [];
  for (let i = 0; i < APRS_PRESET_COUNT; i++) {
    aprsPresets.push(readAscii(raw, APRS_PRESET_OFFSET + i * APRS_PRESET_SIZE, APRS_PRESET_SIZE));
  }

  const aprsAllowedFreqs: number[] = [];
  for (let i = 0; i < APRS_FREQ_COUNT; i++) {
    const f = dv.getUint32(APRS_FREQS_OFFSET + i * 4, true);
    if (f > 0) aprsAllowedFreqs.push(f);
  }

  const foxText = readAscii(raw, FOX_OFFSET + 4, 27);
  const foxRepeat = dv.getUint16(FOX_OFFSET, true);
  const fox: K5FoxConfig | undefined =
    foxText.length > 0 || foxRepeat > 0
      ? {
          repeatSec: foxRepeat || 30,
          enabled: (raw[FOX_OFFSET + 2] & 1) !== 0,
          wpm: raw[FOX_OFFSET + 3] || 15,
          text: foxText || "MOE",
        }
      : undefined;

  const w0 = readAscii(raw, WELCOME_OFFSET, WELCOME_SIZE);
  const w1 = readAscii(raw, WELCOME_OFFSET + WELCOME_SIZE, WELCOME_SIZE);
  const welcome: [string, string] | undefined = w0 || w1 ? [w0, w1] : undefined;

  return { version, settings, zones, scanLists, channels, aprs, aprsPresets, aprsAllowedFreqs, fox, welcome };
}
