/**
 * Legacy Import: converts stock Quansheng, F4HWN, or CHIRP 8 KB EEPROM dumps
 * into a K5OS Codeplug v1. Matches firmware/radio.c and firmware/settings.c offsets.
 */

import {
  CHANNEL_COUNT,
  type Bandwidth,
  type K5Channel,
  type K5Codeplug,
  type K5ScanList,
  type K5Settings,
  type K5Zone,
  type Modulation,
  SCHEMA_VERSION,
} from "./codeplug.ts";

const LEGACY_CHANNELS = 200;
const LEGACY_ATTRS_OFFSET = 0x0d60;
const LEGACY_NAMES_OFFSET = 0x0f50;
const LEGACY_SETTINGS_0E70 = 0x0e70;
const LEGACY_SETTINGS_0E78 = 0x0e78;

export interface LegacyImportResult {
  codeplug: K5Codeplug;
  importedChannels: number;
  skippedChannels: number;
  droppedOverCapacity: number;
}

function readLegacyAscii(src: Uint8Array, offset: number, maxLen: number): string {
  let end = offset;
  while (end < offset + maxLen && src[end] >= 0x20 && src[end] <= 0x7e) {
    end++;
  }
  return new TextDecoder().decode(src.slice(offset, end)).trimEnd();
}

export function importLegacyDump(raw: Uint8Array): LegacyImportResult {
  if (raw.length < 0x1e00) {
    throw new Error(`Legacy dump too small (${raw.length} B; expected at least 7,680 B).`);
  }

  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);

  // Migrate core settings from 0x0E70..0x0E7F
  const settings: K5Settings = {
    squelchLevel: raw[LEGACY_SETTINGS_0E70 + 1] < 10 ? raw[LEGACY_SETTINGS_0E70 + 1] : 1,
    txTimeout:
      raw[LEGACY_SETTINGS_0E70 + 2] > 4 && raw[LEGACY_SETTINGS_0E70 + 2] < 180
        ? raw[LEGACY_SETTINGS_0E70 + 2]
        : 11,
    micSensitivity: raw[LEGACY_SETTINGS_0E70 + 7] < 5 ? raw[LEGACY_SETTINGS_0E70 + 7] : 4,
    backlightMax: (raw[LEGACY_SETTINGS_0E78] & 0x0f) <= 10 ? raw[LEGACY_SETTINGS_0E78] & 0x0f : 10,
    backlightMin: (raw[LEGACY_SETTINGS_0E78] >> 4) <= 10 ? raw[LEGACY_SETTINGS_0E78] >> 4 : 0,
    channelDisplayMode: raw[LEGACY_SETTINGS_0E78 + 1] < 4 ? raw[LEGACY_SETTINGS_0E78 + 1] : 0,
    batterySave: raw[LEGACY_SETTINGS_0E78 + 3] < 6 ? raw[LEGACY_SETTINGS_0E78 + 3] : 4,
    dualWatch: raw[LEGACY_SETTINGS_0E78 + 4] < 3 ? raw[LEGACY_SETTINGS_0E78 + 4] : 1,
    backlightTime: raw[LEGACY_SETTINGS_0E78 + 5] < 62 ? raw[LEGACY_SETTINGS_0E78 + 5] : 12,
    tailToneElim: (raw[LEGACY_SETTINGS_0E78 + 6] & 0x01) !== 0,
    activeZone: 0,
  };

  const channels: K5Channel[] = [];
  const allImportedIndices: number[] = [];
  const scanListMembers: [number[], number[], number[]] = [[], [], []];
  let skippedChannels = 0;
  let droppedOverCapacity = 0;

  for (let i = 0; i < LEGACY_CHANNELS; i++) {
    const base = i * 16;
    const freq = dv.getUint32(base, true);
    if (freq === 0 || freq === 0xffffffff) {
      skippedChannels++;
      continue;
    }

    if (channels.length >= CHANNEL_COUNT) {
      droppedOverCapacity++;
      continue;
    }

    const newIndex = channels.length;
    const rawOffset = dv.getUint32(base + 4, true);
    const rxCode = raw[base + 8];
    const txCode = raw[base + 9];
    const rxCodeType = raw[base + 10] & 0x0f;
    const txCodeType = (raw[base + 10] >> 4) & 0x0f;
    const offsetDir = raw[base + 11] & 0x0f;
    const modBits = raw[base + 11] >> 4;
    const d4 = raw[base + 12];
    const stepIdx = raw[base + 14];

    const signedOffset =
      offsetDir === 1 ? rawOffset : offsetDir === 2 ? -rawOffset : 0;

    const modulation: Modulation =
      modBits === 1 ? "AM" : modBits === 2 ? "USB" : "FM";
    const bandwidth: Bandwidth =
      d4 !== 0xff && ((d4 >> 1) & 1) !== 0 ? "N" : "W";

    const reverse = d4 !== 0xff && (d4 & 1) !== 0;
    const txPower = d4 !== 0xff ? (d4 >> 2) & 0x07 : 1;
    const busyLock = d4 !== 0xff && ((d4 >> 5) & 1) !== 0;

    const name = readLegacyAscii(raw, LEGACY_NAMES_OFFSET + i * 16, 10);

    // Map F4HWN/stock scanlist bits from 0x0D60
    const attr = raw[LEGACY_ATTRS_OFFSET + i];
    if (attr !== 0xff) {
      if (attr & 0x80) scanListMembers[0].push(newIndex);
      if (attr & 0x40) scanListMembers[1].push(newIndex);
      if (attr & 0x20) scanListMembers[2].push(newIndex);
    }

    channels.push({
      index: newIndex,
      valid: true,
      rxFreq10Hz: freq,
      txOffset10Hz: signedOffset,
      rxTone: ((rxCodeType & 0x0f) << 12) | rxCode,
      txTone: ((txCodeType & 0x0f) << 12) | txCode,
      modulation,
      bandwidth,
      busyLock,
      reverse,
      txPower,
      stepIdx: stepIdx < 20 ? stepIdx : 1,
      squelchOverride: 0,
      name,
    });
    allImportedIndices.push(newIndex);
  }

  const zones: K5Zone[] = [
    {
      index: 0,
      enabled: true,
      name: "Imported",
      members: allImportedIndices,
    },
  ];

  const scanLists: K5ScanList[] = scanListMembers
    .map((members, idx) => ({
      index: idx,
      flags: 0,
      priorityCh: 0xff,
      name: `Scan ${idx + 1}`,
      members,
    }))
    .filter((sl) => sl.members.length > 0);

  return {
    codeplug: {
      version: SCHEMA_VERSION,
      settings,
      zones,
      scanLists,
      channels,
    },
    importedChannels: channels.length,
    skippedChannels,
    droppedOverCapacity,
  };
}
