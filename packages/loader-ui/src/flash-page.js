// flash-page.js — guided 3-step beginner flow (Flash ESP32 + optional WiFi → A2600 core → demo ROM),
// with WiFi, find-IP and USB-restart tools under Advanced.
// Ported from papilioworks.com/flash/flash.js onto @papilio-loader/flasher-core.
// UI copy/DOM structure intentionally unchanged — validated with real users.
import {
  SerialLineReader,
  flashEsp32,
  provisionBoardOverUsb,
  watchProvisioningLine,
  flashFpgaOverSerial,
  resumeAppOverSerial,
  SERIAL_FPGA_TARGET,
  flashFpgaOta,
  uploadRomOta,
  OTA_PORT,
  resumeEsp32Ota,
  requestGotoLoader,
  fetchDeviceStatusText,
  identifyDeviceText,
  recoverIntoLoader,
  createBrowserXhrPoster,
  detectBinaryImageType,
  normalizeFpgaImage,
  isFpgaBitstreamFilename,
  seedBootSelectionInMergedImage,
  provisionMergedImage,
  resetEsp32ForIp,
  bootCompanionOverUsb,
  SYSTEM_ROM_SLOTS,
  CANDIDATE_SIZES,
  planRomFolder,
  checkSystemRom,
  loaderCanWrite,
  writeFlashOta,
  readFlashOta,
  checkFlashSlots,
  writesAlreadyInFlash,
  missingSlots,
} from "@papilio-loader/flasher-core";
import { makeLogger, setStatus } from "./dom.js";
import { saveBoardIp } from "./find-ip.js";

export function initFlashPage(doc = document) {
  const els = {
    unsupportedBanner: doc.getElementById("unsupported-banner"),
    log: doc.getElementById("flash-log"),
    logWrap: doc.getElementById("flash-log-wrap"),
    btnOpenLog: doc.getElementById("btn-open-log"),
    btnCloseLog: doc.getElementById("btn-close-log"),

    esp32File: doc.getElementById("esp32-file"),
    esp32FileLabel: doc.getElementById("esp32-file-label"),
    esp32BundledVersion: doc.getElementById("esp32-bundled-version"),
    esp32Advanced: doc.getElementById("esp32-advanced"),
    btnConnect: doc.getElementById("btn-connect"),
    btnFlashEsp32: doc.getElementById("btn-flash-esp32"),
    progressEsp32: doc.getElementById("progress-esp32"),
    statusEsp32: doc.getElementById("status-esp32"),

    installSsid: doc.getElementById("install-ssid"),
    installPass: doc.getElementById("install-pass"),
    btnResetUsb: doc.getElementById("btn-reset-usb"),
    statusTools: doc.getElementById("status-tools"),

    wifiSsid: doc.getElementById("wifi-ssid"),
    wifiPass: doc.getElementById("wifi-pass"),
    btnSendWifi: doc.getElementById("btn-send-wifi"),
    statusWifi: doc.getElementById("status-wifi"),
    deviceIp: doc.getElementById("device-ip"),
    deviceIpManual: doc.getElementById("device-ip-manual"),
    btnUseManualIp: doc.getElementById("btn-use-manual-ip"),
    btnFindIp: doc.getElementById("btn-find-ip"),

    fpgaFile: doc.getElementById("fpga-file"),
    fpgaFileLabel: doc.getElementById("fpga-file-label"),
    fpgaTarget: doc.getElementById("fpga-target"),
    btnFlashFpga: doc.getElementById("btn-flash-fpga"),
    progressFpga: doc.getElementById("progress-fpga"),
    statusFpga: doc.getElementById("status-fpga"),
    btnFlashA2600: doc.getElementById("btn-flash-a2600"),
    statusA2600: doc.getElementById("status-a2600"),
    btnLoadRom: doc.getElementById("btn-load-rom"),
    statusRom: doc.getElementById("status-rom"),
    progressRom: doc.getElementById("progress-rom"),
    transportPreference: doc.getElementById("transport-preference"),
  };

  if (els.fpgaTarget) els.fpgaTarget.value = "/fpga-update";

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const log = makeLogger(els.log);
  const otaPoster = createBrowserXhrPoster();
  let transportPreference = els.transportPreference?.value || "auto";

  els.btnOpenLog?.addEventListener("click", async () => {
    try {
      if (!serialPort) {
        serialPort = await navigator.serial.requestPort();
        reader = new SerialLineReader(serialPort);
        wireReaderEvents();
        log("Serial port selected for log monitoring.");
      }
      await startSerialListener();
      els.logWrap.open = true;
      setStatus(els.statusWifi, "USB log connection open.", "ok");
    } catch (err) {
      log(`Open log failed: ${err.message}`);
      setStatus(els.statusWifi, `Open log failed: ${err.message}`, "error");
    }
  });
  els.btnCloseLog?.addEventListener("click", async () => {
    try {
      await closeSerialSession();
      serialPort = null;
      reader = null;
      awaitingReconnect = false;
      setStatus(els.statusWifi, "USB log connection closed.");
      updateFlashEsp32Enabled();
      updateFlashFpgaEnabled();
    } catch (err) {
      log(`Close log failed: ${err.message}`);
      setStatus(els.statusWifi, `Close log failed: ${err.message}`, "error");
    }
  });
  els.transportPreference?.addEventListener("change", () => {
    transportPreference = els.transportPreference.value;
  });

  let serialPort = null;
  let reader = null;
  let esp32ImageType = null;
  let fpgaImageType = null;
  let deviceIp = null;
  const sysRomRows = new Map(); // system ROM slot id -> { slot, input, button, status, progress, bytes }
  let ipSeq = 0;
  // True while Step 1 is waiting for the board to report its IP after a combined flash + WiFi install.
  let installAwaitingIp = false;
  let awaitingReconnect = false;
  // Bundled firmware manifest (same-origin firmware/manifest.json, written by
  // scripts/fetch-latest-firmware.mjs during the deploy build). Lets Step 1
  // flash the latest official release with no manual download — falls back
  // to the file picker below if the manifest can't be fetched.
  let bundledFirmware = null; // { version, fileName } once fetched
  let bundledA2600Core = null;
  let bundledA2600Rom = null;
  const assetVersion = typeof __LOADER_VERSION__ !== "undefined" ? __LOADER_VERSION__ : "dev";

  // Replace the static fallback links in Step 1 with the exact releases the
  // bundled recovery image was built from.
  function renderFirmwareSources(manifest) {
    const el = doc.getElementById("esp32-sources");
    const components = manifest.components;
    if (!el || !components) return;
    el.replaceChildren();
    el.append("Contains ");
    [components.bootloader, components.companion].filter(Boolean).forEach((c, i) => {
      if (i) el.append(" + ");
      const release = doc.createElement("a");
      release.href = c.releaseUrl;
      release.target = "_blank";
      release.rel = "noopener";
      release.textContent = `${c.name} ${c.release}`;
      const source = doc.createElement("a");
      source.href = c.repoUrl;
      source.target = "_blank";
      source.rel = "noopener";
      source.textContent = "source";
      el.append(release, " (", source, ")");
    });
    if (manifest.fileName) {
      const image = doc.createElement("a");
      image.href = `firmware/${encodeURIComponent(manifest.fileName)}?v=${encodeURIComponent(assetVersion)}`;
      image.target = "_blank";
      image.rel = "noopener";
      image.textContent = manifest.fileName;
      el.append(". Image: ", image, ".");
    }
  }

  if (!("serial" in navigator)) {
    els.unsupportedBanner.hidden = false;
    [els.btnConnect, els.btnFlashEsp32, els.btnSendWifi, els.btnFlashFpga, els.btnFlashA2600, els.btnLoadRom, els.btnFindIp, els.btnResetUsb, els.btnOpenLog, els.btnCloseLog].forEach(
      (btn) => (btn.disabled = true)
    );
    return;
  }

  if (els.esp32BundledVersion) {
    fetch(`firmware/manifest.json?v=${encodeURIComponent(assetVersion)}`)
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
      })
      .then((manifest) => {
        bundledFirmware = manifest;
        bundledA2600Core = manifest.artifacts?.a2600Core || null;
        bundledA2600Rom = manifest.artifacts?.a2600Rom || null;
        els.esp32BundledVersion.textContent = manifest.version;
        renderFirmwareSources(manifest);
        updateFlashEsp32Enabled();
        updateA2600Enabled();
      })
      .catch((err) => {
        log(`Bundled firmware unavailable (${err.message}) — use "different firmware file" below.`);
        els.esp32BundledVersion.textContent = "unavailable";
        if (els.esp32Advanced) els.esp32Advanced.open = true;
        updateFlashEsp32Enabled();
        updateA2600Enabled();
      });
  }

  // A chip-level reset on native ESP32-S3 USB Serial/JTAG resets the USB
  // peripheral itself, so the OS briefly disconnects/reconnects the port.
  // Chrome creates a new SerialPort object for the reappeared device, so we
  // can't compare it against the stale reference — just take whatever port
  // reconnects (this app only ever talks to one board at a time).
  navigator.serial.addEventListener("connect", (event) => {
    if (!awaitingReconnect) return;
    awaitingReconnect = false;
    adoptPort(event.target);
    log("Board USB reconnected after reset, resuming serial listener…");
    startSerialListener().catch((err) => log(`Serial listener failed to resume: ${err.message}`));
  });

  function wireReaderEvents() {
    reader.onLine((line) => {
      log(line);
      watchProvisioningLine(line, {
        onIp: (ip) => setDeviceIp(ip),
        onStatus: (message, kind) => setStatus(els.statusWifi, message, kind),
      });
    });
    reader.onDisconnect(() => {
      log("Board USB is re-enumerating after reset — waiting to reconnect…");
      awaitingReconnect = true;
    });
  }

  async function startSerialListener() {
    if (!reader) return;
    if (reader.isRunning) return;
    await reader.start();
  }

  function adoptPort(port) {
    serialPort = port;
    reader = new SerialLineReader(port);
    wireReaderEvents();
  }

  // After a chip reset the board's native USB re-enumerates and Chrome hands
  // out a brand-new SerialPort object; the old reference can never be opened
  // again ("Failed to open serial port"). Previously granted ports for the
  // same device are listed by getPorts() without another user prompt, so
  // try each matching one until it opens.
  async function reacquireGrantedPort() {
    const prevInfo = serialPort?.getInfo?.() || {};
    const ports = await navigator.serial.getPorts();
    const candidates = ports.filter((port) => {
      if (port === serialPort) return false;
      const info = port.getInfo?.() || {};
      if (prevInfo.usbVendorId && info.usbVendorId !== prevInfo.usbVendorId) return false;
      if (prevInfo.usbProductId && info.usbProductId !== prevInfo.usbProductId) return false;
      return true;
    });
    for (const port of candidates) {
      const candidateReader = new SerialLineReader(port);
      try {
        await candidateReader.start();
      } catch {
        continue;
      }
      serialPort = port;
      reader = candidateReader;
      wireReaderEvents();
      log("Re-acquired the board's USB serial port after re-enumeration.");
      return true;
    }
    return false;
  }

  async function startSerialListenerWithRetry(maxAttempts = 3, delayMs = 750) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (reader?.isRunning) return;
      try {
        await startSerialListener();
        return;
      } catch (err) {
        if (await reacquireGrantedPort().catch(() => false)) return;
        if (attempt === maxAttempts) throw err;
        log(`USB serial port not ready (attempt ${attempt}/${maxAttempts}), retrying...`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  async function closeSerialSession() {
    if (reader?.isRunning) await reader.stop();
    if (!serialPort?.close) return;
    for (let attempt = 0; attempt < 5; attempt++) {
      if (!serialPort.readable && !serialPort.writable) return;
      try {
        await serialPort.close();
        return;
      } catch {
        // Streams can stay locked briefly after cancel; retry before esptool opens the port.
        await sleep(200);
      }
    }
  }

  async function resumeAppAfterFpga(ip) {
    if (!(await returnToCompanion(ip))) {
      log(`FPGA-Companion did not come back${ip ? ` at ${ip}` : ""}.`);
    }
  }

  // FPGA-Companion can briefly answer on WiFi and then crash, so require it
  // to still be up a few seconds later.
  async function companionIsStable(ip) {
    if ((await probeRole(ip, 2000)) !== "app") return false;
    await sleep(6000);
    return (await probeRole(ip, 2000)) === "app";
  }

  async function bootCompanionViaUsb() {
    await closeSerialSession();
    const previousPort = serialPort;
    awaitingReconnect = true;
    await bootCompanionOverUsb(serialPort, { onLog: log });
    await waitForUsbPort(previousPort);
    await startSerialListenerWithRetry();
  }

  // Bring the board back to FPGA-Companion. Over USB (when connected) this
  // selects ota_0 and does a full watchdog reset — the bootloader's own
  // /resume uses a CPU-only restart that FPGA-Companion v2.0.0 can crash on
  // right after an FPGA write, which rollback turns into a return to the
  // loader. Without USB, fall back to repeated POST /resume over WiFi.
  // The bootloader's own /resume over WiFi. Needs no USB reset, so it is the
  // reliable way back to FPGA-Companion whenever the board has an IP.
  async function resumeCompanionOverWifi(ip, timeoutMs) {
    const started = Date.now();
    let lastResume = 0;
    while (Date.now() - started < timeoutMs) {
      const role = await probeRole(ip, 2000);
      if (role === "app" && (await companionIsStable(ip))) {
        log(`FPGA-Companion is running at ${ip}.`);
        return true;
      }
      if (role === "loader" && Date.now() - lastResume > 5000) {
        lastResume = Date.now();
        try {
          log(await resumeEsp32Ota(ip));
        } catch (err) {
          if (/no valid app image/i.test(err.message)) {
            throw new Error(
              "the bootloader does not know which slot holds FPGA-Companion. Enter your WiFi details and click Send to Board in Step 2 (with USB connected) to fix the boot selection, then retry."
            );
          }
          log(`Resume request: ${err.message}; checking again…`);
        }
      }
      await sleep(1000);
    }
    return false;
  }

  // Bring the board back to FPGA-Companion. With an IP, go over WiFi first:
  // the USB reset into the ROM bootloader is unreliable on this board (it
  // failed with "Failed to set control signals" and left the board parked in
  // the bootloader after Step 3). USB is only the fallback, or the only route
  // when there is no IP.
  async function returnToCompanion(ip, timeoutMs = 60000) {
    if (ip && (await companionIsStable(ip))) {
      log(`FPGA-Companion is running at ${ip}.`);
      return true;
    }

    if (ip) {
      if (await resumeCompanionOverWifi(ip, serialPort ? 30000 : timeoutMs)) return true;
      if (!serialPort) return false;
      log("Resuming over WiFi did not work; trying over USB…");
    }

    if (!serialPort) return false;
    log("Restarting into FPGA-Companion over USB…");
    await bootCompanionViaUsb();
    if (!ip) return true;
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (await companionIsStable(ip)) {
        log(`FPGA-Companion is running at ${ip}.`);
        return true;
      }
      await sleep(1000);
    }
    return false;
  }

  async function probeRole(ip, timeoutMs = 2000) {
    try {
      return identifyDeviceText(await fetchDeviceStatusText(ip, undefined, timeoutMs)).role;
    } catch {
      return null;
    }
  }

  async function waitForRoleOverWifi(ip, role, timeoutMs = 20000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if ((await probeRole(ip)) === role) return true;
      await sleep(500);
    }
    return false;
  }

  async function waitForUsbPort(previousPort, timeoutMs = 15000) {
    const started = Date.now();
    await sleep(500);
    while (Date.now() - started < timeoutMs) {
      if (serialPort && serialPort !== previousPort && !awaitingReconnect) return;
      if (await reacquireGrantedPort().catch(() => false)) {
        awaitingReconnect = false;
        return;
      }
      if (previousPort?.connected !== false) {
        try {
          await startSerialListener();
          awaitingReconnect = false;
          return;
        } catch {
          // Port is still re-enumerating.
        }
      }
      await sleep(500);
    }
    throw new Error("Timed out waiting for the board's USB port to come back.");
  }

  // FPGA-Companion v2+ no longer serves the flashing endpoints — only the
  // Papilio ESP Bootloader (factory partition) does. Hand off to the loader
  // first: over WiFi via the app's POST /goto-loader, otherwise over USB by
  // blanking otadata. Returns the IP to use for OTA, or null for USB serial.
  async function enterLoader(statusEl, preference = "auto") {
    if (preference !== "usb" && deviceIp) {
      const role = await probeRole(deviceIp, 3000);
      if (role === "loader") return deviceIp;
      try {
        setStatus(statusEl, "Switching the board to the Papilio ESP Bootloader over WiFi…");
        try {
          log(`goto-loader → HTTP ${await requestGotoLoader(deviceIp)}`);
        } catch (err) {
          // The app may reboot before its reply arrives.
          log(`goto-loader reply not received (${err.message}); waiting for the bootloader anyway.`);
        }
        if (await waitForRoleOverWifi(deviceIp, "loader")) {
          log(`Bootloader ready at ${deviceIp}.`);
          return deviceIp;
        }
        throw new Error("the bootloader did not come back over WiFi");
      } catch (err) {
        if (preference === "ota" || !serialPort) {
          throw new Error(`Could not switch to the bootloader over WiFi (${err.message}).`);
        }
        log(`WiFi handoff failed (${err.message}); falling back to USB.`);
      }
    }

    if (preference === "ota") throw new Error("OTA / WiFi was selected, but the device IP is not available.");
    if (!serialPort) throw new Error("Connect USB (Step 1) or set the board IP (Step 2) first.");

    setStatus(statusEl, "Switching the board to the Papilio ESP Bootloader over USB…");
    await closeSerialSession();
    const previousPort = serialPort;
    awaitingReconnect = true;
    await recoverIntoLoader(serialPort, { onLog: log });
    await waitForUsbPort(previousPort);
    await startSerialListenerWithRetry();
    if (deviceIp && preference !== "usb" && (await waitForRoleOverWifi(deviceIp, "loader", 10000))) {
      return deviceIp;
    }
    return null;
  }

  async function waitForNewIp(seqBefore, timeoutMs) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (ipSeq !== seqBefore) return true;
      await sleep(250);
    }
    return false;
  }

  function setDeviceIp(ip) {
    deviceIp = ip;
    saveBoardIp(ip); // so the Cores page already has it
    ipSeq += 1;
    els.deviceIp.textContent = ip;
    setStatus(els.statusWifi, `Board connected — IP ${ip}`, "ok");
    if (installAwaitingIp) setStatus(els.statusEsp32, `ESP32 flashed. Board connected — IP ${ip}`, "ok");
    updateFlashFpgaEnabled();
    updateA2600Enabled();
  }

  /* -------------------------------------------------------------------- */
  /* File pickers                                                          */
  /* -------------------------------------------------------------------- */

  els.esp32File.addEventListener("change", async () => {
    const file = els.esp32File.files[0];
    els.esp32FileLabel.textContent = file ? file.name : "Choose *-merged.bin…";
    esp32ImageType = file ? detectBinaryImageType(new Uint8Array(await file.arrayBuffer())) : null;
    if (file && esp32ImageType !== "esp32") setStatus(els.statusEsp32, "Selected file is not ESP32 firmware.", "error");
    updateFlashEsp32Enabled();
  });

  els.fpgaFile.addEventListener("change", async () => {
    const file = els.fpgaFile.files[0];
    els.fpgaFileLabel.textContent = file ? file.name : "Choose bitstream .fs or .bin…";
    fpgaImageType = null;
    if (file) {
      try {
        fpgaImageType = detectBinaryImageType(await readFpgaFile(file));
        if (fpgaImageType !== "fpga") setStatus(els.statusFpga, "Selected file is not a Gowin FPGA bitstream.", "error");
      } catch (err) {
        fpgaImageType = "unknown";
        setStatus(els.statusFpga, err.message, "error");
      }
    }
    updateFlashFpgaEnabled();
  });

  els.fpgaTarget.addEventListener("change", updateFlashFpgaEnabled);

  function updateFlashEsp32Enabled() {
    const hasFirmware = Boolean(bundledFirmware) || (Boolean(els.esp32File.files[0]) && esp32ImageType === "esp32");
    // Only disabled while there is nothing to flash; with no USB connection yet,
    // clicking it asks for the port first (see the click handler).
    els.btnFlashEsp32.disabled = !hasFirmware;
  }

  function updateFlashFpgaEnabled() {
    const isRecovery = els.fpgaTarget.value === "/fpga-recover";
    const hasTransport = Boolean(deviceIp || serialPort);
    const hasFile = isRecovery ? Boolean(deviceIp) : Boolean(els.fpgaFile.files[0]) && fpgaImageType === "fpga";
    els.btnFlashFpga.disabled = !(hasTransport && hasFile);
  }

  function updateA2600Enabled() {
    const hasTransport = Boolean(deviceIp || serialPort);
    if (els.btnFlashA2600) els.btnFlashA2600.disabled = !(hasTransport && bundledA2600Core);
    if (els.btnLoadRom) els.btnLoadRom.disabled = !(deviceIp && bundledA2600Rom);
    updateSystemRomsEnabled();
  }

  // The firmware streams the uploaded bytes verbatim to flash or JTAG SRAM,
  // so a Gowin .fs (ASCII '0'/'1' text) is packed into .bin bytes here first.
  async function readFpgaFile(file) {
    return normalizeFpgaImage(new Uint8Array(await file.arrayBuffer()));
  }

  function validateFpgaFileTarget(file, target) {
    if (!file || target === "/fpga-recover") return null;
    if (!isFpgaBitstreamFilename(file.name)) {
      return "Choose a Gowin bitstream: a .fs file or a .bin (\"Binary File\") export.";
    }
    return null;
  }

  /* -------------------------------------------------------------------- */
  /* Step 1 — Connect + flash ESP32 firmware                                */
  /* -------------------------------------------------------------------- */

  els.btnConnect.addEventListener("click", async () => {
    try {
      serialPort = await navigator.serial.requestPort();
      reader = new SerialLineReader(serialPort);
      wireReaderEvents();
      log("Serial port selected.");
      setStatus(
        els.statusEsp32,
        bundledFirmware ? "USB connected. Ready to flash." : "USB connected. Choose a firmware file, then flash.",
        "ok"
      );
      updateFlashEsp32Enabled();
    } catch (err) {
      log(`Connect failed: ${err.message}`);
      setStatus(els.statusEsp32, `Connect failed: ${err.message}`, "error");
    }
  });

  els.btnFlashEsp32.addEventListener("click", async () => {
    const customFile = els.esp32File.files[0];
    if (!(customFile || bundledFirmware)) return;

    // Optional WiFi: written into the image so ONE USB session installs the
    // firmware and the WiFi settings, with a single reset at the end.
    const installSsid = els.installSsid.value.trim();
    const installPass = els.installPass.value;
    if (
      installSsid &&
      (new TextEncoder().encode(installSsid).length > 32 || new TextEncoder().encode(installPass).length > 63)
    ) {
      setStatus(els.statusEsp32, "WiFi name must be at most 32 bytes and password at most 63.", "error");
      return;
    }

    // No need to click Connect USB first: ask for the port now if we don't have one.
    if (!serialPort) {
      try {
        serialPort = await navigator.serial.requestPort();
        reader = new SerialLineReader(serialPort);
        wireReaderEvents();
        log("Serial port selected.");
      } catch (err) {
        log(`Connect failed: ${err.message}`);
        setStatus(els.statusEsp32, `Connect failed: ${err.message}`, "error");
        return;
      }
    }

    els.btnFlashEsp32.disabled = true;
    els.btnConnect.disabled = true;
    els.progressEsp32.hidden = false;
    setStatus(els.statusEsp32, customFile ? "Connecting to ESP32…" : `Downloading bundled firmware ${bundledFirmware.version}…`);

    try {
      let data;
      if (customFile) {
        data = new Uint8Array(await customFile.arrayBuffer());
        if (detectBinaryImageType(data) !== "esp32") {
          setStatus(els.statusEsp32, "Selected file is not ESP32 firmware.", "error");
          return;
        }
      } else {
        const resp = await fetch(
          `firmware/${bundledFirmware.fileName}?v=${encodeURIComponent(assetVersion)}`
        );
        if (!resp.ok) throw new Error(`Firmware download failed (HTTP ${resp.status})`);
        data = new Uint8Array(await resp.arrayBuffer());
        setStatus(els.statusEsp32, "Connecting to ESP32…");
      }
      // esptool-js must own the Web Serial port exclusively while flashing.
      // A log reader left open here causes the browser's "port is already open"
      // error before esptool can enter the ROM bootloader.
      const seeded = seedBootSelectionInMergedImage(data);
      if (seeded) {
        data = seeded;
        log("Seeded otadata (boot FPGA-Companion in ota_0) and loader last_slot=0 into the image.");
      }
      if (installSsid) {
        data = provisionMergedImage(data, { ssid: installSsid, password: installPass });
        log("Added your WiFi settings to the image; they are written in the same USB session.");
      }
      await closeSerialSession();
      await flashEsp32(serialPort, data, {
        onLog: log,
        onProgress: (written, total) => {
          const pct = Math.round((written / total) * 100);
          els.progressEsp32.querySelector(".progress-bar").style.width = `${pct}%`;
        },
      });

      const previousPort = serialPort;
      await closeSerialSession();
      // The watchdog reset re-enumerates USB; wait for the board's port to come back.
      awaitingReconnect = true;
      log("ESP32 write complete; USB serial port closed.");
      // Never leave the buttons greyed out after a finished install (it used to
      // need a page reload).
      els.btnConnect.disabled = false;
      updateFlashEsp32Enabled();
      if (!installSsid) {
        setStatus(
          els.statusEsp32,
          "ESP32 flashed. The board is restarting into FPGA-Companion. No WiFi was set; add it under Advanced tools if you want Steps 2 and 3.",
          "ok"
        );
      } else {
        setStatus(els.statusEsp32, "ESP32 flashed with your WiFi settings. The board is restarting and joining WiFi…", "ok");
        const ipSeqBefore = ipSeq;
        installAwaitingIp = true;
        try {
          await waitForUsbPort(previousPort);
          await startSerialListenerWithRetry();
          if (!(await waitForNewIp(ipSeqBefore, 30000))) {
            setStatus(
              els.statusEsp32,
              "ESP32 flashed and WiFi saved, but the board hasn't reported an IP yet. Check the WiFi name and password (2.4 GHz only), then use Find My IP under Advanced tools.",
              "error"
            );
          }
        } catch (err) {
          log(`Listening for the board's IP failed: ${err.message}`);
          setStatus(
            els.statusEsp32,
            `ESP32 flashed and WiFi saved, but the page lost the USB connection (${err.message}). Use Find My IP under Advanced tools.`,
            "error"
          );
        } finally {
          installAwaitingIp = false;
        }
      }
    } catch (err) {
      log(`Flash failed: ${err.message}`);
      setStatus(els.statusEsp32, `Flash failed: ${err.message}`, "error");
      els.btnConnect.disabled = false;
      updateFlashEsp32Enabled();
    } finally {
      els.btnConnect.disabled = false;
      updateFlashEsp32Enabled();
    }
  });

  /* -------------------------------------------------------------------- */
  /* Advanced — Send WiFi credentials over serial (add or change WiFi later) */
  /* -------------------------------------------------------------------- */

  els.btnSendWifi.addEventListener("click", async () => {
    const ssid = els.wifiSsid.value.trim();
    const pass = els.wifiPass.value;
    if (!ssid) {
      setStatus(els.statusWifi, "Enter a WiFi network name first.", "error");
      return;
    }
    if (new TextEncoder().encode(ssid).length > 32 || new TextEncoder().encode(pass).length > 63) {
      setStatus(els.statusWifi, "WiFi name must be at most 32 bytes and password at most 63.", "error");
      return;
    }

    els.btnSendWifi.disabled = true;
    try {
      // Neither firmware listens for serial WiFi commands, so write the
      // settings (and the boot selection for FPGA-Companion) into flash.
      if (!serialPort) {
        adoptPort(await navigator.serial.requestPort());
        log("Serial port selected.");
        updateFlashFpgaEnabled();
        updateA2600Enabled();
      }
      // A port from before the Step 1 reset can't be reopened; swap in the re-enumerated one.
      if (!reader?.isRunning) await startSerialListenerWithRetry(10, 750);
      await closeSerialSession();
      const previousPort = serialPort;
      const ipSeqBefore = ipSeq;
      setStatus(els.statusWifi, "Writing WiFi settings to the board…");
      await provisionBoardOverUsb(serialPort, { ssid, password: pass, onLog: log });
      awaitingReconnect = true;
      setStatus(els.statusWifi, "Settings saved. Board is restarting into FPGA-Companion and joining WiFi…");
      await waitForUsbPort(previousPort);
      await startSerialListenerWithRetry();
      if (!(await waitForNewIp(ipSeqBefore, 30000))) {
        setStatus(
          els.statusWifi,
          "Settings saved, but the board hasn't reported an IP yet. Check the WiFi name/password (2.4 GHz only), or click Find My IP.",
          "error"
        );
      }
    } catch (err) {
      log(`Send WiFi credentials failed: ${err.message}`);
      setStatus(
        els.statusWifi,
        `Send failed: ${err.message} Check the USB connection and try Send to Board again.`,
        "error"
      );
    } finally {
      els.btnSendWifi.disabled = false;
    }
  });

  els.btnUseManualIp.addEventListener("click", () => {
    const ip = els.deviceIpManual.value.trim();
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
      setStatus(els.statusWifi, "Enter a valid IP address (e.g. 192.168.1.42).", "error");
      return;
    }
    setDeviceIp(ip);
    setStatus(els.statusWifi, `Using manually entered IP ${ip}.`, "ok");
    updateA2600Enabled();
  });

  // Two clicks, not one: the port picker only lists devices the OS has
  // already enumerated. The first click tells the user to plug in/power the
  // board; the second (a fresh user gesture, required for requestPort())
  // opens the picker.
  let findIpArmed = false;

  els.btnFindIp.addEventListener("click", async () => {
    if (!findIpArmed) {
      findIpArmed = true;
      els.btnFindIp.textContent = "Now click again to select the port…";
      setStatus(els.statusWifi, "Plug your board into USB now (or press RESET if it's already plugged in), then click the button again.");
      return;
    }

    try {
      const picked = await navigator.serial.requestPort();
      await closeSerialSession();
      adoptPort(picked);
      log("Serial port selected.");
      await startSerialListener();
      setStatus(els.statusWifi, "Listening on USB — press the RESET button on your board to see its IP.");
      updateA2600Enabled();
    } catch (err) {
      log(`Find IP failed: ${err.message}`);
      setStatus(els.statusWifi, `Find IP failed: ${err.message}`, "error");
    } finally {
      findIpArmed = false;
      els.btnFindIp.textContent = "Find My IP";
    }
  });

  /* -------------------------------------------------------------------- */
  /* Step 3 — Flash FPGA bitstream: WiFi OTA first, USB serial fallback      */
  /* -------------------------------------------------------------------- */

  // Restart the board over USB (watchdog reset). Useful when the board was left
  // idle in programming mode, or to make it re-print its IP.
  els.btnResetUsb.addEventListener("click", async () => {
    els.btnResetUsb.disabled = true;
    try {
      if (!serialPort) {
        serialPort = await navigator.serial.requestPort();
        reader = new SerialLineReader(serialPort);
        wireReaderEvents();
        log("Serial port selected.");
      }
      await closeSerialSession();
      const previousPort = serialPort;
      awaitingReconnect = true;
      setStatus(els.statusTools, "Restarting the board…");
      await resetEsp32ForIp(serialPort, log);
      await waitForUsbPort(previousPort);
      await startSerialListenerWithRetry();
      setStatus(els.statusTools, "Board restarted. If it has WiFi, its IP appears under Device IP.", "ok");
    } catch (err) {
      awaitingReconnect = false;
      log(`Restart failed: ${err.message}`);
      setStatus(
        els.statusTools,
        `Restart failed: ${err.message} If the board will not respond, unplug the USB cable and plug it back in (hold BOOT while plugging in for the most reliable start).`,
        "error"
      );
    } finally {
      els.btnResetUsb.disabled = false;
    }
  });

  function updateFpgaProgress(loaded, total) {
    const pct = total ? Math.round((loaded / total) * 100) : 0;
    els.progressFpga.querySelector(".progress-bar").style.width = `${pct}%`;
  }

  function updateRomProgress(loaded, total) {
    const bar = (els.progressRom || els.progressFpga).querySelector(".progress-bar");
    bar.style.width = `${total ? Math.round((loaded / total) * 100) : 0}%`;
  }

  els.btnFlashFpga.addEventListener("click", async () => {
    const target = els.fpgaTarget.value;
    const file = els.fpgaFile.files[0];
    const isRecovery = target === "/fpga-recover";
    if (!isRecovery && !file) return;

    const mismatchError = validateFpgaFileTarget(file, target);
    if (mismatchError) {
      setStatus(els.statusFpga, mismatchError, "error");
      return;
    }
    if (isRecovery && !deviceIp) {
      setStatus(els.statusFpga, "Recovery requires a known device IP — use Find My IP or send WiFi credentials first.", "error");
      return;
    }

    els.btnFlashFpga.disabled = true;
    els.progressFpga.hidden = false;
    updateFpgaProgress(0, 1);
    setStatus(els.statusFpga, "Uploading to board…");

    try {
      const body = isRecovery ? new Uint8Array(0) : await readFpgaFile(file);
      if (!isRecovery && detectBinaryImageType(body) !== "fpga") {
        setStatus(els.statusFpga, "Selected file is not a Gowin FPGA bitstream.", "error");
        return;
      }
      setStatus(els.statusFpga, "Preparing the board…");
      const ip = await enterLoader(els.statusFpga, transportPreference);
      let usedPath;
      if (ip) {
        setStatus(els.statusFpga, "Uploading to board over WiFi…");
        log(await flashFpgaOta(otaPoster, ip, target, body, updateFpgaProgress));
        await resumeAppAfterFpga(ip);
        usedPath = "network";
      } else {
        if (isRecovery) throw new Error("Recovery requires a working network/IP path — no USB serial equivalent yet.");
        const serialTarget = SERIAL_FPGA_TARGET[target];
        if (!serialTarget) throw new Error("This target has no USB serial equivalent yet — use WiFi OTA.");
        setStatus(els.statusFpga, "Flashing over USB serial (slower than WiFi)…");
        await flashFpgaOverSerial(serialPort, reader, serialTarget, body, updateFpgaProgress);
        await resumeAppAfterFpga();
        log("FPGA write complete; user app resume requested.");
        usedPath = "serial";
      }
      setStatus(
        els.statusFpga,
        usedPath === "network" ? "FPGA programmed successfully via network." : "FPGA programmed successfully via USB serial.",
        "ok"
      );
    } catch (err) {
      log(`FPGA flash failed: ${err.message}`);
      setStatus(els.statusFpga, `Flash failed: ${err.message}`, "error");
    } finally {
      els.btnFlashFpga.disabled = false;
    }
  });

  async function fetchBundledArtifact(artifact) {
    const response = await fetch(`firmware/${artifact.fileName}?v=${encodeURIComponent(assetVersion)}`);
    if (!response.ok) throw new Error(`Download failed (HTTP ${response.status})`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async function flashBundledA2600() {
    els.btnFlashA2600.disabled = true;
    els.progressFpga.hidden = false;
    updateFpgaProgress(0, 1);
    setStatus(els.statusA2600, `Downloading A2600 core ${bundledA2600Core.release}…`);
    try {
      const data = await fetchBundledArtifact(bundledA2600Core);
      if (detectBinaryImageType(data) !== "fpga") throw new Error("The bundled A2600 file is not a Gowin FPGA bitstream.");
      const ip = await enterLoader(els.statusA2600);
      setStatus(els.statusA2600, `Writing A2600 core ${bundledA2600Core.release}…`);
      if (ip) {
        log(await flashFpgaOta(otaPoster, ip, "/fpga-update", data.buffer, updateFpgaProgress));
      } else {
        await flashFpgaOverSerial(serialPort, reader, SERIAL_FPGA_TARGET["/fpga-update"], data, updateFpgaProgress);
      }
      setStatus(els.statusA2600, "Core written — restarting FPGA-Companion…");
      if (!(await returnToCompanion(ip))) {
        throw new Error(`the core was written, but the board did not return to FPGA-Companion${ip ? ` at ${ip}` : ""}. Step 4 will retry the switch.`);
      }
      setStatus(els.statusA2600, `A2600 core programmed successfully via ${ip ? "WiFi" : "USB"}.`, "ok");
    } catch (err) {
      log(`A2600 core flash failed: ${err.message}`);
      setStatus(els.statusA2600, `A2600 core flash failed: ${err.message}`, "error");
    } finally {
      updateA2600Enabled();
    }
  }

  async function loadBundledRom() {
    els.btnLoadRom.disabled = true;
    if (els.progressRom) els.progressRom.hidden = false;
    setStatus(els.statusRom, "Downloading the Papilio Splash demo ROM…");
    try {
      const data = await fetchBundledArtifact(bundledA2600Rom);
      // /rom-load lives in FPGA-Companion, not the bootloader — always make
      // sure the board is back in the user app first.
      setStatus(els.statusRom, "Making sure the board is running FPGA-Companion…");
      if (!(await returnToCompanion(deviceIp))) {
        throw new Error(`FPGA-Companion did not answer at ${deviceIp}. Check the board is on WiFi, then retry.`);
      }
      setStatus(els.statusRom, "Uploading the Papilio Splash demo ROM…");
      // The A2600 core auto-loads the splash from the SD-card root under the
      // manifest's file name (a2600crt.bin), so upload it unchanged.
      const responseText = await uploadRomOta(otaPoster, deviceIp, bundledA2600Rom.fileName, data.buffer, updateRomProgress, OTA_PORT, { location: "root" });
      log(responseText);
      const savedPath = responseText.match(/->\s+([^\r\n]+)/)?.[1]?.trim();
      const savedPathParts = (savedPath || "").split("/").filter(Boolean);
      const savedAtRoot = savedPathParts[savedPathParts.length - 1] === bundledA2600Rom.fileName &&
        (savedPathParts.length === 1 || (savedPathParts.length === 2 && savedPathParts[0] === "sd"));
      if (!savedAtRoot) {
        throw new Error("This FPGA-Companion firmware did not save the ROM to the SD-card root. Update FPGA-Companion to a version that supports root uploads, then retry.");
      }
      setStatus(els.statusRom, "Papilio Splash ROM saved to the SD-card root and inserted. It will load again after reboot. A FAT-formatted SD card is required.", "ok");
    } catch (err) {
      log(`ROM upload failed: ${err.message}`);
      const hint = /HTTP 5\d\d|f_open|SD/i.test(err.message) ? " Make sure a FAT-formatted microSD card is inserted in the board." : "";
      setStatus(els.statusRom, `ROM upload failed: ${err.message}.${hint}`, "error");
    } finally {
      updateA2600Enabled();
    }
  }


  // ---- Optional: system ROMs into the SPI flash (Kickstart, TOS, Mac ROM, 1541 DOS) ----
  // One card per slot from SYSTEM_ROM_SLOTS. A file is checked in the browser, then the
  // board is switched to the resident loader and the file is written with /fpga-flash-write
  // (4 KB aligned, CRC-verified and read back by the loader). Game ROMs go to the SD card.
  const sysRomSlotsEl = doc.getElementById("system-rom-slots");
  const sysRomStatusEl = doc.getElementById("status-system-roms");

  function renderSystemRoms() {
    if (!sysRomSlotsEl) return;
    let group = null;
    let box = null;
    for (const slot of SYSTEM_ROM_SLOTS) {
      if (slot.group !== group) {
        group = slot.group;
        box = doc.createElement("div");
        box.className = "flash-subgroup";
        const h = doc.createElement("h3");
        h.textContent = group;
        box.appendChild(h);
        sysRomSlotsEl.appendChild(box);
      }
      const row = doc.createElement("div");
      row.className = "flash-row";
      const label = doc.createElement("label");
      label.textContent = `${slot.label} \u2014 `;
      label.title = slot.help;
      const input = doc.createElement("input");
      input.type = "file";
      input.id = `sysrom-file-${slot.id}`;
      const button = doc.createElement("button");
      button.className = "btn btn-primary";
      button.id = `sysrom-btn-${slot.id}`;
      button.textContent = "Install";
      button.disabled = true;
      const hint = doc.createElement("span");
      hint.className = "flash-hint";
      hint.textContent = ` ${slot.help} (flash 0x${slot.addr.toString(16).toUpperCase()})`;
      const status = doc.createElement("p");
      status.className = "flash-status";
      status.id = `sysrom-status-${slot.id}`;
      const progress = doc.createElement("div");
      progress.className = "progress";
      progress.hidden = true;
      progress.innerHTML = '<div class="progress-bar" style="width:0%"></div>';
      row.append(label, input, button, hint);
      box.append(row, progress, status);
      const entry = { slot, input, button, status, progress, bytes: null };
      sysRomRows.set(slot.id, entry);
      input.addEventListener("change", () => onSystemRomChosen(entry));
      button.addEventListener("click", () => installSystemRom(entry));
    }
  }

  async function onSystemRomChosen(entry) {
    entry.bytes = null;
    entry.button.disabled = true;
    const file = entry.input.files?.[0];
    if (!file) { setStatus(entry.status, ""); return; }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const check = checkSystemRom(entry.slot, bytes);
      if (!check.ok) { setStatus(entry.status, check.errors.join(" "), "error"); return; }
      entry.bytes = check;
      const note = loaderCanWrite(entry.slot.addr) ? "" : " This slot is below 0x200000: it needs a Papilio ESP Bootloader newer than v0.1.4 (the current one refuses writes there).";
      setStatus(entry.status, `${file.name}: ${bytes.length / 1024} KB, checks passed.${note}`, loaderCanWrite(entry.slot.addr) ? "ok" : undefined);
      updateSystemRomsEnabled();
    } catch (err) {
      setStatus(entry.status, `Could not read the file: ${err.message}`, "error");
    }
  }

  function updateSystemRomsEnabled() {
    if (typeof updateFolderInstallEnabled === "function") updateFolderInstallEnabled();
    for (const entry of sysRomRows.values()) entry.button.disabled = !(entry.bytes && deviceIp);
  }

  async function installSystemRom(entry) {
    if (!entry.bytes) return;
    const { slot } = entry;
    if (!window.confirm(`Install into the "${slot.label}" slot (flash 0x${slot.addr.toString(16).toUpperCase()})? This replaces whatever is stored there. Other slots and the core are not touched.`)) return;
    for (const e of sysRomRows.values()) e.button.disabled = true;
    entry.progress.hidden = false;
    try {
      const ip = await enterLoader(entry.status, "ota");
      const writes = entry.bytes.writes;
      for (let i = 0; i < writes.length; i++) {
        const w = writes[i];
        setStatus(entry.status, `Writing ${slot.label} to 0x${w.addr.toString(16).toUpperCase()}${writes.length > 1 ? ` (${i + 1}/${writes.length})` : ""}\u2026`);
        const text = await writeFlashOta(otaPoster, ip, w.addr, w.data, (loaded, total) => {
          const bar = entry.progress.querySelector(".progress-bar");
          if (bar && total) bar.style.width = `${Math.round((100 * loaded) / total)}%`;
        }, { reset: i === writes.length - 1 });
        log(text);
      }
      setStatus(entry.status, `${slot.label} written and verified by the board. Restarting FPGA-Companion\u2026`);
      if (!(await returnToCompanion(ip))) {
        throw new Error("the ROM was written, but the board did not come back to FPGA-Companion. Press RESET on the board.");
      }
      setStatus(entry.status, `${slot.label} installed.`, "ok");
    } catch (err) {
      log(`System ROM install failed: ${err.message}`);
      const hint = /HTTP 4\d\d/.test(err.message) ? " The board's bootloader may be too old for this slot or address; see the note next to the file." : "";
      setStatus(entry.status, `Install failed: ${err.message}.${hint}`, "error");
    } finally {
      entry.progress.hidden = true;
      updateSystemRomsEnabled();
    }
  }

  renderSystemRoms();

  // ---- Point at a ROM folder: find the system ROMs by content and install the ticked ones ----
  const planEl = doc.getElementById("sysrom-plan");
  const scanStatusEl = doc.getElementById("status-sysrom-scan");
  let folderPlan = null;
  let lastFlashCheck = null; // result of "Check what's on the board"
  const planChecks = new Map(); // slot id -> checkbox

  const wantEl = doc.getElementById("sysrom-want");
  if (wantEl) {
    // One small heading per core, then a two-column table: ROM name, what to look for.
    const groups = new Map();
    for (const slot of SYSTEM_ROM_SLOTS) {
      if (!groups.has(slot.group)) groups.set(slot.group, []);
      groups.get(slot.group).push(slot);
    }
    for (const [group, slots] of groups) {
      const heading = doc.createElement("h4");
      heading.className = "sysrom-group";
      heading.textContent = group;
      wantEl.appendChild(heading);
      const table = doc.createElement("table");
      table.className = "flash-table";
      for (const slot of slots) {
        const tr = doc.createElement("tr");
        for (const text of [slot.label, slot.want]) {
          const td = doc.createElement("td");
          td.textContent = text;
          tr.appendChild(td);
        }
        table.appendChild(tr);
      }
      wantEl.appendChild(table);
    }
  }

  // Recursively list the files of a directory handle (File System Access API). Only files of a
  // size a system ROM can have are read.
  async function scanDirectoryHandle(dirHandle, prefix, out, state, depth = 0) {
    for await (const [name, handle] of dirHandle.entries()) {
      if (state.count++ > 5000) throw new Error("That folder has too many files (more than 5000). Choose a smaller folder.");
      if (handle.kind === "directory") {
        if (depth < 4) await scanDirectoryHandle(handle, `${prefix}${name}/`, out, state, depth + 1);
      } else {
        const file = await handle.getFile();
        if (CANDIDATE_SIZES.has(file.size)) out.push({ path: `${prefix}${name}`, data: new Uint8Array(await file.arrayBuffer()) });
      }
    }
  }

  async function scanFileList(fileList) {
    const out = [];
    if (fileList.length > 5000) throw new Error("That folder has too many files (more than 5000). Choose a smaller folder.");
    for (const file of fileList) {
      if (CANDIDATE_SIZES.has(file.size)) out.push({ path: file.webkitRelativePath || file.name, data: new Uint8Array(await file.arrayBuffer()) });
    }
    return out;
  }

  function showFolderPlan(plan) {
    folderPlan = plan;
    planChecks.clear();
    planEl.textContent = "";
    if (!plan.assignments.length) {
      setStatus(scanStatusEl, "No usable BIOS / system ROMs were found in that folder. See \u201cWhich files do I need?\u201d below.", "error");
    } else {
      setStatus(scanStatusEl, `Found ${plan.assignments.length} of ${SYSTEM_ROM_SLOTS.length} BIOS / system ROMs. Tick the ones to install.`, "ok");
    }
    const table = doc.createElement("table");
    table.className = "flash-table";
    for (const a of plan.assignments) {
      const tr = doc.createElement("tr");
      const tdCheck = doc.createElement("td");
      const cb = doc.createElement("input");
      cb.type = "checkbox";
      const writable = loaderCanWrite(a.slot.addr);
      const onBoard = !!lastFlashCheck && writesAlreadyInFlash(a.check.writes, lastFlashCheck);
      cb.checked = a.identity.confidence !== "guess" && writable && !onBoard;
      cb.addEventListener("change", updateFolderInstallEnabled);
      tdCheck.appendChild(cb);
      planChecks.set(a.slot.id, cb);
      const notes = [a.identity.label];
      if (a.identity.confidence !== "certain") notes.push(a.identity.confidence === "likely" ? "likely match" : "guess: check the name");
      if (a.identity.note) notes.push(a.identity.note);
      if (onBoard) notes.push("already on the board");
      if (a.alsoFound.length) notes.push(`also found: ${a.alsoFound.join(", ")}`);
      if (!writable) notes.push("needs a newer Papilio ESP Bootloader (it refuses writes below 0x200000)");
      for (const text of [a.slot.label, a.file.path, notes.join(" \u2014 ")]) {
        const td = doc.createElement("td");
        td.textContent = text;
        tr.appendChild(td);
      }
      tr.insertBefore(tdCheck, tr.firstChild);
      table.appendChild(tr);
    }
    planEl.appendChild(table);
    const extras = [];
    if (plan.notUsed.length) extras.push(`Not used: ${plan.notUsed.map((n) => `${n.path} (${n.reason})`).join("; ")}`);
    if (plan.missing.length) extras.push(`Nothing found for: ${plan.missing.map((m) => m.label).join(", ")}`);
    for (const text of extras) {
      const p = doc.createElement("p");
      p.className = "flash-hint";
      p.textContent = text;
      planEl.appendChild(p);
    }
    if (plan.assignments.length) {
      const btn = doc.createElement("button");
      btn.className = "btn btn-primary";
      btn.id = "btn-sysrom-install-selected";
      btn.addEventListener("click", installFolderSelection);
      planEl.appendChild(btn);
      const progress = doc.createElement("div");
      progress.className = "progress";
      progress.id = "progress-sysrom-folder";
      progress.hidden = true;
      progress.innerHTML = '<div class="progress-bar" style="width:0%"></div>';
      planEl.appendChild(progress);
      updateFolderInstallEnabled();
    }
    renderFlashCheck();
  }

  function selectedAssignments() {
    if (!folderPlan) return [];
    return folderPlan.assignments.filter((a) => planChecks.get(a.slot.id)?.checked);
  }

  function updateFolderInstallEnabled() {
    const btn = doc.getElementById("btn-sysrom-install-selected");
    if (!btn) return;
    const n = selectedAssignments().length;
    btn.textContent = `Install ${n} selected ROM${n === 1 ? "" : "s"}`;
    btn.disabled = !(n && deviceIp);
    btn.title = deviceIp ? "" : "Needs the board's WiFi IP (Step 1 or Advanced tools).";
  }

  async function runFolderScan(scanner) {
    setStatus(scanStatusEl, "Reading the folder\u2026");
    planEl.textContent = "";
    try {
      showFolderPlan(planRomFolder(await scanner()));
    } catch (err) {
      if (err?.name === "AbortError") { setStatus(scanStatusEl, ""); return; }
      log(`ROM folder scan failed: ${err.message}`);
      setStatus(scanStatusEl, `Could not read the folder: ${err.message}`, "error");
    }
  }

  const folderBtn = doc.getElementById("btn-sysrom-folder");
  const folderInput = doc.getElementById("sysrom-folder-input");
  folderBtn?.addEventListener("click", () => {
    if (typeof window.showDirectoryPicker === "function") {
      runFolderScan(async () => {
        const dir = await window.showDirectoryPicker({ mode: "read" });
        const out = [];
        await scanDirectoryHandle(dir, `${dir.name}/`, out, { count: 0 });
        return out;
      });
    } else {
      folderInput?.click();
    }
  });
  folderInput?.addEventListener("change", () => {
    if (folderInput.files?.length) runFolderScan(() => scanFileList(folderInput.files));
  });

  async function installFolderSelection() {
    const chosen = selectedAssignments();
    if (!chosen.length || !deviceIp) return;
    const names = chosen.map((a) => `${a.slot.label} (flash 0x${a.slot.addr.toString(16).toUpperCase()})`).join("\n");
    if (!window.confirm(`Install these ROMs? Each replaces whatever is in its slot. Other slots and the core are not touched.\n\n${names}`)) return;
    const btn = doc.getElementById("btn-sysrom-install-selected");
    const progress = doc.getElementById("progress-sysrom-folder");
    if (btn) btn.disabled = true;
    if (progress) progress.hidden = false;
    const writes = chosen.flatMap((a) => a.check.writes.map((w) => ({ label: a.slot.label, ...w })));
    try {
      const ip = await enterLoader(scanStatusEl, "ota");
      for (let i = 0; i < writes.length; i++) {
        const w = writes[i];
        setStatus(scanStatusEl, `Writing ${w.label} to 0x${w.addr.toString(16).toUpperCase()} (${i + 1}/${writes.length})\u2026`);
        log(await writeFlashOta(otaPoster, ip, w.addr, w.data, (loaded, total) => {
          const bar = progress?.querySelector(".progress-bar");
          if (bar && total) bar.style.width = `${Math.round((100 * loaded) / total)}%`;
        }, { reset: i === writes.length - 1 }));
      }
      setStatus(scanStatusEl, "ROMs written and verified by the board. Restarting FPGA-Companion\u2026");
      if (!(await returnToCompanion(ip))) {
        throw new Error("the ROMs were written, but the board did not come back to FPGA-Companion. Press RESET on the board.");
      }
      setStatus(scanStatusEl, `Installed ${chosen.length} system ROM${chosen.length === 1 ? "" : "s"}: ${chosen.map((a) => a.slot.label).join(", ")}.`, "ok");
    } catch (err) {
      log(`System ROM install failed: ${err.message}`);
      const hint = /HTTP 4\d\d/.test(err.message) ? " The board's bootloader may be too old for one of these addresses." : "";
      setStatus(scanStatusEl, `Install failed: ${err.message}.${hint}`, "error");
    } finally {
      if (progress) progress.hidden = true;
      updateFolderInstallEnabled();
    }
  }


  // ---- Check what's on the board: read every BIOS slot back from flash and say what's missing ----
  // Read-only. The board is switched to the resident loader (the running core stops), the slots
  // are read with /fpga-flash-read with the SPI bridge loaded once, then one last tiny read
  // cold-boots the FPGA and FPGA-Companion is brought back, as after an install.
  const checkBtn = doc.getElementById("btn-sysrom-check");
  const checkStatusEl = doc.getElementById("status-sysrom-check");
  const checkResultEl = doc.getElementById("sysrom-check-result");
  const checkProgress = doc.getElementById("progress-sysrom-check");

  const STATUS_WORDS = {
    installed: "Installed",
    empty: "Missing",
    wrong: "Wrong ROM",
    damaged: "Damaged",
    present: "Something installed",
    unreadable: "Can't check",
  };

  function renderFlashCheck() {
    if (!checkResultEl || !lastFlashCheck) return;
    checkResultEl.textContent = "";
    const assignments = new Map((folderPlan?.assignments ?? []).map((a) => [a.slot.id, a]));
    let group = null;
    let table = null;
    for (const state of lastFlashCheck.slots) {
      if (state.slot.group !== group) {
        group = state.slot.group;
        const heading = doc.createElement("h4");
        heading.className = "sysrom-group";
        heading.textContent = group;
        checkResultEl.appendChild(heading);
        table = doc.createElement("table");
        table.className = "flash-table";
        checkResultEl.appendChild(table);
      }
      let { status, detail } = state;
      const a = assignments.get(state.slot.id);
      if (a && (status === "installed" || status === "present")) {
        if (writesAlreadyInFlash(a.check.writes, lastFlashCheck)) {
          detail = status === "present" ? `Same as ${a.file.path}` : `${state.detail}, same as ${a.file.path}`;
          status = "installed";
        } else {
          detail = `${status === "present" ? "Something installed" : state.detail}, different from ${a.file.path}`;
        }
      }
      const tr = doc.createElement("tr");
      const word = STATUS_WORDS[status] ?? status;
      const cells = [state.slot.label, word, detail];
      cells.forEach((text, i) => {
        const td = doc.createElement("td");
        td.textContent = text;
        if (i === 1) td.className = status === "installed" ? "sysrom-check-ok" : status === "unreadable" || status === "present" ? "sysrom-check-unknown" : "sysrom-check-missing";
        tr.appendChild(td);
      });
      table.appendChild(tr);
    }
  }

  async function runFlashCheck() {
    if (!deviceIp) {
      setStatus(checkStatusEl, "Needs the board's WiFi IP (Step 1 or Advanced tools).", "error");
      return;
    }
    if (checkBtn) checkBtn.disabled = true;
    if (checkProgress) checkProgress.hidden = false;
    let ip = null;
    let bridgeUsed = false;
    try {
      ip = await enterLoader(checkStatusEl, "ota");
      setStatus(checkStatusEl, "Reading the BIOS slots from the board's flash\u2026");
      const started = Date.now();
      const check = await checkFlashSlots((addr, len, { bridgeCurrent }) => {
        bridgeUsed = true;
        log(`Reading flash 0x${addr.toString(16).toUpperCase()} +${len / 1024} KB`);
        return readFlashOta(ip, addr, len, { bridgeCurrent, reset: false });
      }, undefined, (done, total) => {
        const bar = checkProgress?.querySelector(".progress-bar");
        if (bar && total) bar.style.width = `${Math.round((100 * done) / total)}%`;
      });
      log(`Flash check: read in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
      lastFlashCheck = check;
      if (folderPlan) showFolderPlan(folderPlan); else renderFlashCheck();
      const filled = check.slots.filter((s) => s.status === "installed").length;
      const missing = missingSlots(check);
      const unknown = check.slots.filter((s) => s.status === "unreadable" || s.status === "present").length;
      const parts = [`${filled} of ${check.slots.length} BIOS slots have the right ROM.`];
      if (missing.length) parts.push(`Missing or wrong: ${missing.map((s) => s.slot.label).join(", ")}.`);
      if (unknown) parts.push(`${unknown} could not be confirmed (see the table).`);
      setStatus(checkStatusEl, parts.join(" "), missing.length ? undefined : "ok");
    } catch (err) {
      log(`Flash check failed: ${err.message}`);
      setStatus(checkStatusEl, `Could not check the board: ${err.message}`, "error");
    } finally {
      if (ip && bridgeUsed) {
        // The reads left the SPI bridge in the FPGA (reset=0); this last one cold-boots the core from flash.
        try { await readFlashOta(ip, 0x200000, 1, { bridgeCurrent: true }); }
        catch (err) { log(`FPGA restart after the flash check: ${err.message}`); }
      }
      if (ip) {
        const kept = checkStatusEl?.textContent ?? "";
        if (!(await returnToCompanion(ip))) {
          setStatus(checkStatusEl, `${kept} The board did not come back to FPGA-Companion; press RESET on the board.`.trim(), "error");
        }
      }
      if (checkProgress) checkProgress.hidden = true;
      if (checkBtn) checkBtn.disabled = false;
    }
  }

  checkBtn?.addEventListener("click", runFlashCheck);

  els.btnFlashA2600?.addEventListener("click", flashBundledA2600);
  els.btnLoadRom?.addEventListener("click", loadBundledRom);
}
