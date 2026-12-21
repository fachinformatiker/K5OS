# K5OS

**K5OS v1.1** is a custom firmware and browser-based Web Serial **Companion App** for the stock Quansheng **UV-K5 V1** (`DP32G030`, bootloader `2.00.06`), forked from **F4HWN Base** (`armel/uv-k5-firmware-custom`, Apache-2.0).

**Web Companion:** [https://fachinformatiker.github.io/K5OS/](https://fachinformatiker.github.io/K5OS/) (Chrome / Edge / Chromium)

Inspired by Ferrite on the Radtel RT-950 Pro, **K5OS** pairs a **crystal-locked Bell 202 APRS TX stack**, **CRC-32-protected custom Codeplug v1** (with named **Zones**, **APRS presets**, and **Legacy Import**), a **single-VFO (A/B) main screen with live APRS dashboard**, **Spectrum / band scope**, **boot-time calibration sanity check**, and **hard EEPROM write-protection** with a zero-install Web Serial **Companion App**.

## What's New in v1.1
- **Main screen APRS dashboard** — displays the active VFO (**A** or **B**, switchable via `A/B`) on top and `APRS` status, active preset text, **Zone**, and live auto-beacon countdown (`NEXT:<N>s` / `AUTO:OFF`) below.
- **On-radio auto-beacon controls** — **`Menu → AprsB`** (`OFF`, `30s`, `60s`, `120s`, `300s`, `600s`) and assignable side-key action **`APRS AUTO`** (`ACTION_OPT_ALARM`).
- **APRS TX frequency safety guard** — prevents accidental beaconing on non-APRS TX frequencies; allowed list (`0x1840–0x185F`, max 8 freqs) is editable in the Web Companion.
- **Boot-time calibration sanity check** — warns `CAL ERASED!` on the welcome screen if `0x1E00–0x1E0F` looks erased (`0xFF`).
- **Companion App upgrades** — interactive OpenStreetMap coordinate & station map picker, GitHub Releases `.packed.bin` picker, drag-and-drop channel reorder / duplicate / bulk edit, JSON profile export/import, codeplug diff preview before write, and live diagnostics strip.
- **Fixes** — fixed `UI_PrintStringSmall()` unsigned underflow (prevents row 6 from corrupting `gEeprom`), bounded `gStatusLine` zone/APRS text (`P1Z0`), and switched `SysInf` to a crisp 4-line small font.

## Docs
- [GLOSSARY.md](GLOSSARY.md) — shared project vocabulary
- [docs/codeplug-schema.md](docs/codeplug-schema.md) — **K5OS Codeplug v1** layout (`0x0000–0x1DFF`) & protected **Calibration Sectors** (`0x1E00–0x1FFF`)
- [docs/adr/](docs/adr/) — Architecture Decision Records (`0001`–`0005`)

## Key Shortcuts (when `CP:OK`)
| Key | Action |
| --- | --- |
| **A/B** | Switch active VFO (**A** / **B**) shown above the APRS dashboard |
| **Side Key 1 (short)** | Monitor |
| **Side Key 1 (long)** | Transmit **APRS** Bell 202 position beacon |
| **Side Key 2 (short)** | Cycle **APRS** comment preset (`P1`..`P3`) |
| **Side Key 2 (long)** | Cycle active **Zone** (updates status bar & dashboard) |
| **Side/M (long)** | Flashlight (assign **`APRS AUTO`** to any side/M key in Menu) |
| **Menu → AprsB** | Set auto-beacon interval (`OFF`, `30s`, `60s`, `120s`, `300s`, `600s`) |
| **Menu → SysInf** | Compact 4-line view: `K5OS` / `v1.1` / `CP:OK P1` / `B:<N>s Z:<zone>` |

## Building Firmware
Requires `arm-none-eabi-gcc` (with newlib, e.g. `brew install --cask gcc-arm-embedded`), `make`, and `python3` (no `crcmod` needed — `fw-pack.py` uses stdlib CRC-16/XMODEM).

```bash
make -C firmware -j4
# Outputs firmware/k5os.bin and firmware/k5os.packed.bin
```

*(Note: `ENABLE_AM_FIX` and `ENABLE_FEAT_F4HWN_SLEEP` are disabled by default to fit comfortably on GCC 14.2.1 CI within the 60 KB `DP32G030` flash limit; standard AM RX and battery `SAVE` remain enabled.)*

## Companion App (Web Serial)
Live hosted version: **[https://fachinformatiker.github.io/K5OS/](https://fachinformatiker.github.io/K5OS/)**

```bash
npm --prefix companion install
npm --prefix companion run dev     # Chrome / Edge / Chromium
npm --prefix companion run build   # production bundle in companion/dist/
```

Includes:
- **DFU Firmware Flasher** (verified on UV-K5 V1 bootloader `2.00.06`) with auto-detected `.packed.bin` version header & **GitHub Releases** picker
- **Read-only Calibration Backup** (double-read + SHA-256)
- **Live Diagnostics Strip** (mode, codeplug, zone, APRS/guard, backup SHA-256)
- **Read from Radio** & **Legacy Import** (8 KB `.bin`/`.img` + CHIRP `.csv` + K5OS `.json`)
- **Channels table** (drag-and-drop reorder, duplicate, per-row & bulk Power/Mod/BW), **Zone checkboxes**, **Global Settings**, **APRS Beacon Config** (`0x17A0–0x185F`) with **Presets**, **TX Frequency Guard**, and **Interactive OpenStreetMap Picker**
- **Codeplug Diff Preview** & **Safe Codeplug Write** (hard-blocked from `>= 0x1E00`, byte-for-byte verified)
- **Live KISS Packet Monitor** (plots heard stations on the map) & full-size resizable log panel
