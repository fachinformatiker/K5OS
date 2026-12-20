/**
 * Lightweight AX.25 UI + APRS uncompressed position decoder for the
 * Companion App's live KISS Packet Monitor.
 */

export interface DecodedAprsPacket {
  src: string;
  dest: string;
  info: string;
  lat?: number;
  lon?: number;
  mapUrl?: string;
}

function decodeCall(bytes: Uint8Array, offset: number): string {
  let call = "";
  for (let i = 0; i < 6; i++) {
    const ch = bytes[offset + i] >> 1;
    if (ch > 0x20 && ch < 0x7f) call += String.fromCharCode(ch);
  }
  const ssid = (bytes[offset + 6] >> 1) & 0x0f;
  return ssid > 0 ? `${call}-${ssid}` : call;
}

function parsePosCoord(raw: string, isLon: boolean): number | undefined {
  const degLen = isLon ? 3 : 2;
  const deg = Number(raw.slice(0, degLen));
  const min = Number(raw.slice(degLen, raw.length - 1));
  const hemi = raw[raw.length - 1];
  if (!Number.isFinite(deg) || !Number.isFinite(min)) return undefined;
  let val = deg + min / 60;
  if (hemi === "S" || hemi === "W") val = -val;
  return Number(val.toFixed(5));
}

export function decodeAprsAx25(ax25: Uint8Array): DecodedAprsPacket | null {
  if (ax25.length < 16) return null;
  const dest = decodeCall(ax25, 0);
  const src = decodeCall(ax25, 7);

  let pos = 0;
  while (pos + 7 <= ax25.length - 2) {
    const isLast = (ax25[pos + 6] & 0x01) !== 0;
    pos += 7;
    if (isLast) break;
  }
  if (pos + 2 > ax25.length) return null;
  if (ax25[pos] !== 0x03 || ax25[pos + 1] !== 0xf0) return null;

  const info = new TextDecoder().decode(ax25.subarray(pos + 2));
  const m = info.match(/^[!=@](\d{4}\.\d{2}[NS])[\/\\](\d{5}\.\d{2}[EW])/);
  let lat: number | undefined;
  let lon: number | undefined;
  let mapUrl: string | undefined;
  if (m) {
    lat = parsePosCoord(m[1], false);
    lon = parsePosCoord(m[2], true);
    if (lat !== undefined && lon !== undefined) {
      mapUrl = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=14/${lat}/${lon}`;
    }
  }
  return { src, dest, info, lat, lon, mapUrl };
}
