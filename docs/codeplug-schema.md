# K5OS Codeplug Binary Schema (v1)

This document defines the custom EEPROM layout for **K5OS** on stock **UV-K5 V1** hardware (8 KB I²C EEPROM: `0x0000`–`0x1FFF`). Per [ADR 0004](adr/0004-custom-eeprom-layout-breaking-chirp.md), this intentionally breaks CHIRP compatibility so the firmware and **Companion App** share a clean, versioned, CRC-protected format.

All multi-byte integers are **little-endian**.

## EEPROM Map

| Region | Start | End | Size | Notes |
| --- | --- | --- | --- | --- |
| **Header** | `0x0000` | `0x001F` | 32 B | Magic, version, counts, CRC-32 |
| **Radio Settings** | `0x0020` | `0x009F` | 128 B | Global UI, RF, audio, power settings |
| **Zones** | `0x00A0` | `0x029F` | 512 B | 16 × 32 B named **Zone** records |
| **Scan Lists** | `0x02A0` | `0x039F` | 256 B | 8 × 32 B named scan lists |
| **Memory Channels** | `0x03A0` | `0x179F` | 5,120 B | 160 × 32 B channel records |
| **APRS Config** | `0x17A0` | `0x17DF` | 64 B | Callsign, SSID, path, beacon coords, comment |
| **APRS Presets** | `0x17E0` | `0x183F` | 96 B | 3 × 32 B short comment/status presets |
| **Allowed APRS Freqs** | `0x1840` | `0x185F` | 32 B | 8 × `u32` LE TX frequencies in 10 Hz units (`0` = unused) |
| **Foxhunt CW Config** | `0x1860` | `0x187F` | 32 B | `repeat_sec` (`u16`), `flags` (`u8`), `wpm` (`u8`), `text[28]` |
| **VFO State (A & B)** | `0x1880` | `0x189F` | 32 B | 2 × 16 B saved VFO A/B freq, band, mod, BW, power, MR/VFO |
| **Welcome Banner** | `0x18C0` | `0x18DF` | 32 B | 2 × 16 B custom boot message lines |
| **Reserved** | `0x18E0` | `0x1DFF` | 1,312 B | Future expansion |
| **Calibration Sectors** | `0x1E00` | `0x1FFF` | 512 B | **Factory read-only** — never overwritten by K5OS |

## Struct Layouts

### Header (`0x0000`, 32 B)
| Offset | Size | Type | Field | Description |
| --- | --- | --- | --- | --- |
| `0x00` | 4 | `char[4]` | `magic` | ASCII `"K5OS"` |
| `0x04` | 2 | `u16` | `schema_version` | `1` |
| `0x06` | 2 | `u16` | `flags` | Reserved bitfield (`0`) |
| `0x08` | 2 | `u16` | `channel_capacity` | `160` |
| `0x0A` | 1 | `u8` | `zone_capacity` | `16` |
| `0x0B` | 1 | `u8` | `scan_list_capacity` | `8` |
| `0x0C` | 16 | `u8[16]` | `reserved` | Zero-filled |
| `0x1C` | 4 | `u32` | `crc32` | IEEE CRC-32 over `0x0020`–`0x1DFF` |

### Zone (`32 B` each, 16 entries)
| Offset | Size | Type | Field | Description |
| --- | --- | --- | --- | --- |
| `0x00` | 10 | `char[10]` | `name` | ASCII label, zero-padded |
| `0x0A` | 1 | `u8` | `flags` | Bit 0: valid/enabled |
| `0x0B` | 1 | `u8` | `reserved` | Zero |
| `0x0C` | 20 | `u8[20]` | `member_bitmap` | 160-bit mask (`1 << (ch % 8)` at `ch / 8`) |

### Scan List (`32 B` each, 8 entries)
| Offset | Size | Type | Field | Description |
| --- | --- | --- | --- | --- |
| `0x00` | 10 | `char[10]` | `name` | ASCII label, zero-padded |
| `0x0A` | 1 | `u8` | `flags` | Resume mode & priority flags |
| `0x0B` | 1 | `u8` | `priority_ch` | Channel index `0`–`159`, or `0xFF` for none |
| `0x0C` | 20 | `u8[20]` | `member_bitmap` | 160-bit mask |

### Memory Channel (`32 B` each, 160 entries)
| Offset | Size | Type | Field | Description |
| --- | --- | --- | --- | --- |
| `0x00` | 4 | `u32` | `rx_freq` | Receive frequency in 10 Hz units |
| `0x04` | 4 | `i32` | `tx_offset` | Signed TX offset in 10 Hz units |
| `0x08` | 2 | `u16` | `rx_tone` | Encoded CTCSS/DCS (`0` = none) |
| `0x0A` | 2 | `u16` | `tx_tone` | Encoded CTCSS/DCS (`0` = none) |
| `0x0C` | 1 | `u8` | `flags` | Bit 0: valid; bits 1–2: mod (FM/AM/USB); bits 3–4: BW (W/N/N+); bit 5: busy-lock; bit 6: reverse |
| `0x0D` | 1 | `u8` | `tx_power` | TX power level enum |
| `0x0E` | 1 | `u8` | `step_idx` | Frequency step enum |
| `0x0F` | 1 | `u8` | `squelch_override` | `0` = global squelch, `1`–`9` = override |
| `0x10` | 12 | `char[12]` | `name` | ASCII channel name, zero-padded |
| `0x1C` | 4 | `u8[4]` | `reserved` | Zero-filled |

### APRS Config (`0x17A0`, 64 B)
| Offset | Size | Type | Field | Description |
| --- | --- | --- | --- | --- |
| `0x00` | 7 | `char[7]` | `callsign` | Source callsign, NUL-terminated uppercase ASCII |
| `0x07` | 1 | `u8` | `ssid` | Source SSID (`0`–`15`) |
| `0x08` | 7 | `char[7]` | `path` | Digipeater call (e.g., `"WIDE1"`), NUL-terminated |
| `0x0F` | 1 | `u8` | `path_ssid` | Digipeater SSID (`0`–`15`) |
| `0x10` | 4 | `i32` | `lat_e4` | Latitude in degrees × 10,000 |
| `0x14` | 4 | `i32` | `lon_e4` | Longitude in degrees × 10,000 |
| `0x18` | 1 | `char` | `sym_table` | APRS symbol table (`'/'` or `'\\'`) |
| `0x19` | 1 | `char` | `sym_code` | APRS symbol code (e.g., `'>'`, `'['`) |
| `0x1A` | 2 | `u16` | `beacon_sec` | Auto-beacon interval in seconds (`0` = manual) |
| `0x1C` | 1 | `u8` | `flags` | Bit 0: enabled; bit 1: TX frequency guard |
| `0x1D` | 35 | `char[35]` | `comment` | Beacon comment, NUL-terminated |

### Allowed APRS Frequencies (`0x1840`, 32 B)
Up to 8 little-endian `u32` frequencies in 10 Hz units (e.g., `14480000` = `144.800 MHz`). When all entries are `0`, the firmware falls back to the built-in defaults (`144.800`, `144.390`, `145.175`, `144.660`, `432.500`, `433.800 MHz`).

## Protected Calibration Sectors (`0x1E00`–`0x1FFF`)
- `0x1EC0`–`0x1ECF`: RSSI calibration tables
- `0x1F40`–`0x1F4B`: Battery voltage calibration
- `0x1F50`–`0x1F7F`: VOX thresholds
- `0x1F88`–`0x1F8F`: XTAL frequency trim, volume/DAC gain

The **Companion App** requires a verified **Calibration Backup** before DFU firmware flashes or writing to non-K5OS firmware; when connected to **K5OS**, codeplug writes are allowed immediately since `0x1E00–0x1FFF` is always hard-protected.
