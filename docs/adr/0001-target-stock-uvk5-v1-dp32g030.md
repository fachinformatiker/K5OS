# Target stock UV-K5 V1 (DP32G030) hardware

We are targeting the unmodified Quansheng UV-K5 V1 (`DP32G030`, ~60 KB usable flash, 8 KB RAM, stock 8 KB EEPROM, `BK4819`) as the sole hardware baseline for v1. Newer revisions (V2 `PY32F030`, V3 `PY32F071`) use incompatible MCUs, and hardware mods like SI4732 (HF/SSB) or swapped EEPROMs (M24M01/M24M02) fragment the user base and complicate testing.

## Considered Options

- **Target V1 with stock hardware (chosen)**: matches the available radio, keeps scope tight, and avoids mod-specific code paths inside the 60 KB flash ceiling.
- **Target V2/V3 (`PY32F030`/`PY32F071`)**: different MCUs and bootloaders; incompatible with our hardware.
- **Require hardware mods (SI4732 / expanded EEPROM)**: unlocks HF/SSB and more channels, but excludes stock radios.
