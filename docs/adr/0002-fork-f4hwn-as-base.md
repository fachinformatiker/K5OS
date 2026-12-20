# Fork F4HWN as the firmware base

We are forking the Apache-2.0 licensed `armel/uv-k5-firmware-custom` (**F4HWN Base**) codebase in C rather than writing a new firmware from scratch in Rust `no_std` (as Ferrite did for the RT-950 Pro). Because `DP32G030` has only ~60 KB of usable flash and 8 KB of RAM, starting from F4HWN immediately gives us battle-tested `BK4819`/ST7565/EEPROM/bootloader drivers, proven code density, and a clean Apache-2.0 license.

## Consequences

- We inherit F4HWN's existing Makefile feature-flag system and flash budget constraints.
- Upstream DP32G030 development has largely stabilized (around v4.3), so this fork owns its own UX and architecture evolution.
