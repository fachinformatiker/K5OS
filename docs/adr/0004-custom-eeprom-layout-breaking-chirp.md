# Use a custom EEPROM layout instead of CHIRP compatibility

We are intentionally breaking CHIRP and stock/F4HWN **Codeplug** EEPROM compatibility so the firmware and **Companion App** own a clean, versioned, CRC-protected binary layout prioritizing named **Zones** (8–16), flexible scan lists, and richer per-channel metadata (~150–180 memory channels) inside the ~7.5 KB of non-calibration EEPROM. Factory **Calibration Sectors** at the end of the 8 KB EEPROM remain untouched and strictly read-only during normal operation.

## Considered Options

- **Custom versioned EEPROM layout (chosen)**: frees us from CHIRP's cramped, legacy struct layout and lets us add proper **Zones**, scan lists, CRC checks, and clean migrations via the **Companion App**.
- **Preserve F4HWN/CHIRP compatibility**: forces new features into awkward reserved bytes and limits the UX of the **Companion App**.

## Consequences

- Users cannot edit **K5OS** channels or settings directly in CHIRP after switching.
- The **Companion App** becomes the single source of truth for **Codeplug** editing, backup/restore, and **Legacy Import** — converting stock, F4HWN, or CHIRP 8 KB EEPROM dumps (and CSV exports) into the **K5OS** **Codeplug** format so switchers do not lose their existing channels and settings.
