# Build a Web Serial companion app

We are pairing the firmware with a browser-based Web Serial **Companion App** rather than a native desktop application. This delivers a zero-install Ferrite-Console-like experience across macOS, Linux, and Windows for taking a **Calibration Backup**, flashing firmware, and editing channels/settings.

## Consequences

- Users must use a Web Serial-capable browser (e.g., Chromium/Chrome/Edge).
- The serial protocol between the firmware and browser must remain simple and backward-compatible with the stock calibration layout.
