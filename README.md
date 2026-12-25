# K5OS

**K5OS v1.3** is a custom firmware and browser-based Web Serial **Companion App** for the stock Quansheng **UV-K5 V1** (`DP32G030`, bootloader `2.00.06`), forked from **F4HWN Base** (`armel/uv-k5-firmware-custom`, Apache-2.0).

**Web Companion:** [https://fachinformatiker.github.io/K5OS/](https://fachinformatiker.github.io/K5OS/) (Chrome / Edge / Chromium)

Inspired by Ferrite, `fanlessfan/UV-K5-APRS`, and `moritxius-matsuda/mallu-firmware`, **K5OS** pairs a **crystal-locked Bell 202 APRS TX stack**, **BK4819 raw bit-pipe APRS RX + 8-slot inbox (`F + 4`)**, **POCSAG 1200 pager TX (`F + 7`)**, **Foxhunt (CW) beacon mode (`F + 0`)**, **CRC-32-protected custom Codeplug v1** (no legacy `< 0x1E00` EEPROM reads/writes when `CP:OK`), a **framed single-VFO (A/B) main screen with live APRS/Fox dashboard**, **Spectrum / band scope**, **boot-time calibration sanity check**, and **hard EEPROM write-protection** with a zero-install Web Serial **Companion App**.

## Screenshots
| Boot Splash | Main Screen (APRS) |
| :---: | :---: |
| ![K5OS Boot Screen](docs/screenshots/k5os-boot.png) | ![K5OS Main Screen APRS](docs/screenshots/k5os-main-aprs.png) |

| Main Screen (Fox Mode) | Menu (`SysInf`) |
| :---: | :---: |
| ![K5OS Main Screen Fox Mode](docs/screenshots/k5os-main-fox.png) | ![K5OS Menu SysInf](docs/screenshots/k5os-menu-sysinf.png) |

## What's New in v1.3
- **APRS RX modem & 8-slot inbox (`F + 4`)** — proven BK4819 raw bit-pipe setup (`REG_5A=0xFEFE`, `REG_5C=0xAA30`, stock `REG_0C`/`REG_02` IRQ sequence, inactivity tail drain) with software NRZI/HDLC/FCS decoder (`EXIT` or `*` to leave).
- **POCSAG 1200 pager TX (`F + 7`)** — BCH(31,21) + even parity encoder with crystal-locked 1200 bps preamble/sync/batch TX (sends test alphanumeric page `"K5OS TEST"`, RIC `123456`).
- **APRS channel auto-routing** — when beaconing from a non-APRS frequency, automatically tunes to any programmed channel containing `"APRS"` in its name, transmits, and restores your original frequency.
- **Modern framed UI** — crisp rounded border card around the active VFO and an inverted **`A`/`B`** pill badge on the APRS/Fox dashboard (flicker-free light theme).

## Docs
- [GLOSSARY.md](GLOSSARY.md) — shared project vocabulary
- [docs/codeplug-schema.md](docs/codeplug-schema.md) — **K5OS Codeplug v1** layout (`0x0000–0x1DFF`) & protected **Calibration Sectors** (`0x1E00–0x1FFF`)
- [docs/adr/](docs/adr/) — Architecture Decision Records (`0001`–`0005`)

## Key Shortcuts (when `CP:OK`)
| Key | Action |
| --- | --- |
| **F + 0** | Toggle **Foxhunt CW Beacon** ON/OFF |
| **F + 4** | Open **APRS RX Inbox** & listen (`EXIT` / `*` to leave) |
| **F + 5** | Open **Spectrum / Band Scope** |
| **F + 7** | Send **POCSAG 1200** test page (`"K5OS TEST"`, RIC `123456`) |
| **A/B** | Switch active VFO (**A** / **B**); stops Fox Mode if running |
| **Side Key 1 (short)** | Monitor |
| **Side Key 1 (long)** | Transmit **APRS** Bell 202 position beacon (auto-routes to `APRS` ch) |
| **Side Key 2 (short)** | Cycle **APRS** comment preset (`P1`..`P3`) |
| **Side Key 2 (long)** | Cycle active **Zone** (updates status bar & dashboard) |
| **Menu → AprsB** | Set auto-beacon interval (`OFF`, `30s`, `60s`, `120s`, `300s`, `600s`) |
| **Menu → FoxRep** | Set Fox CW repeat interval (`10s`, `15s`, `30s`, `60s`, `120s`, `300s`) |
| **Menu → FoxWpm** | Set Fox CW speed (`10`, `12`, `15`, `18`, `20`, `25` WPM) |
| **Menu → SysInf** | Compact 4-line view: `K5OS` / `v1.3` / `CP:OK P1` / `B:<N>s Z:<zone>` |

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
