/**
 * Computes a concise human-readable diff between two K5OS codeplugs
 * so the user can review changes before writing to EEPROM.
 */

import type { K5Channel, K5Codeplug } from "./codeplug.ts";

export interface CodeplugDiff {
  hasChanges: boolean;
  channelsAdded: number;
  channelsRemoved: number;
  channelsModified: number;
  settingsChanged: boolean;
  aprsChanged: boolean;
  presetsChanged: boolean;
  zonesChanged: boolean;
  summary: string;
}

function channelKey(ch: K5Channel): string {
  return JSON.stringify([
    ch.rxFreq10Hz,
    ch.txOffset10Hz,
    ch.rxTone,
    ch.txTone,
    ch.modulation,
    ch.bandwidth,
    ch.busyLock,
    ch.reverse,
    ch.txPower,
    ch.name,
  ]);
}

export function diffCodeplugs(before: K5Codeplug | null, after: K5Codeplug): CodeplugDiff {
  if (!before) {
    return {
      hasChanges: true,
      channelsAdded: after.channels.length,
      channelsRemoved: 0,
      channelsModified: 0,
      settingsChanged: true,
      aprsChanged: Boolean(after.aprs),
      presetsChanged: Boolean(after.aprsPresets?.some((p) => p.length > 0)),
      zonesChanged: after.zones.length > 0,
      summary: `Full write (no baseline read): ${after.channels.length} ch · ${after.zones.length} zone(s).`,
    };
  }

  let channelsAdded = 0;
  let channelsRemoved = 0;
  let channelsModified = 0;

  const beforeMap = new Map<number, K5Channel>(before.channels.map((c) => [c.index, c]));
  const afterMap = new Map<number, K5Channel>(after.channels.map((c) => [c.index, c]));

  for (const [idx, ch] of afterMap) {
    const prev = beforeMap.get(idx);
    if (!prev) {
      channelsAdded++;
    } else if (channelKey(prev) !== channelKey(ch)) {
      channelsModified++;
    }
  }
  for (const idx of beforeMap.keys()) {
    if (!afterMap.has(idx)) {
      channelsRemoved++;
    }
  }

  const settingsChanged = JSON.stringify(before.settings) !== JSON.stringify(after.settings);
  const aprsChanged = JSON.stringify(before.aprs ?? null) !== JSON.stringify(after.aprs ?? null);
  const presetsChanged =
    JSON.stringify(before.aprsPresets ?? []) !== JSON.stringify(after.aprsPresets ?? []);
  const zonesChanged = JSON.stringify(before.zones) !== JSON.stringify(after.zones);

  const parts: string[] = [];
  if (channelsAdded || channelsRemoved || channelsModified) {
    parts.push(`Channels: +${channelsAdded} / -${channelsRemoved} / ~${channelsModified}`);
  }
  if (settingsChanged) parts.push("Global settings changed");
  if (aprsChanged) parts.push("APRS config changed");
  if (presetsChanged) parts.push("APRS presets changed");
  if (zonesChanged) parts.push("Zones changed");

  const hasChanges = parts.length > 0;
  return {
    hasChanges,
    channelsAdded,
    channelsRemoved,
    channelsModified,
    settingsChanged,
    aprsChanged,
    presetsChanged,
    zonesChanged,
    summary: hasChanges ? parts.join("\n") : "No differences from radio baseline.",
  };
}
