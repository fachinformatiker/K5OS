# K5OS

**K5OS v1.0** is a custom firmware and browser-based Web Serial **Companion App** for the stock Quansheng **UV-K5 V1** (`DP32G030`, bootloader `2.00.06`), forked from **F4HWN Base** (`armel/uv-k5-firmware-custom`, Apache-2.0).

**Web Companion:** [https://fachinformatiker.github.io/K5OS/](https://fachinformatiker.github.io/K5OS/) (Chrome / Edge / Chromium)

Inspired by Ferrite on the Radtel RT-950 Pro, **K5OS** pairs a **crystal-locked Bell 202 APRS TX stack**, **CRC-32-protected custom Codeplug v1** (with named **Zones** and **Legacy Import**), **Spectrum / band scope**, and **hard EEPROM write-protection** with a zero-install Web Serial **Companion App**.

## Docs
- [GLOSSARY.md](GLOSSARY.md) — shared project vocabulary
- [docs/codeplug-schema.md](docs/codeplug-schema.md) — **K5OS Codeplug v1** layout (`0x0000–0x1DFF`) & protected **Calibration Sectors** (`0x1E00–0x1FFF`)
- [docs/adr/](docs/adr/) — Architecture Decision Records (`0001`–`0005`)

## Key Shortcuts (when `CP:OK`)
| Key | Action |
| --- | --- |
| **Side Key 1 (short)** | Monitor |
| **Side Key 1 (long)** | Transmit **APRS** Bell 202 position beacon |
| **Side Key 2 (short)** | Flashlight |
| **Side Key 2 (long)** | Cycle active **Zone** (updates status bar `Z0`..`Z9`) |
| **Side/M (long)** | Switch demodulation (FM / AM) |
| **Menu → SysInf** | Shows `K5OS v1.0`, `CP:OK/NO`, `AP:1/0`, and active **Zone** |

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

Includes:
- **DFU Firmware Flasher** (verified on UV-K5 V1 bootloader `2.00.06`)
- **Read-only Calibration Backup** (double-read + SHA-256)
- **Read from Radio** & **Legacy Import** (8 KB `.bin`/`.img` + CHIRP `.csv`)
- **Channels table**, **Zone checkboxes**, **Global Settings**, **APRS Beacon Config** (`0x17A0–0x17DF`)
- **Safe Codeplug Write** (hard-blocked from `>= 0x1E00`, byte-for-byte verified)
- **Live KISS Packet Monitor** & full-size resizable log panel
