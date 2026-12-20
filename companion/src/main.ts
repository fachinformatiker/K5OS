import { decodeAprsAx25 } from "./aprs-decode";
import { exportChirpCsv, importChirpCsv } from "./chirp-csv";
import { flashFirmwareDFU, unpackFirmwareWithMeta } from "./dfu-flasher";
import { decodeKissStream } from "./kiss";
import {
  CHANNEL_COUNT,
  decodeCodeplug,
  encodeCodeplug,
  isK5Codeplug,
  SCHEMA_VERSION,
  ZONE_COUNT,
  type Bandwidth,
  type K5Codeplug,
  type Modulation,
} from "./codeplug";
import { importLegacyDump } from "./legacy-import";
import {
  arraysEqual,
  CAL_SIZE,
  CAL_START,
  EEPROM_SIZE,
  sha256Hex,
  Uvk5Client,
  type SerialPortLike,
} from "./uvk5-protocol";

interface NavigatorWithSerial extends Navigator {
  serial?: {
    requestPort(): Promise<SerialPortLike>;
  };
}

const btnConnect = document.getElementById("btn-connect") as HTMLButtonElement;
const btnBackup = document.getElementById("btn-backup") as HTMLButtonElement;
const btnDownloadFull = document.getElementById("btn-download-full") as HTMLButtonElement;
const btnDownloadCal = document.getElementById("btn-download-cal") as HTMLButtonElement;
const statusDot = document.getElementById("status-dot") as HTMLSpanElement;
const statusText = document.getElementById("status-text") as HTMLSpanElement;
const fwVersion = document.getElementById("fw-version") as HTMLSpanElement;
const progressBar = document.getElementById("progress-bar") as HTMLDivElement;
const logEl = document.getElementById("log") as HTMLPreElement;
const btnClearLog = document.getElementById("btn-clear-log") as HTMLButtonElement;
btnClearLog.addEventListener("click", () => {
  logEl.textContent = "";
});
const fileImport = document.getElementById("file-import") as HTMLInputElement;
const btnReadRadio = document.getElementById("btn-read-radio") as HTMLButtonElement;
const btnNewK5os = document.getElementById("btn-new-k5os") as HTMLButtonElement;
const btnAddCh = document.getElementById("btn-add-ch") as HTMLButtonElement;
const chTbody = document.getElementById("ch-tbody") as HTMLTableSectionElement;
const btnExportK5os = document.getElementById("btn-export-k5os") as HTMLButtonElement;
const btnExportCsv = document.getElementById("btn-export-csv") as HTMLButtonElement;
const btnWriteK5os = document.getElementById("btn-write-k5os") as HTMLButtonElement;
const importSummary = document.getElementById("import-summary") as HTMLDivElement;

const setSql = document.getElementById("set-sql") as HTMLInputElement;
const setTot = document.getElementById("set-tot") as HTMLInputElement;
const setMic = document.getElementById("set-mic") as HTMLInputElement;
const setSave = document.getElementById("set-save") as HTMLInputElement;
const setBlTime = document.getElementById("set-bltime") as HTMLInputElement;
const setDw = document.getElementById("set-dw") as HTMLInputElement;
const setMdf = document.getElementById("set-mdf") as HTMLSelectElement;
const setAllPwr = document.getElementById("set-all-pwr") as HTMLSelectElement;

const POWER_LABELS: Array<[number, string]> = [
  [1, "LOW1"], [2, "LOW2"], [3, "LOW3"], [4, "LOW4"], [5, "LOW5"], [6, "MID"], [7, "HIGH"],
];

function populateSettingsForm(cp: K5Codeplug): void {
  setSql.value = String(cp.settings.squelchLevel);
  setTot.value = String(cp.settings.txTimeout);
  setMic.value = String(cp.settings.micSensitivity);
  setSave.value = String(cp.settings.batterySave);
  setBlTime.value = String(cp.settings.backlightTime);
  setDw.value = String(cp.settings.dualWatch);
  setMdf.value = String(cp.settings.channelDisplayMode);
}

function applySettingsForm(cp: K5Codeplug): void {
  cp.settings.squelchLevel = Math.max(0, Math.min(9, Number(setSql.value) || 0));
  cp.settings.txTimeout = Math.max(5, Math.min(179, Number(setTot.value) || 60));
  cp.settings.micSensitivity = Math.max(0, Math.min(4, Number(setMic.value) || 0));
  cp.settings.batterySave = Math.max(0, Math.min(5, Number(setSave.value) || 0));
  cp.settings.backlightTime = Math.max(0, Math.min(61, Number(setBlTime.value) || 0));
  cp.settings.dualWatch = Math.max(0, Math.min(2, Number(setDw.value) || 0));
  cp.settings.channelDisplayMode = Math.max(0, Math.min(3, Number(setMdf.value) || 3));
}

setAllPwr.addEventListener("change", () => {
  if (!loadedCodeplug || !setAllPwr.value) return;
  const p = Number(setAllPwr.value);
  for (const ch of loadedCodeplug.channels) ch.txPower = p;
  setAllPwr.value = "";
  renderChannels();
  log(`Applied TX power level ${p} to all ${loadedCodeplug.channels.length} channels.`);
});

const aprsCall = document.getElementById("aprs-call") as HTMLInputElement;
const aprsSsid = document.getElementById("aprs-ssid") as HTMLInputElement;
const aprsPath = document.getElementById("aprs-path") as HTMLInputElement;
const aprsPathSsid = document.getElementById("aprs-path-ssid") as HTMLInputElement;
const aprsLat = document.getElementById("aprs-lat") as HTMLInputElement;
const aprsLon = document.getElementById("aprs-lon") as HTMLInputElement;
const aprsComment = document.getElementById("aprs-comment") as HTMLInputElement;
const aprsP1 = document.getElementById("aprs-p1") as HTMLInputElement;
const aprsP2 = document.getElementById("aprs-p2") as HTMLInputElement;
const aprsP3 = document.getElementById("aprs-p3") as HTMLInputElement;
const aprsEnabled = document.getElementById("aprs-enabled") as HTMLInputElement;

function readAprsPresets(): string[] {
  return [aprsP1.value.trim(), aprsP2.value.trim(), aprsP3.value.trim()];
}

function populateAprsPresets(presets?: string[]): void {
  aprsP1.value = presets?.[0] || "";
  aprsP2.value = presets?.[1] || "";
  aprsP3.value = presets?.[2] || "";
}

function readAprsForm(): K5Codeplug["aprs"] {
  const callsign = aprsCall.value.trim().toUpperCase();
  if (!callsign && !aprsEnabled.checked) return undefined;
  return {
    enabled: aprsEnabled.checked,
    callsign,
    ssid: Math.max(0, Math.min(15, Number(aprsSsid.value) || 0)),
    path: (aprsPath.value.trim() || "WIDE1").toUpperCase(),
    pathSsid: Math.max(0, Math.min(15, Number(aprsPathSsid.value) || 0)),
    latE4: Math.round((Number(aprsLat.value) || 0) * 10000),
    lonE4: Math.round((Number(aprsLon.value) || 0) * 10000),
    symTable: "/",
    symCode: ">",
    beaconSec: 0,
    comment: aprsComment.value.trim(),
  };
}

function populateAprsForm(aprs: K5Codeplug["aprs"]): void {
  if (!aprs) return;
  aprsEnabled.checked = aprs.enabled;
  aprsCall.value = aprs.callsign;
  aprsSsid.value = String(aprs.ssid);
  aprsPath.value = aprs.path;
  aprsPathSsid.value = String(aprs.pathSsid);
  aprsLat.value = (aprs.latE4 / 10000).toFixed(4);
  aprsLon.value = (aprs.lonE4 / 10000).toFixed(4);
  aprsComment.value = aprs.comment;
}

let client: Uvk5Client | null = null;
let verifiedDump: Uint8Array | null = null;
let loadedCodeplug: K5Codeplug | null = null;
let connectedFwVersion = "";

function isK5osConnected(): boolean {
  return connectedFwVersion.toUpperCase().includes("K5OS");
}

function updateWriteGate(): void {
  const backupOk = isK5osConnected() || Boolean(verifiedDump) || chkBackupConfirmed.checked;
  const ready = Boolean(client && loadedCodeplug && backupOk);
  btnWriteK5os.disabled = !ready;
  btnReadRadio.disabled = !client;
  if (!client) {
    btnWriteK5os.title = "Connect your radio first";
  } else if (!loadedCodeplug) {
    btnWriteK5os.title = "Click Read from Radio, Import, or New Blank Codeplug first";
  } else if (!backupOk) {
    btnWriteK5os.title = "Non-K5OS firmware detected — run Read & Verify Backup or confirm Calibration Backup below";
  } else {
    btnWriteK5os.title = "Write K5OS Codeplug v1 to 0x0000-0x1DFF (calibration untouched)";
  }
}

function log(message: string): void {
  const ts = new Date().toLocaleTimeString();
  logEl.textContent += `[${ts}] ${message}\n`;
  logEl.scrollTop = logEl.scrollHeight;
}

function setStatus(label: string, state: "idle" | "ok" | "err" = "idle"): void {
  statusText.textContent = label;
  statusDot.className = state === "idle" ? "dot" : `dot ${state}`;
}

function downloadBlob(data: Uint8Array, filename: string): void {
  const copy = new Uint8Array(data);
  const blob = new Blob([copy.buffer], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

btnConnect.addEventListener("click", async () => {
  const serial = (navigator as NavigatorWithSerial).serial;
  if (!serial) {
    setStatus("Web Serial unsupported", "err");
    log("ERROR: Use Chrome, Edge, or Chromium for Web Serial support.");
    return;
  }

  try {
    if (client) {
      await client.close();
      client = null;
      btnConnect.textContent = "Connect Radio";
      btnBackup.disabled = true;
      connectedFwVersion = "";
      updateWriteGate();
      setStatus("Disconnected");
      fwVersion.textContent = "";
      log("Disconnected.");
      return;
    }

    const port = await serial.requestPort();
    client = new Uvk5Client(port);
    await client.open();
    const info = await client.handshake();

    connectedFwVersion = info.version;
    setStatus("Connected", "ok");
    fwVersion.textContent = `FW: ${info.version}`;
    btnConnect.textContent = "Disconnect";
    btnBackup.disabled = false;
    updateWriteGate();
    log(`Connected. Firmware version: "${info.version}" (locked=${info.isLocked})`);
  } catch (err) {
    setStatus("Connection failed", "err");
    log(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
    if (client) {
      await client.close().catch(() => {});
      client = null;
    }
  }
});

btnBackup.addEventListener("click", async () => {
  if (!client) return;
  btnBackup.disabled = true;
  btnDownloadFull.disabled = true;
  btnDownloadCal.disabled = true;
  verifiedDump = null;
  progressBar.style.width = "0%";

  try {
    log("Pass 1/2: Reading full 8 KB EEPROM...");
    const pass1 = await client.readFullEeprom((p) => {
      progressBar.style.width = `${Math.round(p * 50)}%`;
    });

    log("Pass 2/2: Re-reading to verify byte-for-byte integrity...");
    const pass2 = await client.readFullEeprom((p) => {
      progressBar.style.width = `${50 + Math.round(p * 50)}%`;
    });

    if (!arraysEqual(pass1, pass2)) {
      throw new Error("Verification FAILED: pass 1 and pass 2 differ! Do not flash yet.");
    }

    const cal = pass1.slice(CAL_START, CAL_START + CAL_SIZE);
    const fullHash = await sha256Hex(pass1);
    const calHash = await sha256Hex(cal);

    verifiedDump = pass1;
    btnDownloadFull.disabled = false;
    btnDownloadCal.disabled = false;
    updateWriteGate();
    setStatus("Backup verified", "ok");
    log(`VERIFIED ${EEPROM_SIZE} B EEPROM (SHA-256: ${fullHash})`);
    log(`VERIFIED ${CAL_SIZE} B Calibration 0x1E00-0x1FFF (SHA-256: ${calHash})`);
  } catch (err) {
    setStatus("Backup failed", "err");
    log(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    btnBackup.disabled = !client;
  }
});

btnDownloadFull.addEventListener("click", () => {
  if (!verifiedDump) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  downloadBlob(verifiedDump, `uvk5-eeprom-8k-${stamp}.bin`);
  log("Saved 8 KB EEPROM backup.");
});

btnDownloadCal.addEventListener("click", () => {
  if (!verifiedDump) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const cal = verifiedDump.slice(CAL_START, CAL_START + CAL_SIZE);
  downloadBlob(cal, `uvk5-calibration-512b-${stamp}.bin`);
  log("Saved 512 B factory calibration backup.");
});

function renderChannels(): void {
  chTbody.textContent = "";
  if (!loadedCodeplug) return;

  for (const ch of loadedCodeplug.channels) {
    const tr = document.createElement("tr");

    const tdIdx = document.createElement("td");
    tdIdx.className = "mono muted";
    tdIdx.textContent = String(ch.index);
    tr.appendChild(tdIdx);

    const tdName = document.createElement("td");
    const inName = document.createElement("input");
    inName.maxLength = 12;
    inName.value = ch.name;
    inName.addEventListener("change", () => {
      ch.name = inName.value.trim();
    });
    tdName.appendChild(inName);
    tr.appendChild(tdName);

    const tdFreq = document.createElement("td");
    const inFreq = document.createElement("input");
    inFreq.type = "number";
    inFreq.step = "0.005";
    inFreq.value = (ch.rxFreq10Hz / 100000).toFixed(5);
    inFreq.addEventListener("change", () => {
      ch.rxFreq10Hz = Math.max(0, Math.round((Number(inFreq.value) || 0) * 100000));
    });
    tdFreq.appendChild(inFreq);
    tr.appendChild(tdFreq);

    const tdOff = document.createElement("td");
    const inOff = document.createElement("input");
    inOff.type = "number";
    inOff.step = "0.005";
    inOff.value = (ch.txOffset10Hz / 100000).toFixed(3);
    inOff.addEventListener("change", () => {
      ch.txOffset10Hz = Math.round((Number(inOff.value) || 0) * 100000);
    });
    tdOff.appendChild(inOff);
    tr.appendChild(tdOff);

    const tdMod = document.createElement("td");
    const selMod = document.createElement("select");
    for (const m of ["FM", "AM", "USB"] as Modulation[]) {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = m;
      opt.selected = ch.modulation === m;
      selMod.appendChild(opt);
    }
    selMod.addEventListener("change", () => {
      ch.modulation = selMod.value as Modulation;
    });
    tdMod.appendChild(selMod);
    tr.appendChild(tdMod);

    const tdBw = document.createElement("td");
    const selBw = document.createElement("select");
    for (const bw of ["W", "N", "N+"] as Bandwidth[]) {
      const opt = document.createElement("option");
      opt.value = bw;
      opt.textContent = bw;
      opt.selected = ch.bandwidth === bw;
      selBw.appendChild(opt);
    }
    selBw.addEventListener("change", () => {
      ch.bandwidth = selBw.value as Bandwidth;
    });
    tdBw.appendChild(selBw);
    tr.appendChild(tdBw);

    const tdPwr = document.createElement("td");
    const selPwr = document.createElement("select");
    for (const [val, label] of POWER_LABELS) {
      const opt = document.createElement("option");
      opt.value = String(val);
      opt.textContent = label;
      opt.selected = ch.txPower === val;
      selPwr.appendChild(opt);
    }
    selPwr.addEventListener("change", () => {
      ch.txPower = Number(selPwr.value);
    });
    tdPwr.appendChild(selPwr);
    tr.appendChild(tdPwr);

    const tdDel = document.createElement("td");
    const btnDel = document.createElement("button");
    btnDel.className = "ch-del";
    btnDel.textContent = "×";
    btnDel.title = "Remove channel";
    btnDel.addEventListener("click", () => {
      if (!loadedCodeplug) return;
      loadedCodeplug.channels = loadedCodeplug.channels
        .filter((item) => item !== ch)
        .map((item, idx) => ({ ...item, index: idx }));
      summarizeCodeplug(loadedCodeplug, "Edited");
    });
    tdDel.appendChild(btnDel);
    tr.appendChild(tdDel);

    chTbody.appendChild(tr);
  }
}

const btnAddZone = document.getElementById("btn-add-zone") as HTMLButtonElement;
const zoneListEl = document.getElementById("zone-list") as HTMLDivElement;
const btnKissListen = document.getElementById("btn-kiss-listen") as HTMLButtonElement;
const btnKissClear = document.getElementById("btn-kiss-clear") as HTMLButtonElement;
const kissLogEl = document.getElementById("kiss-log") as HTMLPreElement;
const fileFw = document.getElementById("file-fw") as HTMLInputElement;
const btnFlashFw = document.getElementById("btn-flash-fw") as HTMLButtonElement;
const chkBackupConfirmed = document.getElementById("chk-backup-confirmed") as HTMLInputElement;
const fwStatusEl = document.getElementById("fw-status") as HTMLDivElement;

let selectedFwPacked: Uint8Array | null = null;

function updateFlashGate(): void {
  btnFlashFw.disabled = !(selectedFwPacked && chkBackupConfirmed.checked);
  updateWriteGate();
}

chkBackupConfirmed.addEventListener("change", () => {
  updateFlashGate();
  updateWriteGate();
});

fileFw.addEventListener("change", async () => {
  const file = fileFw.files?.[0];
  if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { raw, version } = unpackFirmwareWithMeta(bytes);
    selectedFwPacked = bytes;
    const label = version ? ` — ${version}` : "";
    fwStatusEl.textContent = `Ready: ${file.name}${label} (${raw.length} B padded, CRC-16 OK)`;
    log(`Verified firmware image "${file.name}"${label} (${raw.length} B).`);
  } catch (err) {
    selectedFwPacked = null;
    fwStatusEl.textContent = `Invalid firmware: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    updateFlashGate();
    fileFw.value = "";
  }
});

btnFlashFw.addEventListener("click", async () => {
  if (!selectedFwPacked || !chkBackupConfirmed.checked) return;
  const serial = (navigator as NavigatorWithSerial).serial;
  if (!serial) {
    fwStatusEl.textContent = "ERROR: Web Serial unsupported in this browser.";
    return;
  }
  btnFlashFw.disabled = true;
  try {
    if (client) {
      await client.close().catch(() => {});
      client = null;
      btnConnect.textContent = "Connect Radio";
      btnBackup.disabled = true;
      updateWriteGate();
      setStatus("Disconnected");
      updateWriteGate();
    }
    const port = await serial.requestPort();
    await flashFirmwareDFU(
      port,
      selectedFwPacked,
      (p, msg) => {
        progressBar.style.width = `${Math.round(p * 100)}%`;
        fwStatusEl.textContent = msg;
      },
      (msg) => log(msg),
    );
    log("DFU flash completed.");
  } catch (err) {
    fwStatusEl.textContent = `Flash failed: ${err instanceof Error ? err.message : String(err)}`;
    log(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    updateFlashGate();
  }
});

function renderZones(): void {
  zoneListEl.textContent = "";
  if (!loadedCodeplug) {
    btnAddZone.disabled = true;
    return;
  }
  btnAddZone.disabled = loadedCodeplug.zones.length >= ZONE_COUNT;
  for (const z of loadedCodeplug.zones) {
    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.gap = "0.6rem";
    row.style.alignItems = "center";
    row.style.marginBottom = "0.35rem";

    const lbl = document.createElement("span");
    lbl.className = "mono muted";
    lbl.style.marginLeft = "0";
    lbl.textContent = `Z${z.index}`;

    const nameInput = document.createElement("input");
    nameInput.maxLength = 10;
    nameInput.value = z.name;
    nameInput.style.width = "140px";
    nameInput.addEventListener("change", () => {
      z.name = nameInput.value.trim();
    });

    const members = document.createElement("span");
    members.className = "mono muted";
    members.style.marginLeft = "0";
    members.textContent = `${z.members.length} ch`;

    row.append(lbl, nameInput, members);
    zoneListEl.appendChild(row);

    const chips = document.createElement("div");
    chips.style.display = "flex";
    chips.style.flexWrap = "wrap";
    chips.style.gap = "0.35rem";
    chips.style.marginBottom = "0.65rem";
    for (const ch of loadedCodeplug.channels) {
      const wrap = document.createElement("label");
      wrap.style.display = "inline-flex";
      wrap.style.alignItems = "center";
      wrap.style.gap = "0.2rem";
      wrap.style.fontSize = "0.72rem";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = z.members.includes(ch.index);
      cb.addEventListener("change", () => {
        if (cb.checked) {
          if (!z.members.includes(ch.index)) z.members.push(ch.index);
        } else {
          z.members = z.members.filter((m) => m !== ch.index);
        }
        members.textContent = `${z.members.length} ch`;
      });
      wrap.append(cb, document.createTextNode(`${ch.index}:${ch.name || "CH"}`));
      chips.appendChild(wrap);
    }
    zoneListEl.appendChild(chips);
  }
}

btnAddZone.addEventListener("click", () => {
  if (!loadedCodeplug || loadedCodeplug.zones.length >= ZONE_COUNT) return;
  const idx = loadedCodeplug.zones.length;
  loadedCodeplug.zones.push({
    index: idx,
    enabled: true,
    name: `Zone ${idx + 1}`,
    members: loadedCodeplug.channels.map((c) => c.index),
  });
  summarizeCodeplug(loadedCodeplug, "Edited");
});

btnKissClear.addEventListener("click", () => {
  kissLogEl.textContent = "";
});

btnKissListen.addEventListener("click", async () => {
  const serial = (navigator as NavigatorWithSerial).serial;
  if (!serial) {
    kissLogEl.textContent += "ERROR: Web Serial unsupported in this browser.\n";
    return;
  }
  btnKissListen.disabled = true;
  try {
    const port = await serial.requestPort();
    await port.open({ baudRate: 38400 });
    const reader = port.readable?.getReader();
    if (!reader) throw new Error("Readable stream unavailable.");
    kissLogEl.textContent += "Listening for KISS frames at 38400 baud...\n";
    let carry: number[] = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      for (const b of value) carry.push(b);
      const frames = decodeKissStream(new Uint8Array(carry));
      if (frames.length > 0) {
        for (const f of frames) {
          const pkt = decodeAprsAx25(f);
          if (pkt) {
            const coord = pkt.lat !== undefined && pkt.lon !== undefined ? ` [${pkt.lat}, ${pkt.lon}] ${pkt.mapUrl}` : "";
            kissLogEl.textContent += `[${new Date().toLocaleTimeString()}] ${pkt.src}>${pkt.dest}: ${pkt.info}${coord}\n`;
          } else {
            const text = new TextDecoder().decode(f).replace(/[^\x20-\x7e]/g, ".");
            kissLogEl.textContent += `[${new Date().toLocaleTimeString()}] (${f.length} B) ${text}\n`;
          }
        }
        kissLogEl.scrollTop = kissLogEl.scrollHeight;
        carry = [];
      }
    }
  } catch (err) {
    kissLogEl.textContent += `ERROR: ${err instanceof Error ? err.message : String(err)}\n`;
  } finally {
    btnKissListen.disabled = false;
  }
});

const profileNameInput = document.getElementById("profile-name") as HTMLInputElement;
const btnSaveProfile = document.getElementById("btn-save-profile") as HTMLButtonElement;
const profileListEl = document.getElementById("profile-list") as HTMLDivElement;

const PROFILES_KEY = "k5os_codeplug_profiles_v1";

function loadProfiles(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(PROFILES_KEY) || "{}");
  } catch {
    return {};
  }
}

function renderProfiles(): void {
  const profiles = loadProfiles();
  profileListEl.textContent = "";
  const names = Object.keys(profiles).sort();
  if (names.length === 0) {
    const empty = document.createElement("span");
    empty.className = "mono muted";
    empty.style.marginLeft = "0";
    empty.textContent = "No saved profiles yet.";
    profileListEl.appendChild(empty);
    return;
  }
  for (const name of names) {
    const loadBtn = document.createElement("button");
    loadBtn.className = "btn";
    loadBtn.textContent = `Load: ${name}`;
    loadBtn.addEventListener("click", () => {
      try {
        const b64 = profiles[name];
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const cp = decodeCodeplug(bin);
        summarizeCodeplug(cp, `Profile "${name}"`);
        log(`Loaded profile "${name}" (${cp.channels.length} ch).`);
      } catch (err) {
        log(`ERROR loading profile "${name}": ${err instanceof Error ? err.message : String(err)}`);
      }
    });
    const delBtn = document.createElement("button");
    delBtn.className = "ch-del";
    delBtn.textContent = "×";
    delBtn.title = `Delete profile "${name}"`;
    delBtn.addEventListener("click", () => {
      const next = loadProfiles();
      delete next[name];
      localStorage.setItem(PROFILES_KEY, JSON.stringify(next));
      renderProfiles();
    });
    profileListEl.append(loadBtn, delBtn);
  }
}

btnSaveProfile.addEventListener("click", () => {
  if (!loadedCodeplug) return;
  const name = profileNameInput.value.trim();
  if (!name) {
    log("Enter a profile name before saving.");
    return;
  }
  applySettingsForm(loadedCodeplug);
  loadedCodeplug.aprs = readAprsForm();
  loadedCodeplug.aprsPresets = readAprsPresets();
  const bin = encodeCodeplug(loadedCodeplug);
  let binary = "";
  for (let i = 0; i < bin.length; i++) binary += String.fromCharCode(bin[i]);
  const profiles = loadProfiles();
  profiles[name] = btoa(binary);
  localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  profileNameInput.value = "";
  renderProfiles();
  log(`Saved profile "${name}" (${bin.length} B, CRC-32 sealed).`);
});

renderProfiles();

function summarizeCodeplug(cp: K5Codeplug, origin: string): void {
  loadedCodeplug = cp;
  populateSettingsForm(cp);
  populateAprsForm(cp.aprs);
  populateAprsPresets(cp.aprsPresets);
  btnExportK5os.disabled = false;
  btnExportCsv.disabled = false;
  btnSaveProfile.disabled = false;
  btnAddCh.disabled = cp.channels.length >= CHANNEL_COUNT;
  updateWriteGate();
  renderChannels();
  renderZones();
  importSummary.textContent =
    `${origin}: ${cp.channels.length} ch · ${cp.zones.length} zone(s) · ` +
    `${cp.scanLists.length} scan list(s) · SQL ${cp.settings.squelchLevel} · ` +
    `TOT ${cp.settings.txTimeout}`;
}

btnReadRadio.addEventListener("click", async () => {
  if (!client) return;
  btnReadRadio.disabled = true;
  progressBar.style.width = "0%";
  try {
    log("Reading codeplug from radio (0x0000-0x1DFF)...");
    const bytes = await client.readCodeplug((p) => {
      progressBar.style.width = `${Math.round(p * 100)}%`;
    });
    if (isK5Codeplug(bytes)) {
      const cp = decodeCodeplug(bytes);
      summarizeCodeplug(cp, "From Radio (K5OS v1)");
      log(`Loaded native K5OS v${cp.version} codeplug from radio (${cp.channels.length} ch, CRC-32 OK).`);
    } else {
      const res = importLegacyDump(bytes);
      summarizeCodeplug(res.codeplug, "From Radio (Legacy Import)");
      log(
        `Radio has legacy EEPROM -> converted to K5OS v1 (${res.importedChannels} ch imported, ${res.skippedChannels} empty).`,
      );
    }
  } catch (err) {
    log(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    updateWriteGate();
  }
});

btnNewK5os.addEventListener("click", () => {
  const blank: K5Codeplug = {
    version: SCHEMA_VERSION,
    settings: {
      squelchLevel: 2,
      txTimeout: 60,
      micSensitivity: 3,
      backlightMin: 0,
      backlightMax: 8,
      backlightTime: 10,
      batterySave: 4,
      dualWatch: 1,
      channelDisplayMode: 3,
      tailToneElim: true,
      activeZone: 0,
    },
    zones: [{ index: 0, enabled: true, name: "Default", members: [0] }],
    scanLists: [],
    channels: [
      {
        index: 0,
        valid: true,
        rxFreq10Hz: 14480000,
        txOffset10Hz: 0,
        rxTone: 0,
        txTone: 0,
        modulation: "FM",
        bandwidth: "W",
        busyLock: false,
        reverse: false,
        txPower: 7,
        stepIdx: 1,
        squelchOverride: 0,
        name: "APRS EU",
      },
    ],
    aprsPresets: ["QRV Portable", "SOTA Summit", "Mobile / En route"],
  };
  summarizeCodeplug(blank, "New blank K5OS v1");
  log("Created blank K5OS Codeplug v1 with starter APRS EU channel (144.800 MHz).");
});

btnAddCh.addEventListener("click", () => {
  if (!loadedCodeplug || loadedCodeplug.channels.length >= CHANNEL_COUNT) return;
  const idx = loadedCodeplug.channels.length;
  loadedCodeplug.channels.push({
    index: idx,
    valid: true,
    rxFreq10Hz: 14550000,
    txOffset10Hz: 0,
    rxTone: 0,
    txTone: 0,
    modulation: "FM",
    bandwidth: "W",
    busyLock: false,
    reverse: false,
    txPower: 7,
    stepIdx: 1,
    squelchOverride: 0,
    name: `CH ${idx}`,
  });
  summarizeCodeplug(loadedCodeplug, "Edited");
});

fileImport.addEventListener("change", async () => {
  const file = fileImport.files?.[0];
  if (!file) return;
  try {
    if (file.name.toLowerCase().endsWith(".csv")) {
      const text = await file.text();
      const cp = importChirpCsv(text);
      summarizeCodeplug(cp, `CHIRP CSV (${file.name})`);
      log(`Imported CHIRP CSV "${file.name}" (${cp.channels.length} channels).`);
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (isK5Codeplug(bytes)) {
      const cp = decodeCodeplug(bytes);
      summarizeCodeplug(cp, `K5OS v${cp.version} (${file.name})`);
      log(`Loaded native K5OS codeplug "${file.name}" (${cp.channels.length} channels, CRC-32 OK).`);
    } else {
      const res = importLegacyDump(bytes);
      summarizeCodeplug(res.codeplug, `Legacy Import (${file.name})`);
      log(
        `Converted legacy dump "${file.name}" -> K5OS v1: ` +
          `${res.importedChannels} channels imported, ` +
          `${res.skippedChannels} empty, ${res.droppedOverCapacity} dropped (>160).`,
      );
      if (bytes.length >= EEPROM_SIZE) {
        log("Note: factory calibration sectors (0x1E00-0x1FFF) are never modified by K5OS.");
      }
    }
  } catch (err) {
    importSummary.textContent = "Import failed.";
    log(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    fileImport.value = "";
  }
});

btnExportCsv.addEventListener("click", () => {
  if (!loadedCodeplug) return;
  const csv = exportChirpCsv(loadedCodeplug);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  downloadBlob(new TextEncoder().encode(csv), `k5os-channels-${stamp}.csv`);
  log(`Exported ${loadedCodeplug.channels.length} channels as CHIRP CSV.`);
});

btnExportK5os.addEventListener("click", () => {
  if (!loadedCodeplug) return;
  applySettingsForm(loadedCodeplug);
  loadedCodeplug.aprs = readAprsForm();
  loadedCodeplug.aprsPresets = readAprsPresets();
  const encoded = encodeCodeplug(loadedCodeplug);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  downloadBlob(encoded, `k5os-codeplug-v1-${stamp}.k5os.bin`);
  log(`Exported K5OS Codeplug v1 (${encoded.length} B, CRC-32 sealed).`);
});

btnWriteK5os.addEventListener("click", async () => {
  const backupOk = isK5osConnected() || Boolean(verifiedDump) || chkBackupConfirmed.checked;
  if (!client || !backupOk || !loadedCodeplug) return;
  btnWriteK5os.disabled = true;
  progressBar.style.width = "0%";
  try {
    applySettingsForm(loadedCodeplug);
    loadedCodeplug.aprs = readAprsForm();
    loadedCodeplug.aprsPresets = readAprsPresets();
    const encoded = encodeCodeplug(loadedCodeplug);
    log("Writing K5OS Codeplug v1 to 0x0000-0x1DFF (calibration untouched)...");
    await client.writeCodeplug(encoded, (p) => {
      progressBar.style.width = `${Math.round(p * 50)}%`;
    });
    log("Verifying written codeplug byte-for-byte...");
    const readback = await client.readCodeplug((p) => {
      progressBar.style.width = `${50 + Math.round(p * 50)}%`;
    });
    if (!arraysEqual(encoded, readback)) {
      throw new Error("Write verification FAILED! Re-check cable and retry.");
    }
    setStatus("Codeplug written & verified", "ok");
    log("SUCCESS: K5OS Codeplug v1 written and verified (0x1E00-0x1FFF untouched).");
  } catch (err) {
    setStatus("Write failed", "err");
    log(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    updateWriteGate();
  }
});

log("K5OS Companion ready. Connect your UV-K5 V1 (normal mode, not DFU) to begin.");
