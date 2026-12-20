# Strip niche F4HWN features to reserve flash for APRS and K5OS UI

**K5OS** ships as one flagship binary inside the **UV-K5 V1** ~60 KB flash ceiling. To reserve substantial flash headroom for **APRS** and our redesigned **K5OS** UI/menu system, we strip legacy and non-essential **F4HWN Base** features aggressively:

- **Removed**: FM broadcast radio (~4.1 KB), voice prompts, games, MDC1200/DTMF calling, air-copy, password lock, NOAA weather alerts, non-English UI strings, VOX, TX1750, extra fonts (`ENABLE_SMALL_BOLD`), audio bar, copy-chan-to-VFO, RX/TX timer, resume-state, narrowband+ toggle, invert/contrast tweaks.
- **Kept**: Core VHF/UHF FM/AM RX, TX, CTCSS/DCS, dual-watch, fast scanning, spectrum/band scope, RSSI bar, AM fix, flashlight, and sleep/power saving.

This baseline immediately leaves **4,520 B of free flash** and **~13 KB of free RAM** before even refactoring `ui/menu.c`, `ui/main.c`, `app/dtmf.o`, or `printf`.
