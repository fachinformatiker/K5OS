# Third-party code

- `driver/` and `bsp/`: from the open UV-K5 firmware by DualTachyon, with parts by Manuel Jinger (keyboard),
  egzumer and F4HWN (BK4819 and display drivers). **Apache License 2.0.**
- `external/CMSIS_5`: Arm CMSIS, **Apache License 2.0**.
- `external/printf`: printf by Marco Paland, **MIT License** (see `external/printf/LICENSE`).
- `dm1701/` (git submodule): RadioFoundry, **MIT License**, Copyright (c) 2026 The RadioFoundry Authors
  (see `dm1701/LICENSE` and `dm1701/AUTHORS`). Our additions there: Copyright (c) 2026 DF5LC (mallu), MIT.
- UV-K5 V3 / UV-K1 support in `flasher/k5.js` and `tools/k5flash.py` (16-bit page numbers, firmware at 0x08002800 up
  to 118 KB, error code in the write answer): written by us after the serial tool by muzkr in
  armel/uv-k1-k5v3-firmware-custom (`tools/serialtool`), **MIT License**.
- `flasher/vendor/radiofoundry/`: the DM-1701 bootloader, firmware file and flash plan modules of RadioFoundry's web
  installer, **MIT License** (see the LICENSE there).

Everything else: mallu firmware, DF5LC / OK8LC.
