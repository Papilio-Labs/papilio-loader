// cores-page.js — "Cores and games": one card per Retrocade system. Each
// card's main button loads a game; the page puts that system's core on the
// board first if it isn't running (after asking), checks its BIOS, then
// uploads the game to /roms/<core>/ on the SD card through FPGA-Companion.
// A file dropped anywhere on the page is matched to its system first.
//
// WiFi only: ROM uploads go through Companion's HTTP server, so the board's
// IP is needed. Game and BIOS files are read on this computer and sent only
// to the board.
import {
  CORE_CATALOG,
  OTA_PORT,
  arcadeGames,
  arcadeReleaseId,
  checkRunningCore,
  coreVersions,
  identifyArcadeZips,
  loadArcadeGame,
  matchRunningArcadeGame,
  readZip,
  listZipGames,
  extractZipGame,
  noGameInZipMessage,
  createBrowserXhrPoster,
  fetchDeviceStatusText,
  findCore,
  gameExtensions,
  identifyGame,
  installCoreOverWifi,
  loadGame,
  needsSystemChoice,
  parseCompanionFeatures,
  parseRunningCore,
  matchRunningCore,
  prepareCoreBitstream,
  romExistsOta,
  hideOsdOta,
  uploadRomOta,
  LoadGameStopped,
} from "@papilio-loader/flasher-core";
import { setStatus } from "./dom.js";
import { BOARD_IP_KEY, canFindIpOverUsb, findBoardIpOverUsb } from "./find-ip.js";

const IP_KEY = BOARD_IP_KEY;
const LAST_CORE_KEY = "papilio.cores.lastWritten";

function storageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
}
function lastWrittenFor(ip) {
  try { return JSON.parse(storageGet(LAST_CORE_KEY) || "{}")[ip]; } catch { return undefined; }
}
function rememberWritten(ip, coreId) {
  let map = {};
  try { map = JSON.parse(storageGet(LAST_CORE_KEY) || "{}"); } catch { /* reset */ }
  map[ip] = coreId;
  storageSet(LAST_CORE_KEY, JSON.stringify(map));
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/**
 * @param {object} [options]
 * @param {Document} [options.doc]
 * @param {string} [options.manifestUrl] where cores-manifest.json and the mirrored bitstreams live
 * @param {(url: string) => Promise<Uint8Array>} [options.fetchCoreFile] override for the desktop app
 */
export function initCoresPage(options = {}) {
  const doc = options.doc ?? document;
  const manifestUrl = options.manifestUrl ?? "../board-recovery/firmware/cores/cores-manifest.json";
  const baseUrl = manifestUrl.replace(/[^/]*$/, "");
  const poster = createBrowserXhrPoster();
  const els = {
    ip: doc.getElementById("board-ip"),
    check: doc.getElementById("btn-check-board"),
    findIp: doc.getElementById("btn-find-ip"),
    boardStatus: doc.getElementById("board-status"),
    cards: doc.getElementById("core-cards"),
    drop: doc.getElementById("drop-zone"),
    dropInput: doc.getElementById("drop-input"),
    dropStatus: doc.getElementById("drop-status"),
    choice: doc.getElementById("system-choice"),
    log: doc.getElementById("cores-log"),
  };

  let manifest = { cores: [] };
  let running = null; // CoreEntry or null
  let lastFound = null; // id of the core the last check found
  let busy = false;
  let findingIp = false;
  const cardEls = new Map();
  const chosen = new Map(); // core id -> id of the version chosen on its card (only for cores with more than one)

  const log = (line) => {
    if (!els.log) return;
    els.log.textContent += `${new Date().toLocaleTimeString()}  ${line}\n`;
    els.log.scrollTop = els.log.scrollHeight;
  };

  const releaseOf = (id) => manifest.cores.find((c) => c.id === id);
  const ip = () => els.ip.value.trim();
  /** The version of a core that its card is set to: the core itself unless another one was chosen. */
  const versionOf = (core) => coreVersions(core).find((v) => v.id === chosen.get(core.id)) ?? core;

  els.ip.value = storageGet(IP_KEY) || "";

  // ---------------------------------------------------------------- cards
  function renderCards() {
    els.cards.replaceChildren();
    for (const core of CORE_CATALOG.cores) {
      const rel = releaseOf(core.id);
      const card = doc.createElement("section");
      card.className = "flash-step core-card";
      card.dataset.core = core.id;

      const h = doc.createElement("h2");
      h.textContent = core.name;
      const meta = doc.createElement("p");
      meta.className = "flash-step-desc";
      const exts = gameExtensions(core).map((e) => `.${e}`).join(" ");
      const arcade = arcadeGames(core);
      if (arcade.length) {
        const ready = arcade.filter((g) => releaseOf(arcadeReleaseId(g))?.available);
        meta.textContent = `${ready.length} of ${arcade.length} games available: ${arcade.map((g) => g.name).join(", ")}. Drop the game's MAME zip (a set split over several zips: drop them all together; Galaga also needs namco51.zip and namco54.zip). The page builds /roms/arcade/<game>.rom and puts that game's core on the board first.`;
      } else {
        meta.textContent = `${rel?.available ? `Core ${rel.release}` : "Core not available yet"} · Games: ${exts}`;
      }

      // More than one version of this core (e.g. SDRAM or DDR3): a choice, with the default first.
      const versions = coreVersions(core);
      const versionRow = doc.createElement("div");
      const versionNote = doc.createElement("p");
      versionNote.className = "flash-step-desc";
      const versionSelect = doc.createElement("select");
      const showVersion = () => {
        const v = versionOf(core);
        const r = releaseOf(v.id);
        versionSelect.value = v.id;
        meta.textContent = `${r?.available ? `Core ${r.release}` : "Core not available yet"} · Games: ${exts}`;
        versionNote.textContent = v.variantNote ?? "";
        versionNote.hidden = !v.variantNote;
      };
      if (versions.length > 1) {
        versionRow.className = "flash-row";
        const label = doc.createElement("label");
        label.textContent = "Version ";
        for (const v of versions) {
          const o = doc.createElement("option");
          o.value = v.id;
          o.textContent = `${v.variantLabel ?? v.name}${releaseOf(v.id)?.available ? "" : " - not available yet"}`;
          versionSelect.append(o);
        }
        versionSelect.addEventListener("change", () => { chosen.set(core.id, versionSelect.value); showVersion(); updateButtons(); });
        label.append(versionSelect);
        versionRow.append(label);
        showVersion();
      }

      const bios = core.bios.filter((b) => b.required);
      const biosLine = doc.createElement("p");
      biosLine.className = "flash-step-desc";
      if (bios.length) {
        biosLine.textContent = `Needs your own BIOS: ${bios.map((b) => b.note ?? b.slot).join(" ")}`;
        if (bios.some((b) => b.store !== "sd")) {
          const a = doc.createElement("a");
          a.href = "../board-recovery/#step-system-roms";
          a.textContent = " Install BIOS files";
          biosLine.append(a);
        }
      }

      const state = doc.createElement("p");
      state.className = "flash-status";

      const row = doc.createElement("div");
      row.className = "flash-row";
      const pick = doc.createElement("label");
      pick.className = "btn btn-primary file-picker";
      const input = doc.createElement("input");
      input.type = "file";
      input.accept = [...gameExtensions(core).map((e) => `.${e}`), ".zip"].join(",");
      input.hidden = true;
      input.multiple = arcade.length > 0;
      pick.append(input, "Load a game");
      input.addEventListener("change", () => {
        const files = [...(input.files ?? [])];
        input.value = "";
        if (!files.length) return;
        if (arcade.length) runLoadArcade(files, state);
        else if (/\.zip$/i.test(files[0].name)) openZipGame(files[0], core, state, (f) => runLoad(versionOf(core), f, state));
        else runLoad(versionOf(core), files[0], state);
      });
      const install = doc.createElement("button");
      install.className = "btn btn-outline";
      install.textContent = "Switch to this system";
      install.addEventListener("click", () => runInstall(versionOf(core), state));
      install.hidden = arcade.length > 0; // each arcade game is its own core: loading a game switches to it
      row.append(pick, install);

      const license = doc.createElement("p");
      license.className = "flash-step-desc core-license";
      license.textContent = `${core.license}${core.preinstall ? "" : " · download only"} · `;
      const src = doc.createElement("a");
      src.href = `https://github.com/${core.repo}`;
      src.target = "_blank";
      src.rel = "noopener";
      src.textContent = "source";
      license.append(src);

      card.append(h, meta, ...(versions.length > 1 ? [versionRow, versionNote] : []), biosLine, row, state, license);
      els.cards.append(card);
      cardEls.set(core.id, { card, state, install, pick, input, core, showVersion, versionSelect,
        available: () => arcade.length ? arcade.some((g) => releaseOf(arcadeReleaseId(g))?.available) : !!releaseOf(versionOf(core).id)?.available });
    }
    updateButtons();
  }

  function updateButtons() {
    const haveIp = IPV4.test(ip());
    for (const [id, c] of cardEls) {
      const isRunning = running?.id === versionOf(c.core).id;
      c.card.classList.toggle("is-running", running?.id === id || running?.variantOf === id);
      c.install.disabled = busy || !haveIp || !c.available() || isRunning;
      c.install.textContent = isRunning ? "Running now" : c.core.variants ? "Switch to this version" : "Switch to this system";
      c.versionSelect.disabled = busy;
      c.input.disabled = busy || !haveIp;
      c.pick.classList.toggle("is-disabled", busy || !haveIp);
    }
    els.check.disabled = busy || !haveIp;
    if (els.findIp) els.findIp.disabled = busy || findingIp;
  }

  // ---------------------------------------------------------------- board
  /** Set a card to the version that has just been found running, so that a game goes there and not to the default one. */
  function followRunning() {
    if (!running || running.id === lastFound) return;
    lastFound = running.id;
    const c = cardEls.get(running.variantOf ?? running.id);
    if (!c?.core.variants) return;
    chosen.set(c.core.id, running.id);
    c.showVersion();
  }

  async function checkBoard() {
    if (!IPV4.test(ip())) {
      setStatus(els.boardStatus, "Enter the board's IP address, for example 192.168.1.50.", "error");
      return null;
    }
    storageSet(IP_KEY, ip());
    try {
      const text = await fetchDeviceStatusText(ip(), OTA_PORT, 3000);
      const r = parseRunningCore(text);
      const features = parseCompanionFeatures(text);
      if (/Papilio ESP Bootloader/.test(text)) {
        running = null;
        setStatus(els.boardStatus, "The board is in the bootloader. Loading a game starts FPGA-Companion again.");
      } else if (r) {
        running = matchRunningCore(r) ?? null;
        const arcadeRunning = matchRunningArcadeGame(r);
        setStatus(els.boardStatus, running ? `Running: ${arcadeRunning ? `${arcadeRunning.game.name} (arcade)` : running.name}${r.version ? ` (${r.version})` : ""}.` : `Running a core this page doesn't know (${r.name ?? `ID ${r.coreId}`}).`, "ok");
      } else {
        running = findCore(lastWrittenFor(ip()) ?? "") ?? null;
        setStatus(els.boardStatus, running
          ? `This FPGA-Companion doesn't say which core runs; this page last put ${running.name} on it.`
          : "This FPGA-Companion doesn't say which core runs. Update it, or switch to a system to be sure.");
      }
      followRunning();
      if (!features.includes("rom-dir")) log("This FPGA-Companion saves every game to /roms/ (no per-system folders yet).");
      updateButtons();
      return text;
    } catch (err) {
      running = null;
      setStatus(els.boardStatus, `No answer from ${ip()}: ${err.message}. Check the IP and that the board is on WiFi.`, "error");
      updateButtons();
      return null;
    }
  }

  async function downloadCore(core) {
    const rel = releaseOf(core.id);
    if (!rel?.available) throw new Error(`The ${core.name} core isn't available for download yet${rel?.reason ? ` (${rel.reason})` : ""}.`);
    const url = `${baseUrl}${encodeURIComponent(rel.fileName)}`;
    let data;
    if (options.fetchCoreFile) {
      data = await options.fetchCoreFile(url);
    } else {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`download failed (HTTP ${res.status})`);
      data = new Uint8Array(await res.arrayBuffer());
    }
    return prepareCoreBitstream(rel, data);
  }

  function boardAccess(state) {
    return {
      status: () => fetchDeviceStatusText(ip(), OTA_PORT, 3000),
      installCore: async (core) => {
        const bitstream = await downloadCore(core);
        await installCoreOverWifi({
          ip: ip(),
          bitstream,
          poster,
          onStatus: (t) => { setStatus(state, t); log(`${core.name}: ${t}`); },
          onProgress: (done, total) => setStatus(state, `Writing the ${core.name} core… ${Math.round((done / total) * 100)}%`),
        });
        rememberWritten(ip(), core.id);
        running = core;
      },
      romExists: (dir, name) => romExistsOta(ip(), dir, name),
      hideOsd: () => hideOsdOta(ip()),
      upload: (dir, name, data) => uploadRomOta(poster, ip(), name, data, (done, total) =>
        setStatus(state, `Uploading ${name}… ${Math.round((done / total) * 100)}%`), OTA_PORT, { dir }),
    };
  }

  function confirmSwitch(from, to) {
    const now = from.state === "other" && from.core ? `the ${from.core.name} core` : "the core on the board";
    return Promise.resolve(window.confirm(`This replaces ${now} with the ${to.name} core. The board restarts during the switch. Continue?`));
  }

  async function runLoad(core, file, state) {
    if (busy) return;
    if (!IPV4.test(ip())) { setStatus(state, "Enter the board's IP address at the top first.", "error"); return; }
    busy = true; updateButtons();
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const result = await loadGame({
        core, fileName: file.name, data,
        board: boardAccess(state),
        lastWrittenId: lastWrittenFor(ip()),
        confirmCoreSwitch: confirmSwitch,
        onStatus: (t) => { setStatus(state, t); log(`${core.name}: ${t}`); },
      });
      for (const n of result.notes) log(`${core.name}: ${n}`);
      setStatus(state, `${file.name} is loaded${result.coreInstalled ? ` on the new ${core.name} core` : ""}.${result.notes.length ? ` ${result.notes[0]}` : ""}`, "ok");
      log(`${core.name}: ${result.reply.trim()}`);
    } catch (err) {
      const msg = err instanceof LoadGameStopped ? err.message : `That didn't work: ${err.message}`;
      setStatus(state, msg, err instanceof LoadGameStopped && err.reason === "cancelled" ? undefined : "error");
      log(`${core.name}: ${msg}`);
    } finally {
      busy = false;
      await checkBoard();
    }
  }

  /** Arcade: one or more MAME zips in, /roms/arcade/<game>.rom out. */
  async function runLoadArcade(files, state, chosenGameId) {
    if (busy) return;
    const core = CORE_CATALOG.cores.find((c) => c.arcade);
    if (!IPV4.test(ip())) { setStatus(state, "Enter the board's IP address at the top first.", "error"); return; }
    busy = true; updateButtons();
    try {
      const zips = [];
      for (const f of files) {
        try { zips.push(readZip(new Uint8Array(await f.arrayBuffer()))); }
        catch (err) { throw new Error(`${f.name}: ${err.message}`); }
      }
      const id = identifyArcadeZips(zips);
      if (id.kind !== "game") throw new Error(id.kind === "unknown" ? id.reason : "That isn't a game.");
      const options = id.candidates.filter((c) => c.arcade);
      let pick = chosenGameId ? options.find((c) => c.arcade.game.id === chosenGameId) : undefined;
      if (!pick && (options.length === 1 || options[0].confidence !== options[1].confidence)) pick = options[0];
      if (!pick) {
        setStatus(state, "These files fit more than one game. Which one?");
        els.choice.replaceChildren();
        for (const c of options) {
          const b = doc.createElement("button");
          b.className = "btn btn-outline";
          b.textContent = c.arcade.game.name;
          b.addEventListener("click", () => { els.choice.replaceChildren(); runLoadArcade(files, state, c.arcade.game.id); });
          els.choice.append(b);
        }
        return;
      }
      const game = pick.arcade.game;
      const result = await loadArcadeGame({
        core, game, zips,
        board: boardAccess(state),
        lastWrittenId: lastWrittenFor(ip()),
        confirmCoreSwitch: confirmSwitch,
        onStatus: (t) => { setStatus(state, t); log(`${game.name}: ${t}`); },
      });
      for (const n of result.notes) log(`${game.name}: ${n}`);
      setStatus(state, `${game.name} is loaded${result.coreInstalled ? " on its own new core" : ""}.${result.notes.length ? ` ${result.notes[0]}` : ""}`, "ok");
      if (result.reply) log(`${game.name}: ${result.reply.trim()}`);
    } catch (err) {
      const msg = err instanceof LoadGameStopped ? err.message : `That didn't work: ${err.message}`;
      setStatus(state, msg, err instanceof LoadGameStopped && err.reason === "cancelled" ? undefined : "error");
      log(`Arcade: ${msg}`);
    } finally {
      busy = false;
      await checkBoard();
    }
  }

  async function runInstall(core, state) {
    if (busy) return;
    busy = true; updateButtons();
    try {
      const text = await fetchDeviceStatusText(ip(), OTA_PORT, 3000).catch(() => "");
      const check = checkRunningCore(text, core, lastWrittenFor(ip()));
      if (check.state !== "running" && !(await confirmSwitch(check, core))) { setStatus(state, "Nothing was changed."); return; }
      await boardAccess(state).installCore(core);
      setStatus(state, `The ${core.name} core is on the board.`, "ok");
    } catch (err) {
      setStatus(state, `That didn't work: ${err.message}`, "error");
      log(`${core.name}: ${err.message}`);
    } finally {
      busy = false;
      await checkBoard();
    }
  }

  const readZipSafe = (d) => { try { return readZip(d); } catch { return null; } };

  // ---------------------------------------------------------------- zip
  /**
   * A zip that holds a game file (not a MAME set): take the game out and hand it on as a plain file.
   * Several game files: the owner picks one. `only` limits it to one core's file types.
   */
  async function openZipGame(file, only, statusEl, next, listingIn) {
    els.choice.replaceChildren();
    let zip;
    try { zip = readZip(new Uint8Array(await file.arrayBuffer())); }
    catch (err) { setStatus(statusEl, `${file.name}: ${err.message}`, "error"); return false; }
    const listing = listingIn ?? listZipGames(zip, { only });
    if (!listing.games.length) { setStatus(statusEl, noGameInZipMessage(file.name, listing, only), "error"); return false; }
    const take = async (g) => {
      els.choice.replaceChildren();
      try {
        const out = await extractZipGame(zip, g);
        setStatus(statusEl, `${out.fileName} from ${file.name}.`);
        await next(new File([out.data], out.fileName));
      } catch (err) { setStatus(statusEl, `That didn't work: ${err.message}`, "error"); }
    };
    if (listing.games.length === 1) { await take(listing.games[0]); return true; }
    setStatus(statusEl, `${file.name} holds ${listing.games.length} game files. Which one?`);
    for (const g of listing.games) {
      const b = doc.createElement("button");
      b.className = "btn btn-outline";
      b.textContent = `${g.fileName} (${Math.max(1, Math.round(g.entry.size / 1024))} KB)`;
      b.addEventListener("click", () => take(g));
      els.choice.append(b);
    }
    return true;
  }

  // ---------------------------------------------------------------- drop
  async function handleDropped(files) {
    els.choice.replaceChildren();
    const file = files[0];
    if (files.length === 1 && /\.zip$/i.test(file.name)) {
      // A MAME set stays zipped; any other zip holds game files for the other systems.
      let arcadeId;
      try { arcadeId = identifyArcadeZips([readZip(new Uint8Array(await file.arrayBuffer()))]); } catch { arcadeId = null; }
      if (arcadeId?.kind !== "game") {
        const listing = listZipGames(readZipSafe(new Uint8Array(await file.arrayBuffer())) ?? { data: new Uint8Array(), entries: [] });
        if (listing.games.length || !arcadeId) { await openZipGame(file, undefined, els.dropStatus, (f) => handleDropped([f])); return; }
        setStatus(els.dropStatus, `${noGameInZipMessage(file.name, listing)} As an arcade set: ${arcadeId.reason}`, "error");
        return;
      }
    }
    if (files.every((f) => /\.zip$/i.test(f.name))) {
      const arcadeCore = CORE_CATALOG.cores.find((c) => c.arcade);
      setStatus(els.dropStatus, `${files.map((f) => f.name).join(", ")}: arcade game zip.`);
      await runLoadArcade(files, cardEls.get(arcadeCore.id).state);
      return;
    }
    const data = new Uint8Array(await file.arrayBuffer());
    const id = identifyGame(file.name, data);
    if (id.kind === "bios") {
      setStatus(els.dropStatus, `${file.name} looks like a system ROM (${id.rom.label}). Install it from BIOS / System ROMs on the Board Recovery page.`);
      return;
    }
    if (id.kind === "unknown") { setStatus(els.dropStatus, id.reason, "error"); return; }
    if (!needsSystemChoice(id)) {
      const core = id.candidates[0].core;
      setStatus(els.dropStatus, `${file.name}: ${core.name} (${id.candidates[0].reason}).`);
      await runLoad(versionOf(core), file, cardEls.get(core.id).state);
      return;
    }
    setStatus(els.dropStatus, id.candidates.length === 1
      ? `${file.name} might be for the ${id.candidates[0].core.name} (${id.candidates[0].reason}). Is it?`
      : `${file.name} could be for more than one system. Which one?`);
    for (const c of id.candidates) {
      const b = doc.createElement("button");
      b.className = "btn btn-outline";
      b.textContent = c.core.name;
      b.addEventListener("click", () => { els.choice.replaceChildren(); runLoad(versionOf(c.core), file, cardEls.get(c.core.id).state); });
      els.choice.append(b);
    }
  }

  els.drop.addEventListener("dragover", (e) => { e.preventDefault(); els.drop.classList.add("is-over"); });
  els.drop.addEventListener("dragleave", () => els.drop.classList.remove("is-over"));
  els.drop.addEventListener("drop", (e) => {
    e.preventDefault();
    els.drop.classList.remove("is-over");
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) handleDropped(files);
  });
  els.dropInput.addEventListener("change", () => {
    const files = [...(els.dropInput.files ?? [])];
    els.dropInput.value = "";
    if (files.length) handleDropped(files);
  });

  els.ip.addEventListener("input", updateButtons);
  els.ip.addEventListener("change", () => checkBoard());
  els.check.addEventListener("click", () => checkBoard());

  // ---------------------------------------------------------------- find IP over USB
  // Two clicks, as on the Board Recovery page: the port picker only lists ports
  // the computer already sees, so the first click asks for the cable, and the
  // second (a fresh click, which the picker needs) opens it.
  let findIpArmed = false;
  if (els.findIp && !canFindIpOverUsb()) els.findIp.hidden = true;
  els.findIp?.addEventListener("click", async () => {
    if (!findIpArmed) {
      findIpArmed = true;
      els.findIp.textContent = "Now click again to pick the port";
      setStatus(els.boardStatus, "Plug your board into this computer's USB (or check it's plugged in), then click the button again.");
      return;
    }
    findIpArmed = false;
    els.findIp.textContent = "Find my IP";
    findingIp = true; updateButtons();
    try {
      const found = await findBoardIpOverUsb({
        log,
        onListening: () => setStatus(els.boardStatus, "Listening on USB. Press the RESET button on your board."),
      });
      els.ip.value = found;
      storageSet(IP_KEY, found);
      log(`Found the board at ${found} over USB.`);
      findingIp = false; updateButtons();
      await checkBoard();
    } catch (err) {
      log(`Find my IP failed: ${err.message}`);
      setStatus(els.boardStatus, err?.name === "NotFoundError" ? "No port was picked. Click Find my IP to try again." : `Find my IP failed: ${err.message}`, "error");
    } finally {
      findingIp = false; updateButtons();
    }
  });

  // ---------------------------------------------------------------- start
  renderCards();
  fetch(manifestUrl)
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((m) => { manifest = m; renderCards(); })
    .catch((err) => log(`Core list unavailable (${err.message}); cores can't be installed from this page right now.`))
    .finally(() => { if (IPV4.test(ip())) checkBoard(); });
}
