# K5OS

**K5OS v2.0** is a custom firmware and browser-based Web Serial **Companion App** for the stock Quansheng **UV-K5 V1** (`DP32G030`, bootloader `2.00.06`), built on **`mallu-firmware`** (`moritxius-matsuda/mallu-firmware`, **CC BY-NC 4.0** by **DF5LC & OK8LC**) with all internet/gateway features removed and K5OS's APRS TX/RX + Foxhunt CW mode integrated natively.

**Web Companion:** [https://fachinformatiker.github.io/K5OS/](https://fachinformatiker.github.io/K5OS/) (Chrome / Edge / Chromium)

## License & Attribution
- Firmware base: **`mallu-firmware`** by **DF5LC & OK8LC** — licensed under **CC BY-NC 4.0** (non-commercial, attribution required; see [firmware/LICENSE](firmware/LICENSE) and [firmware/NOTICE.md](firmware/NOTICE.md)).
- APRS RX BK4819 raw bit-pipe reference: **`fanlessfan/UV-K5-APRS`**.
- Companion App (`companion/`): Web Serial flasher, calibration backup, and tools.

## What's New in v2.0
- **New `mallu-firmware` UI & radio core** — 4 VFOs (`A`–`D`) with quad scan, 200 CHIRP-compatible channels, SMS over DTMF, POCSAG RX/TX, FM broadcast radio, frequency counter, VOX, AX.25 / KISS TNC, and built-in hardware diagnostics (`diag.c`).
- **Internet features stripped** — `netui.c` stubbed and the `INTERNET` launcher/menu entries removed, freeing over **7 KB** of flash for K5OS features.
- **Native K5OS `APRS/FOX` app (`MENU` → `APRS/FOX` or `F + 5`)**:
  - Crystal-locked **Bell 202 APRS TX** (auto-routes to any channel containing `"APRS"` in its name).
  - Proven **BK4819 raw bit-pipe APRS RX** with software NRZI/HDLC/FCS decoder and an **8-slot inbox**.
  - **Foxhunt CW Mode** (`0` toggles ON/OFF, 800 Hz FM CW, 15 WPM, 30 s repeat, callsign or `"MOE"`, auto-stops on `EXIT`).
- **Headroom** — `57,184 / 61,440 B` (**`+4.2 KB` free flash**).

## Key Shortcuts
| Key | Action |
| --- | --- |
| **MENU** | Launcher: `SMS`, `SETTINGS`, `APRS/FOX` |
| **F + 5** | Open **K5OS APRS/FOX** (inside: `MENU` = TX beacon, `0` = toggle Fox CW, `UP`/`DOWN` = scroll inbox, `EXIT` = leave & stop Fox) |
| **F + 0** | FM broadcast radio |
| **F + 1** | Next band |
| **F + 2** | Cycle VFO (`A` → `B` → `C` → `D`) |
| **F + 3** | Switch VFO ↔ Memory channel |
| **F + 4** | Frequency counter / catch |
| **F + 6** | Cycle TX power (`H` / `M` / `L`) |
| **F + 7** | Toggle VOX |
| **F + 8** | Reverse (`hold 8`: repeater shift) |
| **F + 9** | Quick SMS |
| **\* / hold \*** | Scan / **Quad scan (`A B C D`)** |
| **hold #** | Lock / unlock keys |
| **Side 1** | 1750 Hz tone burst |
| **Side 2** | Short: save VFO to channel · Hold: flashlight |

## Building Firmware
Requires `arm-none-eabi-gcc` (with newlib, e.g. `brew install --cask gcc-arm-embedded`), `make`, and `python3` (no `crcmod` needed — `fw-pack.py` uses stdlib CRC-16/XMODEM).

```bash
make -C firmware -j4
# Outputs firmware/k5os.bin and firmware/k5os.packed.bin
```

## Companion App (Web Serial)
Live hosted version: **[https://fachinformatiker.github.io/K5OS/](https://fachinformatiker.github.io/K5OS/)**

```bash
npm --prefix companion install
npm --prefix companion run dev     # Chrome / Edge / Chromium
npm --prefix companion run build   # production bundle in companion/dist/
```

> **Note:** `K5OS v2.0` uses **`mallu-firmware`'s CHIRP-compatible EEPROM layout** instead of the legacy `K5OS Codeplug v1` format from `v1.x`. Use the Web Companion for **DFU firmware flashing** (same-origin latest build or GitHub Releases picker), **verified 512 B calibration backups**, and **KISS monitoring**.

## Legacy v1.x Docs
Documentation for the earlier F4HWN-based `v1.0`–`v1.3` architecture is kept for reference in [GLOSSARY.md](GLOSSARY.md), [docs/codeplug-schema.md](docs/codeplug-schema.md), and [docs/adr/](docs/adr/).
