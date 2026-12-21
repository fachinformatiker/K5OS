# K5OS

**K5OS v1.2** is a custom firmware and browser-based Web Serial **Companion App** for the stock Quansheng **UV-K5 V1** (`DP32G030`, bootloader `2.00.06`), forked from **F4HWN Base** (`armel/uv-k5-firmware-custom`, Apache-2.0).

**Web Companion:** [https://fachinformatiker.github.io/K5OS/](https://fachinformatiker.github.io/K5OS/) (Chrome / Edge / Chromium)

Inspired by Ferrite on the Radtel RT-950 Pro, **K5OS** pairs a **crystal-locked Bell 202 APRS TX stack**, **Foxhunt (CW) beacon mode (`F + 0`)**, **CRC-32-protected custom Codeplug v1** (no legacy `< 0x1E00` EEPROM reads/writes when `CP:OK`), a **single-VFO (A/B) main screen with live APRS/Fox dashboard**, **Spectrum / band scope**, **boot-time calibration sanity check**, and **hard EEPROM write-protection** with a zero-install Web Serial **Companion App**.

## Screenshots
| Boot Splash | Main Screen (APRS) |
| :---: | :---: |
| ![K5OS Boot Screen](docs/screenshots/k5os-boot.png) | ![K5OS Main Screen APRS](docs/screenshots/k5os-main-aprs.png) |

| Main Screen (Fox Mode) | Menu (`SysInf`) |
| :---: | :---: |
| ![K5OS Main Screen Fox Mode](docs/screenshots/k5os-main-fox.png) | ![K5OS Menu SysInf](docs/screenshots/k5os-menu-sysinf.png) |

## What's New in v1.2
- **Foxhunt CW Beacon Mode (`F + 0`)** — transmits 800 Hz FM CW (`A–Z`, `0–9`, `/`, `-`, space) with configurable **CW text**, **repeat interval**, and **WPM** in the Web Companion (`0x1860–0x187F`, default `"MOE"`, `30s`, `15 WPM`). Live **`FOX:<N>s`** countdown appears on row 6 when armed.
- **On-radio Fox controls & safety** — **`Menu → FoxRep`** (`10s–300s`) and **`Menu → FoxWpm`** (`10–25 WPM`) persist to EEPROM; Fox Mode auto-stops when switching **MR ↔ VFO**, **A ↔ B**, changing **bands**, or typing a new VFO frequency.
- **Full K5OS EEPROM migration** — skips legacy `0x0E40–0x0F5F` reads when `CP:OK`, keeps VFO fast in RAM (no I²C lag), forces compact single-VFO layout above the APRS/Fox dashboard, and adds **custom Welcome Banner** (`0x18C0–0x18DF`) editing in the Web Companion.
- **4+ KB flash reclaimed** — stripped legacy freq/tone copy scanner (`F+4`), unused KISS-over-UART TX, 24 dead menu entries, and optional flags (`ENABLE_FLASHLIGHT=0`, `ENABLE_WIDE_RX=0`, `ENABLE_RSSI_BAR=0`, `ENABLE_AM_FIX=0`, `ENABLE_FEAT_F4HWN_SLEEP=0`). **Spectrum, APRS TX, Fox Mode, Zones, AM/FM/USB RX, and core Menu remain intact.**

## Docs
- [GLOSSARY.md](GLOSSARY.md) — shared project vocabulary
- [docs/codeplug-schema.md](docs/codeplug-schema.md) — **K5OS Codeplug v1** layout (`0x0000–0x1DFF`) & protected **Calibration Sectors** (`0x1E00–0x1FFF`)
- [docs/adr/](docs/adr/) — Architecture Decision Records (`0001`–`0005`)

## Key Shortcuts (when `CP:OK`)
| Key | Action |
| --- | --- |
| **F + 0** | Toggle **Foxhunt CW Beacon** ON/OFF |
| **A/B** | Switch active VFO (**A** / **B**); stops Fox Mode if running |
| **Side Key 1 (short)** | Monitor |
| **Side Key 1 (long)** | Transmit **APRS** Bell 202 position beacon |
| **Side Key 2 (short)** | Cycle **APRS** comment preset (`P1`..`P3`) |
| **Side Key 2 (long)** | Cycle active **Zone** (updates status bar & dashboard) |
| **Menu → AprsB** | Set auto-beacon interval (`OFF`, `30s`, `60s`, `120s`, `300s`, `600s`) |
| **Menu → FoxRep** | Set Fox CW repeat interval (`10s`, `15s`, `30s`, `60s`, `120s`, `300s`) |
| **Menu → FoxWpm** | Set Fox CW speed (`10`, `12`, `15`, `18`, `20`, `25` WPM) |
| **Menu → SysInf** | Compact 4-line view: `K5OS` / `v1.2` / `CP:OK P1` / `B:<N>s Z:<zone>` |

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
