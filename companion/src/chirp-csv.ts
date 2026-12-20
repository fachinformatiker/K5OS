/**
 * CHIRP CSV Import & Export for K5OS Codeplug v1.
 */

import {
  CHANNEL_COUNT,
  type Bandwidth,
  type K5Channel,
  type K5Codeplug,
  type Modulation,
  SCHEMA_VERSION,
} from "./codeplug.ts";

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function importChirpCsv(csvText: string): K5Codeplug {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    throw new Error("CSV file has no channel rows.");
  }

  const header = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const idxName = col("name");
  const idxFreq = col("frequency");
  const idxDuplex = col("duplex");
  const idxOffset = col("offset");
  const idxMode = col("mode");

  if (idxFreq < 0) {
    throw new Error("CSV is missing required 'Frequency' column.");
  }

  const channels: K5Channel[] = [];
  const members: number[] = [];

  for (let i = 1; i < lines.length && channels.length < CHANNEL_COUNT; i++) {
    const cols = parseCsvLine(lines[i]);
    const freqMHz = Number(cols[idxFreq]);
    if (!Number.isFinite(freqMHz) || freqMHz <= 0) continue;

    const duplex = idxDuplex >= 0 ? (cols[idxDuplex] || "").trim() : "";
    const offsetMHz = idxOffset >= 0 ? Number(cols[idxOffset]) || 0 : 0;
    const signedOffset10Hz =
      duplex === "+"
        ? Math.round(offsetMHz * 100000)
        : duplex === "-"
          ? -Math.round(offsetMHz * 100000)
          : 0;

    const modeRaw = idxMode >= 0 ? (cols[idxMode] || "FM").trim().toUpperCase() : "FM";
    const modulation: Modulation =
      modeRaw === "AM" ? "AM" : modeRaw === "USB" ? "USB" : "FM";
    const bandwidth: Bandwidth = modeRaw === "NFM" ? "N" : "W";

    const index = channels.length;
    channels.push({
      index,
      valid: true,
      rxFreq10Hz: Math.round(freqMHz * 100000),
      txOffset10Hz: signedOffset10Hz,
      rxTone: 0,
      txTone: 0,
      modulation,
      bandwidth,
      busyLock: false,
      reverse: false,
      txPower: 2,
      stepIdx: 1,
      squelchOverride: 0,
      name: (idxName >= 0 ? cols[idxName] : `CH ${index}`).trim().slice(0, 12),
    });
    members.push(index);
  }

  return {
    version: SCHEMA_VERSION,
    settings: {
      squelchLevel: 2,
      txTimeout: 60,
      micSensitivity: 3,
      backlightMin: 0,
      backlightMax: 8,
      backlightTime: 10,
      batterySave: 4,
      dualWatch: 1,
      channelDisplayMode: 0,
      tailToneElim: true,
      activeZone: 0,
    },
    zones: [{ index: 0, enabled: true, name: "CSV Import", members }],
    scanLists: [],
    channels,
  };
}

export function exportChirpCsv(cp: K5Codeplug): string {
  const rows = [
    "Location,Name,Frequency,Duplex,Offset,Tone,rToneFreq,cToneFreq,DtcsCode,DtcsPolarity,Mode,TStep",
  ];
  for (const ch of cp.channels) {
    const duplex = ch.txOffset10Hz > 0 ? "+" : ch.txOffset10Hz < 0 ? "-" : "";
    const offset = (Math.abs(ch.txOffset10Hz) / 100000).toFixed(6);
    const mode = ch.modulation === "FM" && ch.bandwidth === "N" ? "NFM" : ch.modulation;
    const safeName = ch.name.includes(",") ? `"${ch.name.replace(/"/g, '""')}"` : ch.name;
    rows.push(
      [
        ch.index + 1,
        safeName,
        (ch.rxFreq10Hz / 100000).toFixed(6),
        duplex,
        offset,
        "",
        "88.5",
        "88.5",
        "023",
        "NN",
        mode,
        "12.50",
      ].join(","),
    );
  }
  return rows.join("\n") + "\n";
}
