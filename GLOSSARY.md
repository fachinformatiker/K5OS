# K5OS

**K5OS** is a custom firmware and browser-based **Companion App** for the stock **UV-K5 V1**, forked from **F4HWN Base** with a focus on daily-driver polish, scanning, band scope, and power optimization.

## Language

**UV-K5 V1**:
The original Quansheng UV-K5 hardware revision built around the DP32G030 ARM Cortex-M0+ microcontroller, BK4819 transceiver, and 8 KB I²C EEPROM.
_Avoid_: UV-K5 (ambiguous across V1/V2/V3), classic K5

**Stock Hardware**:
An unmodified **UV-K5 V1** with its factory 8 KB EEPROM and no add-on receiver boards (such as SI4732).
_Avoid_: Unmodded radio, base unit

**F4HWN Base**:
The Apache-2.0 licensed `armel/uv-k5-firmware-custom` firmware codebase (DP32G030 lineage) used as the starting fork for this project.
_Avoid_: Upstream (when ambiguous between DualTachyon, egzumer, and F4HWN)

**Calibration Backup**:
A full snapshot of the radio's factory EEPROM **Calibration Sectors** (squelch, battery voltage, RSSI, and frequency reference) saved before flashing custom firmware.
_Avoid_: Config dump, radio backup

**Calibration Sectors**:
The factory-programmed region of the **UV-K5 V1** EEPROM holding hardware alignment data that firmware treats as read-only.
_Avoid_: Cal area, factory block

**Codeplug**:
The user-editable configuration stored in non-calibration EEPROM — channels, **Zones**, scan lists, and radio settings — owned jointly by the firmware and **Companion App**.
_Avoid_: CHIRP image, EEPROM dump (when referring to user config only)

**Legacy Import**:
One-way conversion in the **Companion App** that adapts an existing stock, **F4HWN Base**, or CHIRP 8 KB dump into a **K5OS** **Codeplug**.
_Avoid_: CHIRP sync, bidirectional migration

**Zone**:
A named group of channels used to organize daily-driver operation and scope scanning.
_Avoid_: Bank, group

**Companion App**:
The browser-based Web Serial application used to take a **Calibration Backup**, flash firmware images, and manage **Codeplugs**.
_Avoid_: CPS, desktop tool, web flasher (when referring to the full tool)

**Firmware Variant**:
A compile-time configuration of the firmware tuned to fit inside the **UV-K5 V1** usable flash ceiling (~60 KB) by enabling or omitting optional feature modules.
_Avoid_: Flavor, edition, build type
