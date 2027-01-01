var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// ../../node_modules/atob-lite/atob-browser.js
var require_atob_browser = __commonJS({
  "../../node_modules/atob-lite/atob-browser.js"(exports, module) {
    module.exports = function _atob(str) {
      return atob(str);
    };
  }
});

// ../../node_modules/esptool-js/lib/targets/rom.js
var ROM;
var init_rom = __esm({
  "../../node_modules/esptool-js/lib/targets/rom.js"() {
    ROM = class {
      constructor() {
        this.FLASH_SIZES = {
          "1MB": 0,
          "2MB": 16,
          "4MB": 32,
          "8MB": 48,
          "16MB": 64,
          "32MB": 80,
          "64MB": 96,
          "128MB": 112
        };
        this.FLASH_FREQUENCY = {
          "80m": 15,
          "40m": 0,
          "26m": 1,
          "20m": 2
        };
      }
      /**
       * Get the chip erase size.
       * @param {number} offset - Offset to start erase.
       * @param {number} size - Size to erase.
       * @returns {number} The erase size of the chip as number.
       */
      getEraseSize(offset, size) {
        return size;
      }
    };
  }
});

// ../../node_modules/esptool-js/lib/targets/esp8266.js
var ESP8266ROM;
var init_esp8266 = __esm({
  "../../node_modules/esptool-js/lib/targets/esp8266.js"() {
    init_rom();
    ESP8266ROM = class extends ROM {
      constructor() {
        super(...arguments);
        this.CHIP_NAME = "ESP8266";
        this.CHIP_DETECT_MAGIC_VALUE = [4293968129];
        this.EFUSE_RD_REG_BASE = 1072693328;
        this.UART_CLKDIV_REG = 1610612756;
        this.UART_CLKDIV_MASK = 1048575;
        this.XTAL_CLK_DIVIDER = 2;
        this.FLASH_WRITE_SIZE = 16384;
        this.BOOTLOADER_FLASH_OFFSET = 0;
        this.UART_DATE_REG_ADDR = 0;
        this.FLASH_SIZES = {
          "512KB": 0,
          "256KB": 16,
          "1MB": 32,
          "2MB": 48,
          "4MB": 64,
          "2MB-c1": 80,
          "4MB-c1": 96,
          "8MB": 128,
          "16MB": 144
        };
        this.FLASH_FREQUENCY = {
          "80m": 15,
          "40m": 0,
          "26m": 1,
          "20m": 2
        };
        this.MEMORY_MAP = [
          [1072693248, 1072693264, "DPORT"],
          [1073643520, 1073741824, "DRAM"],
          [1074790400, 1074823168, "IRAM"],
          [1075843088, 1076760592, "IROM"]
        ];
        this.SPI_REG_BASE = 1610613248;
        this.SPI_USR_OFFS = 28;
        this.SPI_USR1_OFFS = 32;
        this.SPI_USR2_OFFS = 36;
        this.SPI_MOSI_DLEN_OFFS = 0;
        this.SPI_MISO_DLEN_OFFS = 0;
        this.SPI_W0_OFFS = 64;
        this.getChipFeatures = async (loader) => {
          const features = ["WiFi"];
          if (await this.getChipDescription(loader) == "ESP8285")
            features.push("Embedded Flash");
          return features;
        };
      }
      async readEfuse(loader, offset) {
        const addr = this.EFUSE_RD_REG_BASE + 4 * offset;
        loader.debug("Read efuse " + addr);
        return await loader.readReg(addr);
      }
      async getChipDescription(loader) {
        const efuse3 = await this.readEfuse(loader, 2);
        const efuse0 = await this.readEfuse(loader, 0);
        const is8285 = (efuse0 & 1 << 4 | efuse3 & 1 << 16) != 0;
        return is8285 ? "ESP8285" : "ESP8266EX";
      }
      async getCrystalFreq(loader) {
        const uartDiv = await loader.readReg(this.UART_CLKDIV_REG) & this.UART_CLKDIV_MASK;
        const etsXtal = loader.transport.baudrate * uartDiv / 1e6 / this.XTAL_CLK_DIVIDER;
        let normXtal;
        if (etsXtal > 33) {
          normXtal = 40;
        } else {
          normXtal = 26;
        }
        if (Math.abs(normXtal - etsXtal) > 1) {
          loader.info("WARNING: Detected crystal freq " + etsXtal + "MHz is quite different to normalized freq " + normXtal + "MHz. Unsupported crystal in use?");
        }
        return normXtal;
      }
      _d2h(d) {
        const h = (+d).toString(16);
        return h.length === 1 ? "0" + h : h;
      }
      async readMac(loader) {
        let mac0 = await this.readEfuse(loader, 0);
        mac0 = mac0 >>> 0;
        let mac1 = await this.readEfuse(loader, 1);
        mac1 = mac1 >>> 0;
        let mac3 = await this.readEfuse(loader, 3);
        mac3 = mac3 >>> 0;
        const mac = new Uint8Array(6);
        if (mac3 != 0) {
          mac[0] = mac3 >> 16 & 255;
          mac[1] = mac3 >> 8 & 255;
          mac[2] = mac3 & 255;
        } else if ((mac1 >> 16 & 255) == 0) {
          mac[0] = 24;
          mac[1] = 254;
          mac[2] = 52;
        } else if ((mac1 >> 16 & 255) == 1) {
          mac[0] = 172;
          mac[1] = 208;
          mac[2] = 116;
        } else {
          loader.error("Unknown OUI");
        }
        mac[3] = mac1 >> 8 & 255;
        mac[4] = mac1 & 255;
        mac[5] = mac0 >> 24 & 255;
        return this._d2h(mac[0]) + ":" + this._d2h(mac[1]) + ":" + this._d2h(mac[2]) + ":" + this._d2h(mac[3]) + ":" + this._d2h(mac[4]) + ":" + this._d2h(mac[5]);
      }
      getEraseSize(offset, size) {
        return size;
      }
    };
    ESP8266ROM.IROM_MAP_START = 1075838976;
    ESP8266ROM.IROM_MAP_END = 1076887552;
  }
});

// ../../packages/flasher-core/dist/transport.js
var SerialDisconnectError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "SerialDisconnectError";
  }
};

// ../../packages/flasher-core/dist/serial-log.js
var SerialLineReader = class {
  port;
  baudRate;
  stopped = true;
  waiters = [];
  lineListeners = /* @__PURE__ */ new Set();
  disconnectListeners = /* @__PURE__ */ new Set();
  reader = null;
  loopDone = Promise.resolve();
  resolveLoopDone = null;
  pipeDone = Promise.resolve();
  constructor(port, baudRate = 115200) {
    this.port = port;
    this.baudRate = baudRate;
  }
  get isRunning() {
    return !this.stopped;
  }
  onLine(listener) {
    this.lineListeners.add(listener);
    return () => this.lineListeners.delete(listener);
  }
  // Fired when the read loop dies from a "lost"/"disconnect" style error —
  // e.g. USB re-enumeration after a chip-level reset — as opposed to a
  // deliberate stop().
  onDisconnect(listener) {
    this.disconnectListeners.add(listener);
    return () => this.disconnectListeners.delete(listener);
  }
  // Idempotent: calling start() while already running is a no-op, matching
  // the original startSerialListener()'s re-entry guard.
  async start() {
    if (!this.stopped)
      return;
    if (!this.port.readable) {
      await this.port.open({ baudRate: this.baudRate });
    }
    if (!this.port.readable) {
      throw new Error("Serial port has no readable stream after open()");
    }
    this.stopped = false;
    this.loopDone = new Promise((resolve) => {
      this.resolveLoopDone = resolve;
    });
    const decoder = new TextDecoderStream();
    this.pipeDone = this.port.readable.pipeTo(decoder.writable).catch(() => {
    });
    const reader = decoder.readable.getReader();
    this.reader = reader;
    let buf = "";
    (async () => {
      try {
        while (!this.stopped) {
          const { value, done } = await reader.read();
          if (done)
            break;
          buf += value;
          let idx;
          while ((idx = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, idx).replace(/\r+$/, "");
            buf = buf.slice(idx + 1);
            if (line.length)
              this.handleLine(line);
          }
        }
      } catch (err2) {
        const message = err2 instanceof Error ? err2.message : "Serial read failed.";
        this.rejectWaiters(new SerialDisconnectError(`Serial read failed: ${message}`));
      } finally {
        const disconnected = !this.stopped;
        this.stopped = true;
        try {
          reader.releaseLock();
        } catch {
        }
        if (disconnected) {
          this.rejectWaiters(new SerialDisconnectError("Serial device disconnected."));
          for (const listener of this.disconnectListeners)
            listener();
        }
        this.resolveLoopDone?.();
        this.resolveLoopDone = null;
      }
    })();
  }
  async stop() {
    const wasRunning = !this.stopped;
    this.stopped = true;
    this.reader?.cancel().catch(() => {
    });
    await this.loopDone;
    if (wasRunning)
      this.rejectWaiters(new SerialDisconnectError("Serial reader stopped."));
    await Promise.race([this.pipeDone, new Promise((resolve) => setTimeout(resolve, 1e3))]);
  }
  handleLine(line) {
    for (const listener of this.lineListeners)
      listener(line);
    for (const waiter of this.waiters.slice()) {
      if (waiter.matchRegex.test(line)) {
        this.removeWaiter(waiter);
        waiter.resolve(line);
      } else if (waiter.onEachLine) {
        waiter.onEachLine(line);
      }
    }
  }
  waitForLine(matchRegex, timeoutMs, onEachLine, signal) {
    if (this.stopped) {
      return Promise.reject(new SerialDisconnectError("Serial reader is not running."));
    }
    if (signal?.aborted) {
      return Promise.reject(signal.reason instanceof Error ? signal.reason : new SerialDisconnectError("Wait cancelled."));
    }
    return new Promise((resolve, reject) => {
      let waiter;
      const timeoutHandle = setTimeout(() => {
        this.removeWaiter(waiter);
        reject(new Error(`Timed out waiting for board (expected ${matchRegex})`));
      }, timeoutMs);
      waiter = {
        matchRegex,
        onEachLine,
        resolve,
        reject,
        timeoutHandle,
        signal
      };
      const onAbort = () => {
        this.removeWaiter(waiter);
        reject(signal?.reason instanceof Error ? signal.reason : new SerialDisconnectError("Wait cancelled."));
      };
      waiter.onAbort = onAbort;
      signal?.addEventListener("abort", onAbort, { once: true });
      this.waiters.push(waiter);
    });
  }
  rejectWaiters(error) {
    for (const waiter of [...this.waiters]) {
      this.removeWaiter(waiter);
      waiter.reject(error);
    }
  }
  removeWaiter(waiter) {
    clearTimeout(waiter.timeoutHandle);
    if (waiter.onAbort)
      waiter.signal?.removeEventListener("abort", waiter.onAbort);
    this.waiters = this.waiters.filter((candidate) => candidate !== waiter);
  }
};

// ../../packages/flasher-core/dist/provisioning.js
var IP_REGEX = /(?:WiFi connected - IP:|wifi=connected\s+ip=)\s*(\d{1,3}(?:\.\d{1,3}){3})/i;
function watchProvisioningLine(line, events) {
  const ipMatch = line.match(IP_REGEX);
  if (ipMatch)
    events.onIp?.(ipMatch[1]);
  if (line.includes("WIFI_CFG_OK ssid"))
    events.onStatus?.("SSID saved\u2026");
  if (line.includes("WIFI_CFG_OK pass"))
    events.onStatus?.("Password saved\u2026");
  if (line.includes("WIFI_CFG_OK reboot")) {
    events.onStatus?.("Credentials saved. Board is rebooting and reconnecting\u2026", "ok");
  }
  if (line.includes("WIFI_CFG_ERR")) {
    events.onStatus?.("Board rejected credentials \u2014 try again.", "error");
  }
}

// ../../packages/flasher-core/dist/rom-name.js
var UNSAFE = /[^A-Za-z0-9._\-()!'~]+/g;
function sdSafeFileName(name) {
  const base = (name.split(/[\\/]/).pop() ?? name).normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot + 1) : "";
  const clean = (s) => s.replace(UNSAFE, "_").replace(/_+/g, "_").replace(/^[_.]+|[_.]+$/g, "");
  const safeStem = clean(stem).replace(/\.{2,}/g, ".") || "game";
  const safeExt = clean(ext).replace(/\./g, "");
  return safeExt ? `${safeStem}.${safeExt}` : safeStem;
}

// ../../packages/flasher-core/dist/ota.js
var OTA_PORT = 3232;
async function resumeEsp32Ota(ip, port = OTA_PORT, timeoutMs = 1e4) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${ip}:${port}/resume`, { method: "POST", signal: controller.signal });
    if (!res.ok) {
      let body;
      try {
        body = await res.text();
      } catch (error) {
        throw new Error(`HTTP ${res.status}: response body could not be read.`, { cause: error });
      }
      throw new Error(`HTTP ${res.status}: ${body || res.statusText}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timeout);
  }
}
async function fetchDeviceStatusText(ip, port = OTA_PORT, timeoutMs = 1500) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${ip}:${port}/`, { signal: controller.signal });
    const body = await res.text();
    if (!res.ok)
      throw new Error(`HTTP ${res.status}: ${body || res.statusText}`);
    return body;
  } finally {
    clearTimeout(timeout);
  }
}
async function requestGotoLoader(ip, port = OTA_PORT, timeoutMs = 2e3) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${ip}:${port}/goto-loader`, {
      method: "POST",
      signal: controller.signal
    });
    return res.status;
  } finally {
    clearTimeout(timeout);
  }
}
async function flashFpgaOta(poster, ip, endpoint, body, onProgress, port = OTA_PORT) {
  const url = `http://${ip}:${port}${endpoint}`;
  return poster.post(url, body, onProgress);
}
async function uploadRomOta(poster, ip, fileName, body, onProgress, port = OTA_PORT, options = {}) {
  const location = options.location ? `&location=${encodeURIComponent(options.location)}` : "";
  const dir = options.dir ? `&dir=${encodeURIComponent(options.dir)}` : "";
  const insert = options.insert === false ? "&insert=0" : "";
  const url = `http://${ip}:${port}/rom-load?name=${encodeURIComponent(sdSafeFileName(fileName))}${location}${dir}${insert}`;
  return poster.post(url, body, onProgress);
}
async function romExistsOta(ip, dir, name, port = OTA_PORT, timeoutMs = 3e3) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${ip}:${port}/rom-exists?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}`, { signal: controller.signal });
    const text = (await res.text()).trim();
    if (res.ok && /^yes\b/.test(text))
      return true;
    if (res.status === 404 && /^no\b/.test(text))
      return false;
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
async function hideOsdOta(ip, port = OTA_PORT, timeoutMs = 1e4) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`http://${ip}:${port}/type`, { method: "POST", body: "{hide}", signal: controller.signal });
      if (res.ok || res.status === 404)
        return;
    } catch {
    } finally {
      clearTimeout(timeout);
    }
  }
}
function createBrowserXhrPoster() {
  return {
    post(url, body, onProgress) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", url);
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable)
            onProgress(e.loaded, e.total);
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(xhr.responseText);
          } else {
            reject(new Error(`HTTP ${xhr.status}: ${xhr.responseText || xhr.statusText}`));
          }
        };
        xhr.onerror = () => reject(new Error("Network error \u2014 check the device is on the same WiFi network"));
        xhr.send(body);
      });
    }
  };
}

// ../../node_modules/esptool-js/lib/types/error.js
var ESPError = class extends Error {
};

// ../../node_modules/pako/dist/pako.esm.mjs
var Z_FIXED$1 = 4;
var Z_BINARY = 0;
var Z_TEXT = 1;
var Z_UNKNOWN$1 = 2;
function zero$1(buf) {
  let len = buf.length;
  while (--len >= 0) {
    buf[len] = 0;
  }
}
var STORED_BLOCK = 0;
var STATIC_TREES = 1;
var DYN_TREES = 2;
var MIN_MATCH$1 = 3;
var MAX_MATCH$1 = 258;
var LENGTH_CODES$1 = 29;
var LITERALS$1 = 256;
var L_CODES$1 = LITERALS$1 + 1 + LENGTH_CODES$1;
var D_CODES$1 = 30;
var BL_CODES$1 = 19;
var HEAP_SIZE$1 = 2 * L_CODES$1 + 1;
var MAX_BITS$1 = 15;
var Buf_size = 16;
var MAX_BL_BITS = 7;
var END_BLOCK = 256;
var REP_3_6 = 16;
var REPZ_3_10 = 17;
var REPZ_11_138 = 18;
var extra_lbits = (
  /* extra bits for each length code */
  new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0])
);
var extra_dbits = (
  /* extra bits for each distance code */
  new Uint8Array([0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13])
);
var extra_blbits = (
  /* extra bits for each bit length code */
  new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 3, 7])
);
var bl_order = new Uint8Array([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
var DIST_CODE_LEN = 512;
var static_ltree = new Array((L_CODES$1 + 2) * 2);
zero$1(static_ltree);
var static_dtree = new Array(D_CODES$1 * 2);
zero$1(static_dtree);
var _dist_code = new Array(DIST_CODE_LEN);
zero$1(_dist_code);
var _length_code = new Array(MAX_MATCH$1 - MIN_MATCH$1 + 1);
zero$1(_length_code);
var base_length = new Array(LENGTH_CODES$1);
zero$1(base_length);
var base_dist = new Array(D_CODES$1);
zero$1(base_dist);
function StaticTreeDesc(static_tree, extra_bits, extra_base, elems, max_length) {
  this.static_tree = static_tree;
  this.extra_bits = extra_bits;
  this.extra_base = extra_base;
  this.elems = elems;
  this.max_length = max_length;
  this.has_stree = static_tree && static_tree.length;
}
var static_l_desc;
var static_d_desc;
var static_bl_desc;
function TreeDesc(dyn_tree, stat_desc) {
  this.dyn_tree = dyn_tree;
  this.max_code = 0;
  this.stat_desc = stat_desc;
}
var d_code = (dist) => {
  return dist < 256 ? _dist_code[dist] : _dist_code[256 + (dist >>> 7)];
};
var put_short = (s, w) => {
  s.pending_buf[s.pending++] = w & 255;
  s.pending_buf[s.pending++] = w >>> 8 & 255;
};
var send_bits = (s, value, length) => {
  if (s.bi_valid > Buf_size - length) {
    s.bi_buf |= value << s.bi_valid & 65535;
    put_short(s, s.bi_buf);
    s.bi_buf = value >> Buf_size - s.bi_valid;
    s.bi_valid += length - Buf_size;
  } else {
    s.bi_buf |= value << s.bi_valid & 65535;
    s.bi_valid += length;
  }
};
var send_code = (s, c, tree) => {
  send_bits(
    s,
    tree[c * 2],
    tree[c * 2 + 1]
    /*.Len*/
  );
};
var bi_reverse = (code, len) => {
  let res = 0;
  do {
    res |= code & 1;
    code >>>= 1;
    res <<= 1;
  } while (--len > 0);
  return res >>> 1;
};
var bi_flush = (s) => {
  if (s.bi_valid === 16) {
    put_short(s, s.bi_buf);
    s.bi_buf = 0;
    s.bi_valid = 0;
  } else if (s.bi_valid >= 8) {
    s.pending_buf[s.pending++] = s.bi_buf & 255;
    s.bi_buf >>= 8;
    s.bi_valid -= 8;
  }
};
var gen_bitlen = (s, desc) => {
  const tree = desc.dyn_tree;
  const max_code = desc.max_code;
  const stree = desc.stat_desc.static_tree;
  const has_stree = desc.stat_desc.has_stree;
  const extra = desc.stat_desc.extra_bits;
  const base = desc.stat_desc.extra_base;
  const max_length = desc.stat_desc.max_length;
  let h;
  let n, m;
  let bits;
  let xbits;
  let f;
  let overflow = 0;
  for (bits = 0; bits <= MAX_BITS$1; bits++) {
    s.bl_count[bits] = 0;
  }
  tree[s.heap[s.heap_max] * 2 + 1] = 0;
  for (h = s.heap_max + 1; h < HEAP_SIZE$1; h++) {
    n = s.heap[h];
    bits = tree[tree[n * 2 + 1] * 2 + 1] + 1;
    if (bits > max_length) {
      bits = max_length;
      overflow++;
    }
    tree[n * 2 + 1] = bits;
    if (n > max_code) {
      continue;
    }
    s.bl_count[bits]++;
    xbits = 0;
    if (n >= base) {
      xbits = extra[n - base];
    }
    f = tree[n * 2];
    s.opt_len += f * (bits + xbits);
    if (has_stree) {
      s.static_len += f * (stree[n * 2 + 1] + xbits);
    }
  }
  if (overflow === 0) {
    return;
  }
  do {
    bits = max_length - 1;
    while (s.bl_count[bits] === 0) {
      bits--;
    }
    s.bl_count[bits]--;
    s.bl_count[bits + 1] += 2;
    s.bl_count[max_length]--;
    overflow -= 2;
  } while (overflow > 0);
  for (bits = max_length; bits !== 0; bits--) {
    n = s.bl_count[bits];
    while (n !== 0) {
      m = s.heap[--h];
      if (m > max_code) {
        continue;
      }
      if (tree[m * 2 + 1] !== bits) {
        s.opt_len += (bits - tree[m * 2 + 1]) * tree[m * 2];
        tree[m * 2 + 1] = bits;
      }
      n--;
    }
  }
};
var gen_codes = (tree, max_code, bl_count) => {
  const next_code = new Array(MAX_BITS$1 + 1);
  let code = 0;
  let bits;
  let n;
  for (bits = 1; bits <= MAX_BITS$1; bits++) {
    code = code + bl_count[bits - 1] << 1;
    next_code[bits] = code;
  }
  for (n = 0; n <= max_code; n++) {
    let len = tree[n * 2 + 1];
    if (len === 0) {
      continue;
    }
    tree[n * 2] = bi_reverse(next_code[len]++, len);
  }
};
var tr_static_init = () => {
  let n;
  let bits;
  let length;
  let code;
  let dist;
  const bl_count = new Array(MAX_BITS$1 + 1);
  length = 0;
  for (code = 0; code < LENGTH_CODES$1 - 1; code++) {
    base_length[code] = length;
    for (n = 0; n < 1 << extra_lbits[code]; n++) {
      _length_code[length++] = code;
    }
  }
  _length_code[length - 1] = code;
  dist = 0;
  for (code = 0; code < 16; code++) {
    base_dist[code] = dist;
    for (n = 0; n < 1 << extra_dbits[code]; n++) {
      _dist_code[dist++] = code;
    }
  }
  dist >>= 7;
  for (; code < D_CODES$1; code++) {
    base_dist[code] = dist << 7;
    for (n = 0; n < 1 << extra_dbits[code] - 7; n++) {
      _dist_code[256 + dist++] = code;
    }
  }
  for (bits = 0; bits <= MAX_BITS$1; bits++) {
    bl_count[bits] = 0;
  }
  n = 0;
  while (n <= 143) {
    static_ltree[n * 2 + 1] = 8;
    n++;
    bl_count[8]++;
  }
  while (n <= 255) {
    static_ltree[n * 2 + 1] = 9;
    n++;
    bl_count[9]++;
  }
  while (n <= 279) {
    static_ltree[n * 2 + 1] = 7;
    n++;
    bl_count[7]++;
  }
  while (n <= 287) {
    static_ltree[n * 2 + 1] = 8;
    n++;
    bl_count[8]++;
  }
  gen_codes(static_ltree, L_CODES$1 + 1, bl_count);
  for (n = 0; n < D_CODES$1; n++) {
    static_dtree[n * 2 + 1] = 5;
    static_dtree[n * 2] = bi_reverse(n, 5);
  }
  static_l_desc = new StaticTreeDesc(static_ltree, extra_lbits, LITERALS$1 + 1, L_CODES$1, MAX_BITS$1);
  static_d_desc = new StaticTreeDesc(static_dtree, extra_dbits, 0, D_CODES$1, MAX_BITS$1);
  static_bl_desc = new StaticTreeDesc(new Array(0), extra_blbits, 0, BL_CODES$1, MAX_BL_BITS);
};
var init_block = (s) => {
  let n;
  for (n = 0; n < L_CODES$1; n++) {
    s.dyn_ltree[n * 2] = 0;
  }
  for (n = 0; n < D_CODES$1; n++) {
    s.dyn_dtree[n * 2] = 0;
  }
  for (n = 0; n < BL_CODES$1; n++) {
    s.bl_tree[n * 2] = 0;
  }
  s.dyn_ltree[END_BLOCK * 2] = 1;
  s.opt_len = s.static_len = 0;
  s.sym_next = s.matches = 0;
};
var bi_windup = (s) => {
  if (s.bi_valid > 8) {
    put_short(s, s.bi_buf);
  } else if (s.bi_valid > 0) {
    s.pending_buf[s.pending++] = s.bi_buf;
  }
  s.bi_buf = 0;
  s.bi_valid = 0;
};
var smaller = (tree, n, m, depth) => {
  const _n2 = n * 2;
  const _m2 = m * 2;
  return tree[_n2] < tree[_m2] || tree[_n2] === tree[_m2] && depth[n] <= depth[m];
};
var pqdownheap = (s, tree, k) => {
  const v = s.heap[k];
  let j = k << 1;
  while (j <= s.heap_len) {
    if (j < s.heap_len && smaller(tree, s.heap[j + 1], s.heap[j], s.depth)) {
      j++;
    }
    if (smaller(tree, v, s.heap[j], s.depth)) {
      break;
    }
    s.heap[k] = s.heap[j];
    k = j;
    j <<= 1;
  }
  s.heap[k] = v;
};
var compress_block = (s, ltree, dtree) => {
  let dist;
  let lc;
  let sx = 0;
  let code;
  let extra;
  if (s.sym_next !== 0) {
    do {
      dist = s.pending_buf[s.sym_buf + sx++] & 255;
      dist += (s.pending_buf[s.sym_buf + sx++] & 255) << 8;
      lc = s.pending_buf[s.sym_buf + sx++];
      if (dist === 0) {
        send_code(s, lc, ltree);
      } else {
        code = _length_code[lc];
        send_code(s, code + LITERALS$1 + 1, ltree);
        extra = extra_lbits[code];
        if (extra !== 0) {
          lc -= base_length[code];
          send_bits(s, lc, extra);
        }
        dist--;
        code = d_code(dist);
        send_code(s, code, dtree);
        extra = extra_dbits[code];
        if (extra !== 0) {
          dist -= base_dist[code];
          send_bits(s, dist, extra);
        }
      }
    } while (sx < s.sym_next);
  }
  send_code(s, END_BLOCK, ltree);
};
var build_tree = (s, desc) => {
  const tree = desc.dyn_tree;
  const stree = desc.stat_desc.static_tree;
  const has_stree = desc.stat_desc.has_stree;
  const elems = desc.stat_desc.elems;
  let n, m;
  let max_code = -1;
  let node;
  s.heap_len = 0;
  s.heap_max = HEAP_SIZE$1;
  for (n = 0; n < elems; n++) {
    if (tree[n * 2] !== 0) {
      s.heap[++s.heap_len] = max_code = n;
      s.depth[n] = 0;
    } else {
      tree[n * 2 + 1] = 0;
    }
  }
  while (s.heap_len < 2) {
    node = s.heap[++s.heap_len] = max_code < 2 ? ++max_code : 0;
    tree[node * 2] = 1;
    s.depth[node] = 0;
    s.opt_len--;
    if (has_stree) {
      s.static_len -= stree[node * 2 + 1];
    }
  }
  desc.max_code = max_code;
  for (n = s.heap_len >> 1; n >= 1; n--) {
    pqdownheap(s, tree, n);
  }
  node = elems;
  do {
    n = s.heap[
      1
      /*SMALLEST*/
    ];
    s.heap[
      1
      /*SMALLEST*/
    ] = s.heap[s.heap_len--];
    pqdownheap(
      s,
      tree,
      1
      /*SMALLEST*/
    );
    m = s.heap[
      1
      /*SMALLEST*/
    ];
    s.heap[--s.heap_max] = n;
    s.heap[--s.heap_max] = m;
    tree[node * 2] = tree[n * 2] + tree[m * 2];
    s.depth[node] = (s.depth[n] >= s.depth[m] ? s.depth[n] : s.depth[m]) + 1;
    tree[n * 2 + 1] = tree[m * 2 + 1] = node;
    s.heap[
      1
      /*SMALLEST*/
    ] = node++;
    pqdownheap(
      s,
      tree,
      1
      /*SMALLEST*/
    );
  } while (s.heap_len >= 2);
  s.heap[--s.heap_max] = s.heap[
    1
    /*SMALLEST*/
  ];
  gen_bitlen(s, desc);
  gen_codes(tree, max_code, s.bl_count);
};
var scan_tree = (s, tree, max_code) => {
  let n;
  let prevlen = -1;
  let curlen;
  let nextlen = tree[0 * 2 + 1];
  let count = 0;
  let max_count = 7;
  let min_count = 4;
  if (nextlen === 0) {
    max_count = 138;
    min_count = 3;
  }
  tree[(max_code + 1) * 2 + 1] = 65535;
  for (n = 0; n <= max_code; n++) {
    curlen = nextlen;
    nextlen = tree[(n + 1) * 2 + 1];
    if (++count < max_count && curlen === nextlen) {
      continue;
    } else if (count < min_count) {
      s.bl_tree[curlen * 2] += count;
    } else if (curlen !== 0) {
      if (curlen !== prevlen) {
        s.bl_tree[curlen * 2]++;
      }
      s.bl_tree[REP_3_6 * 2]++;
    } else if (count <= 10) {
      s.bl_tree[REPZ_3_10 * 2]++;
    } else {
      s.bl_tree[REPZ_11_138 * 2]++;
    }
    count = 0;
    prevlen = curlen;
    if (nextlen === 0) {
      max_count = 138;
      min_count = 3;
    } else if (curlen === nextlen) {
      max_count = 6;
      min_count = 3;
    } else {
      max_count = 7;
      min_count = 4;
    }
  }
};
var send_tree = (s, tree, max_code) => {
  let n;
  let prevlen = -1;
  let curlen;
  let nextlen = tree[0 * 2 + 1];
  let count = 0;
  let max_count = 7;
  let min_count = 4;
  if (nextlen === 0) {
    max_count = 138;
    min_count = 3;
  }
  for (n = 0; n <= max_code; n++) {
    curlen = nextlen;
    nextlen = tree[(n + 1) * 2 + 1];
    if (++count < max_count && curlen === nextlen) {
      continue;
    } else if (count < min_count) {
      do {
        send_code(s, curlen, s.bl_tree);
      } while (--count !== 0);
    } else if (curlen !== 0) {
      if (curlen !== prevlen) {
        send_code(s, curlen, s.bl_tree);
        count--;
      }
      send_code(s, REP_3_6, s.bl_tree);
      send_bits(s, count - 3, 2);
    } else if (count <= 10) {
      send_code(s, REPZ_3_10, s.bl_tree);
      send_bits(s, count - 3, 3);
    } else {
      send_code(s, REPZ_11_138, s.bl_tree);
      send_bits(s, count - 11, 7);
    }
    count = 0;
    prevlen = curlen;
    if (nextlen === 0) {
      max_count = 138;
      min_count = 3;
    } else if (curlen === nextlen) {
      max_count = 6;
      min_count = 3;
    } else {
      max_count = 7;
      min_count = 4;
    }
  }
};
var build_bl_tree = (s) => {
  let max_blindex;
  scan_tree(s, s.dyn_ltree, s.l_desc.max_code);
  scan_tree(s, s.dyn_dtree, s.d_desc.max_code);
  build_tree(s, s.bl_desc);
  for (max_blindex = BL_CODES$1 - 1; max_blindex >= 3; max_blindex--) {
    if (s.bl_tree[bl_order[max_blindex] * 2 + 1] !== 0) {
      break;
    }
  }
  s.opt_len += 3 * (max_blindex + 1) + 5 + 5 + 4;
  return max_blindex;
};
var send_all_trees = (s, lcodes, dcodes, blcodes) => {
  let rank2;
  send_bits(s, lcodes - 257, 5);
  send_bits(s, dcodes - 1, 5);
  send_bits(s, blcodes - 4, 4);
  for (rank2 = 0; rank2 < blcodes; rank2++) {
    send_bits(s, s.bl_tree[bl_order[rank2] * 2 + 1], 3);
  }
  send_tree(s, s.dyn_ltree, lcodes - 1);
  send_tree(s, s.dyn_dtree, dcodes - 1);
};
var detect_data_type = (s) => {
  let block_mask = 4093624447;
  let n;
  for (n = 0; n <= 31; n++, block_mask >>>= 1) {
    if (block_mask & 1 && s.dyn_ltree[n * 2] !== 0) {
      return Z_BINARY;
    }
  }
  if (s.dyn_ltree[9 * 2] !== 0 || s.dyn_ltree[10 * 2] !== 0 || s.dyn_ltree[13 * 2] !== 0) {
    return Z_TEXT;
  }
  for (n = 32; n < LITERALS$1; n++) {
    if (s.dyn_ltree[n * 2] !== 0) {
      return Z_TEXT;
    }
  }
  return Z_BINARY;
};
var static_init_done = false;
var _tr_init$1 = (s) => {
  if (!static_init_done) {
    tr_static_init();
    static_init_done = true;
  }
  s.l_desc = new TreeDesc(s.dyn_ltree, static_l_desc);
  s.d_desc = new TreeDesc(s.dyn_dtree, static_d_desc);
  s.bl_desc = new TreeDesc(s.bl_tree, static_bl_desc);
  s.bi_buf = 0;
  s.bi_valid = 0;
  init_block(s);
};
var _tr_stored_block$1 = (s, buf, stored_len, last) => {
  send_bits(s, (STORED_BLOCK << 1) + (last ? 1 : 0), 3);
  bi_windup(s);
  put_short(s, stored_len);
  put_short(s, ~stored_len);
  if (stored_len) {
    s.pending_buf.set(s.window.subarray(buf, buf + stored_len), s.pending);
  }
  s.pending += stored_len;
};
var _tr_align$1 = (s) => {
  send_bits(s, STATIC_TREES << 1, 3);
  send_code(s, END_BLOCK, static_ltree);
  bi_flush(s);
};
var _tr_flush_block$1 = (s, buf, stored_len, last) => {
  let opt_lenb, static_lenb;
  let max_blindex = 0;
  if (s.level > 0) {
    if (s.strm.data_type === Z_UNKNOWN$1) {
      s.strm.data_type = detect_data_type(s);
    }
    build_tree(s, s.l_desc);
    build_tree(s, s.d_desc);
    max_blindex = build_bl_tree(s);
    opt_lenb = s.opt_len + 3 + 7 >>> 3;
    static_lenb = s.static_len + 3 + 7 >>> 3;
    if (static_lenb <= opt_lenb) {
      opt_lenb = static_lenb;
    }
  } else {
    opt_lenb = static_lenb = stored_len + 5;
  }
  if (stored_len + 4 <= opt_lenb && buf !== -1) {
    _tr_stored_block$1(s, buf, stored_len, last);
  } else if (s.strategy === Z_FIXED$1 || static_lenb === opt_lenb) {
    send_bits(s, (STATIC_TREES << 1) + (last ? 1 : 0), 3);
    compress_block(s, static_ltree, static_dtree);
  } else {
    send_bits(s, (DYN_TREES << 1) + (last ? 1 : 0), 3);
    send_all_trees(s, s.l_desc.max_code + 1, s.d_desc.max_code + 1, max_blindex + 1);
    compress_block(s, s.dyn_ltree, s.dyn_dtree);
  }
  init_block(s);
  if (last) {
    bi_windup(s);
  }
};
var _tr_tally$1 = (s, dist, lc) => {
  s.pending_buf[s.sym_buf + s.sym_next++] = dist;
  s.pending_buf[s.sym_buf + s.sym_next++] = dist >> 8;
  s.pending_buf[s.sym_buf + s.sym_next++] = lc;
  if (dist === 0) {
    s.dyn_ltree[lc * 2]++;
  } else {
    s.matches++;
    dist--;
    s.dyn_ltree[(_length_code[lc] + LITERALS$1 + 1) * 2]++;
    s.dyn_dtree[d_code(dist) * 2]++;
  }
  return s.sym_next === s.sym_end;
};
var _tr_init_1 = _tr_init$1;
var _tr_stored_block_1 = _tr_stored_block$1;
var _tr_flush_block_1 = _tr_flush_block$1;
var _tr_tally_1 = _tr_tally$1;
var _tr_align_1 = _tr_align$1;
var trees = {
  _tr_init: _tr_init_1,
  _tr_stored_block: _tr_stored_block_1,
  _tr_flush_block: _tr_flush_block_1,
  _tr_tally: _tr_tally_1,
  _tr_align: _tr_align_1
};
var adler32 = (adler, buf, len, pos) => {
  let s1 = adler & 65535 | 0, s2 = adler >>> 16 & 65535 | 0, n = 0;
  while (len !== 0) {
    n = len > 2e3 ? 2e3 : len;
    len -= n;
    do {
      s1 = s1 + buf[pos++] | 0;
      s2 = s2 + s1 | 0;
    } while (--n);
    s1 %= 65521;
    s2 %= 65521;
  }
  return s1 | s2 << 16 | 0;
};
var adler32_1 = adler32;
var makeTable = () => {
  let c, table = [];
  for (var n = 0; n < 256; n++) {
    c = n;
    for (var k = 0; k < 8; k++) {
      c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    }
    table[n] = c;
  }
  return table;
};
var crcTable = new Uint32Array(makeTable());
var crc32 = (crc, buf, len, pos) => {
  const t = crcTable;
  const end = pos + len;
  crc ^= -1;
  for (let i = pos; i < end; i++) {
    crc = crc >>> 8 ^ t[(crc ^ buf[i]) & 255];
  }
  return crc ^ -1;
};
var crc32_1 = crc32;
var messages = {
  2: "need dictionary",
  /* Z_NEED_DICT       2  */
  1: "stream end",
  /* Z_STREAM_END      1  */
  0: "",
  /* Z_OK              0  */
  "-1": "file error",
  /* Z_ERRNO         (-1) */
  "-2": "stream error",
  /* Z_STREAM_ERROR  (-2) */
  "-3": "data error",
  /* Z_DATA_ERROR    (-3) */
  "-4": "insufficient memory",
  /* Z_MEM_ERROR     (-4) */
  "-5": "buffer error",
  /* Z_BUF_ERROR     (-5) */
  "-6": "incompatible version"
  /* Z_VERSION_ERROR (-6) */
};
var constants$2 = {
  /* Allowed flush values; see deflate() and inflate() below for details */
  Z_NO_FLUSH: 0,
  Z_PARTIAL_FLUSH: 1,
  Z_SYNC_FLUSH: 2,
  Z_FULL_FLUSH: 3,
  Z_FINISH: 4,
  Z_BLOCK: 5,
  Z_TREES: 6,
  /* Return codes for the compression/decompression functions. Negative values
  * are errors, positive values are used for special but normal events.
  */
  Z_OK: 0,
  Z_STREAM_END: 1,
  Z_NEED_DICT: 2,
  Z_ERRNO: -1,
  Z_STREAM_ERROR: -2,
  Z_DATA_ERROR: -3,
  Z_MEM_ERROR: -4,
  Z_BUF_ERROR: -5,
  //Z_VERSION_ERROR: -6,
  /* compression levels */
  Z_NO_COMPRESSION: 0,
  Z_BEST_SPEED: 1,
  Z_BEST_COMPRESSION: 9,
  Z_DEFAULT_COMPRESSION: -1,
  Z_FILTERED: 1,
  Z_HUFFMAN_ONLY: 2,
  Z_RLE: 3,
  Z_FIXED: 4,
  Z_DEFAULT_STRATEGY: 0,
  /* Possible values of the data_type field (though see inflate()) */
  Z_BINARY: 0,
  Z_TEXT: 1,
  //Z_ASCII:                1, // = Z_TEXT (deprecated)
  Z_UNKNOWN: 2,
  /* The deflate compression method */
  Z_DEFLATED: 8
  //Z_NULL:                 null // Use -1 or null inline, depending on var type
};
var { _tr_init, _tr_stored_block, _tr_flush_block, _tr_tally, _tr_align } = trees;
var {
  Z_NO_FLUSH: Z_NO_FLUSH$2,
  Z_PARTIAL_FLUSH,
  Z_FULL_FLUSH: Z_FULL_FLUSH$1,
  Z_FINISH: Z_FINISH$3,
  Z_BLOCK: Z_BLOCK$1,
  Z_OK: Z_OK$3,
  Z_STREAM_END: Z_STREAM_END$3,
  Z_STREAM_ERROR: Z_STREAM_ERROR$2,
  Z_DATA_ERROR: Z_DATA_ERROR$2,
  Z_BUF_ERROR: Z_BUF_ERROR$2,
  Z_DEFAULT_COMPRESSION: Z_DEFAULT_COMPRESSION$1,
  Z_FILTERED,
  Z_HUFFMAN_ONLY,
  Z_RLE,
  Z_FIXED,
  Z_DEFAULT_STRATEGY: Z_DEFAULT_STRATEGY$1,
  Z_UNKNOWN,
  Z_DEFLATED: Z_DEFLATED$2
} = constants$2;
var MAX_MEM_LEVEL = 9;
var MAX_WBITS$1 = 15;
var DEF_MEM_LEVEL = 8;
var LENGTH_CODES = 29;
var LITERALS = 256;
var L_CODES = LITERALS + 1 + LENGTH_CODES;
var D_CODES = 30;
var BL_CODES = 19;
var HEAP_SIZE = 2 * L_CODES + 1;
var MAX_BITS = 15;
var MIN_MATCH = 3;
var MAX_MATCH = 258;
var MIN_LOOKAHEAD = MAX_MATCH + MIN_MATCH + 1;
var PRESET_DICT = 32;
var INIT_STATE = 42;
var GZIP_STATE = 57;
var EXTRA_STATE = 69;
var NAME_STATE = 73;
var COMMENT_STATE = 91;
var HCRC_STATE = 103;
var BUSY_STATE = 113;
var FINISH_STATE = 666;
var BS_NEED_MORE = 1;
var BS_BLOCK_DONE = 2;
var BS_FINISH_STARTED = 3;
var BS_FINISH_DONE = 4;
var OS_CODE = 3;
var err = (strm, errorCode) => {
  strm.msg = messages[errorCode];
  return errorCode;
};
var rank = (f) => {
  return f * 2 - (f > 4 ? 9 : 0);
};
var zero = (buf) => {
  let len = buf.length;
  while (--len >= 0) {
    buf[len] = 0;
  }
};
var slide_hash = (s) => {
  let n, m;
  let p;
  let wsize = s.w_size;
  n = s.hash_size;
  p = n;
  do {
    m = s.head[--p];
    s.head[p] = m >= wsize ? m - wsize : 0;
  } while (--n);
  n = wsize;
  p = n;
  do {
    m = s.prev[--p];
    s.prev[p] = m >= wsize ? m - wsize : 0;
  } while (--n);
};
var HASH = (s, prev, data) => (prev << s.hash_shift ^ data) & s.hash_mask;
var INSERT_STRING = (s, str) => {
  let h;
  if (s.legacy_hash) {
    h = s.ins_h = HASH(s, s.ins_h, s.window[str + MIN_MATCH - 1]);
  } else {
    const w = s.window;
    const value = w[str] | w[str + 1] << 8 | w[str + 2] << 16 | w[str + 3] << 24;
    h = s.ins_h = Math.imul(value, 66521) + 66521 >>> 16 & s.hash_mask;
  }
  const hash_head = s.prev[str & s.w_mask] = s.head[h];
  s.head[h] = str;
  return hash_head;
};
var flush_pending = (strm) => {
  const s = strm.state;
  let len = s.pending;
  if (len > strm.avail_out) {
    len = strm.avail_out;
  }
  if (len === 0) {
    return;
  }
  strm.output.set(s.pending_buf.subarray(s.pending_out, s.pending_out + len), strm.next_out);
  strm.next_out += len;
  s.pending_out += len;
  strm.total_out += len;
  strm.avail_out -= len;
  s.pending -= len;
  if (s.pending === 0) {
    s.pending_out = 0;
  }
};
var flush_block_only = (s, last) => {
  _tr_flush_block(s, s.block_start >= 0 ? s.block_start : -1, s.strstart - s.block_start, last);
  s.block_start = s.strstart;
  flush_pending(s.strm);
};
var put_byte = (s, b) => {
  s.pending_buf[s.pending++] = b;
};
var putShortMSB = (s, b) => {
  s.pending_buf[s.pending++] = b >>> 8 & 255;
  s.pending_buf[s.pending++] = b & 255;
};
var read_buf = (strm, buf, start, size) => {
  let len = strm.avail_in;
  if (len > size) {
    len = size;
  }
  if (len === 0) {
    return 0;
  }
  strm.avail_in -= len;
  buf.set(strm.input.subarray(strm.next_in, strm.next_in + len), start);
  if (strm.state.wrap === 1) {
    strm.adler = adler32_1(strm.adler, buf, len, start);
  } else if (strm.state.wrap === 2) {
    strm.adler = crc32_1(strm.adler, buf, len, start);
  }
  strm.next_in += len;
  strm.total_in += len;
  return len;
};
var longest_match = (s, cur_match) => {
  let chain_length = s.max_chain_length;
  let scan = s.strstart;
  let match;
  let len;
  let best_len = s.prev_length;
  let nice_match = s.nice_match;
  const limit = s.strstart > s.w_size - MIN_LOOKAHEAD ? s.strstart - (s.w_size - MIN_LOOKAHEAD) : 0;
  const _win = s.window;
  const wmask = s.w_mask;
  const prev = s.prev;
  const strend = s.strstart + MAX_MATCH;
  let scan_end1 = _win[scan + best_len - 1];
  let scan_end = _win[scan + best_len];
  if (s.prev_length >= s.good_match) {
    chain_length >>= 2;
  }
  if (nice_match > s.lookahead) {
    nice_match = s.lookahead;
  }
  do {
    match = cur_match;
    if (_win[match + best_len] !== scan_end || _win[match + best_len - 1] !== scan_end1 || _win[match] !== _win[scan] || _win[++match] !== _win[scan + 1]) {
      continue;
    }
    scan += 2;
    match++;
    do {
    } while (_win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && _win[++scan] === _win[++match] && scan < strend);
    len = MAX_MATCH - (strend - scan);
    scan = strend - MAX_MATCH;
    if (len > best_len) {
      s.match_start = cur_match;
      best_len = len;
      if (len >= nice_match) {
        break;
      }
      scan_end1 = _win[scan + best_len - 1];
      scan_end = _win[scan + best_len];
    }
  } while ((cur_match = prev[cur_match & wmask]) > limit && --chain_length !== 0);
  if (best_len <= s.lookahead) {
    return best_len;
  }
  return s.lookahead;
};
var fill_window = (s) => {
  const _w_size = s.w_size;
  let n, more, str;
  do {
    more = s.window_size - s.lookahead - s.strstart;
    if (s.strstart >= _w_size + (_w_size - MIN_LOOKAHEAD)) {
      s.window.set(s.window.subarray(_w_size, _w_size + _w_size - more), 0);
      s.match_start -= _w_size;
      s.strstart -= _w_size;
      s.block_start -= _w_size;
      if (s.insert > s.strstart) {
        s.insert = s.strstart;
      }
      slide_hash(s);
      more += _w_size;
    }
    if (s.strm.avail_in === 0) {
      break;
    }
    n = read_buf(s.strm, s.window, s.strstart + s.lookahead, more);
    s.lookahead += n;
    if (!s.legacy_hash) {
      if (s.lookahead + s.insert > MIN_MATCH) {
        str = s.strstart - s.insert;
        while (s.insert) {
          INSERT_STRING(s, str);
          str++;
          s.insert--;
          if (s.lookahead + s.insert <= MIN_MATCH) {
            break;
          }
        }
      }
    } else if (s.lookahead + s.insert >= MIN_MATCH) {
      str = s.strstart - s.insert;
      s.ins_h = s.window[str];
      s.ins_h = HASH(s, s.ins_h, s.window[str + 1]);
      while (s.insert) {
        INSERT_STRING(s, str);
        str++;
        s.insert--;
        if (s.lookahead + s.insert < MIN_MATCH) {
          break;
        }
      }
    }
  } while (s.lookahead < MIN_LOOKAHEAD && s.strm.avail_in !== 0);
};
var deflate_stored = (s, flush) => {
  let min_block = s.pending_buf_size - 5 > s.w_size ? s.w_size : s.pending_buf_size - 5;
  let len, left, have, last = 0;
  let used = s.strm.avail_in;
  do {
    len = 65535;
    have = s.bi_valid + 42 >> 3;
    if (s.strm.avail_out < have) {
      break;
    }
    have = s.strm.avail_out - have;
    left = s.strstart - s.block_start;
    if (len > left + s.strm.avail_in) {
      len = left + s.strm.avail_in;
    }
    if (len > have) {
      len = have;
    }
    if (len < min_block && (len === 0 && flush !== Z_FINISH$3 || flush === Z_NO_FLUSH$2 || len !== left + s.strm.avail_in)) {
      break;
    }
    last = flush === Z_FINISH$3 && len === left + s.strm.avail_in ? 1 : 0;
    _tr_stored_block(s, 0, 0, last);
    s.pending_buf[s.pending - 4] = len;
    s.pending_buf[s.pending - 3] = len >> 8;
    s.pending_buf[s.pending - 2] = ~len;
    s.pending_buf[s.pending - 1] = ~len >> 8;
    flush_pending(s.strm);
    if (left) {
      if (left > len) {
        left = len;
      }
      s.strm.output.set(s.window.subarray(s.block_start, s.block_start + left), s.strm.next_out);
      s.strm.next_out += left;
      s.strm.avail_out -= left;
      s.strm.total_out += left;
      s.block_start += left;
      len -= left;
    }
    if (len) {
      read_buf(s.strm, s.strm.output, s.strm.next_out, len);
      s.strm.next_out += len;
      s.strm.avail_out -= len;
      s.strm.total_out += len;
    }
  } while (last === 0);
  used -= s.strm.avail_in;
  if (used) {
    if (used >= s.w_size) {
      s.matches = 2;
      s.window.set(s.strm.input.subarray(s.strm.next_in - s.w_size, s.strm.next_in), 0);
      s.strstart = s.w_size;
      s.insert = s.strstart;
    } else {
      if (s.window_size - s.strstart <= used) {
        s.strstart -= s.w_size;
        s.window.set(s.window.subarray(s.w_size, s.w_size + s.strstart), 0);
        if (s.matches < 2) {
          s.matches++;
        }
        if (s.insert > s.strstart) {
          s.insert = s.strstart;
        }
      }
      s.window.set(s.strm.input.subarray(s.strm.next_in - used, s.strm.next_in), s.strstart);
      s.strstart += used;
      s.insert += used > s.w_size - s.insert ? s.w_size - s.insert : used;
    }
    s.block_start = s.strstart;
  }
  if (s.high_water < s.strstart) {
    s.high_water = s.strstart;
  }
  if (last) {
    return BS_FINISH_DONE;
  }
  if (flush !== Z_NO_FLUSH$2 && flush !== Z_FINISH$3 && s.strm.avail_in === 0 && s.strstart === s.block_start) {
    return BS_BLOCK_DONE;
  }
  have = s.window_size - s.strstart;
  if (s.strm.avail_in > have && s.block_start >= s.w_size) {
    s.block_start -= s.w_size;
    s.strstart -= s.w_size;
    s.window.set(s.window.subarray(s.w_size, s.w_size + s.strstart), 0);
    if (s.matches < 2) {
      s.matches++;
    }
    have += s.w_size;
    if (s.insert > s.strstart) {
      s.insert = s.strstart;
    }
  }
  if (have > s.strm.avail_in) {
    have = s.strm.avail_in;
  }
  if (have) {
    read_buf(s.strm, s.window, s.strstart, have);
    s.strstart += have;
    s.insert += have > s.w_size - s.insert ? s.w_size - s.insert : have;
  }
  if (s.high_water < s.strstart) {
    s.high_water = s.strstart;
  }
  have = s.bi_valid + 42 >> 3;
  have = s.pending_buf_size - have > 65535 ? 65535 : s.pending_buf_size - have;
  min_block = have > s.w_size ? s.w_size : have;
  left = s.strstart - s.block_start;
  if (left >= min_block || (left || flush === Z_FINISH$3) && flush !== Z_NO_FLUSH$2 && s.strm.avail_in === 0 && left <= have) {
    len = left > have ? have : left;
    last = flush === Z_FINISH$3 && s.strm.avail_in === 0 && len === left ? 1 : 0;
    _tr_stored_block(s, s.block_start, len, last);
    s.block_start += len;
    flush_pending(s.strm);
  }
  return last ? BS_FINISH_STARTED : BS_NEED_MORE;
};
var deflate_fast = (s, flush) => {
  let hash_head;
  let bflush;
  for (; ; ) {
    if (s.lookahead < MIN_LOOKAHEAD) {
      fill_window(s);
      if (s.lookahead < MIN_LOOKAHEAD && flush === Z_NO_FLUSH$2) {
        return BS_NEED_MORE;
      }
      if (s.lookahead === 0) {
        break;
      }
    }
    hash_head = 0;
    if (s.lookahead >= MIN_MATCH) {
      hash_head = INSERT_STRING(s, s.strstart);
    }
    if (hash_head !== 0 && s.strstart - hash_head <= s.w_size - MIN_LOOKAHEAD) {
      s.match_length = longest_match(s, hash_head);
    }
    if (s.match_length >= MIN_MATCH) {
      bflush = _tr_tally(s, s.strstart - s.match_start, s.match_length - MIN_MATCH);
      s.lookahead -= s.match_length;
      if (s.match_length <= s.max_lazy_match && s.lookahead >= MIN_MATCH) {
        s.match_length--;
        do {
          s.strstart++;
          hash_head = INSERT_STRING(s, s.strstart);
        } while (--s.match_length !== 0);
        s.strstart++;
      } else {
        s.strstart += s.match_length;
        s.match_length = 0;
        if (s.legacy_hash) {
          s.ins_h = s.window[s.strstart];
          s.ins_h = HASH(s, s.ins_h, s.window[s.strstart + 1]);
        }
      }
    } else {
      bflush = _tr_tally(s, 0, s.window[s.strstart]);
      s.lookahead--;
      s.strstart++;
    }
    if (bflush) {
      flush_block_only(s, false);
      if (s.strm.avail_out === 0) {
        return BS_NEED_MORE;
      }
    }
  }
  s.insert = s.strstart < MIN_MATCH - 1 ? s.strstart : MIN_MATCH - 1;
  if (flush === Z_FINISH$3) {
    flush_block_only(s, true);
    if (s.strm.avail_out === 0) {
      return BS_FINISH_STARTED;
    }
    return BS_FINISH_DONE;
  }
  if (s.sym_next) {
    flush_block_only(s, false);
    if (s.strm.avail_out === 0) {
      return BS_NEED_MORE;
    }
  }
  return BS_BLOCK_DONE;
};
var deflate_slow = (s, flush) => {
  let hash_head;
  let bflush;
  let max_insert;
  for (; ; ) {
    if (s.lookahead < MIN_LOOKAHEAD) {
      fill_window(s);
      if (s.lookahead < MIN_LOOKAHEAD && flush === Z_NO_FLUSH$2) {
        return BS_NEED_MORE;
      }
      if (s.lookahead === 0) {
        break;
      }
    }
    hash_head = 0;
    if (s.lookahead >= MIN_MATCH) {
      hash_head = INSERT_STRING(s, s.strstart);
    }
    s.prev_length = s.match_length;
    s.prev_match = s.match_start;
    s.match_length = MIN_MATCH - 1;
    if (hash_head !== 0 && s.prev_length < s.max_lazy_match && s.strstart - hash_head <= s.w_size - MIN_LOOKAHEAD) {
      s.match_length = longest_match(s, hash_head);
      if (s.match_length <= 5 && (s.strategy === Z_FILTERED || s.match_length === MIN_MATCH && s.strstart - s.match_start > 4096)) {
        s.match_length = MIN_MATCH - 1;
      }
    }
    if (s.prev_length >= MIN_MATCH && s.match_length <= s.prev_length) {
      max_insert = s.strstart + s.lookahead - MIN_MATCH;
      bflush = _tr_tally(s, s.strstart - 1 - s.prev_match, s.prev_length - MIN_MATCH);
      s.lookahead -= s.prev_length - 1;
      s.prev_length -= 2;
      do {
        if (++s.strstart <= max_insert) {
          hash_head = INSERT_STRING(s, s.strstart);
        }
      } while (--s.prev_length !== 0);
      s.match_available = 0;
      s.match_length = MIN_MATCH - 1;
      s.strstart++;
      if (bflush) {
        flush_block_only(s, false);
        if (s.strm.avail_out === 0) {
          return BS_NEED_MORE;
        }
      }
    } else if (s.match_available) {
      bflush = _tr_tally(s, 0, s.window[s.strstart - 1]);
      if (bflush) {
        flush_block_only(s, false);
      }
      s.strstart++;
      s.lookahead--;
      if (s.strm.avail_out === 0) {
        return BS_NEED_MORE;
      }
    } else {
      s.match_available = 1;
      s.strstart++;
      s.lookahead--;
    }
  }
  if (s.match_available) {
    bflush = _tr_tally(s, 0, s.window[s.strstart - 1]);
    s.match_available = 0;
  }
  s.insert = s.strstart < MIN_MATCH - 1 ? s.strstart : MIN_MATCH - 1;
  if (flush === Z_FINISH$3) {
    flush_block_only(s, true);
    if (s.strm.avail_out === 0) {
      return BS_FINISH_STARTED;
    }
    return BS_FINISH_DONE;
  }
  if (s.sym_next) {
    flush_block_only(s, false);
    if (s.strm.avail_out === 0) {
      return BS_NEED_MORE;
    }
  }
  return BS_BLOCK_DONE;
};
var deflate_rle = (s, flush) => {
  let bflush;
  let prev;
  let scan, strend;
  const _win = s.window;
  for (; ; ) {
    if (s.lookahead <= MAX_MATCH) {
      fill_window(s);
      if (s.lookahead <= MAX_MATCH && flush === Z_NO_FLUSH$2) {
        return BS_NEED_MORE;
      }
      if (s.lookahead === 0) {
        break;
      }
    }
    s.match_length = 0;
    if (s.lookahead >= MIN_MATCH && s.strstart > 0) {
      scan = s.strstart - 1;
      prev = _win[scan];
      if (prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan]) {
        strend = s.strstart + MAX_MATCH;
        do {
        } while (prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && prev === _win[++scan] && scan < strend);
        s.match_length = MAX_MATCH - (strend - scan);
        if (s.match_length > s.lookahead) {
          s.match_length = s.lookahead;
        }
      }
    }
    if (s.match_length >= MIN_MATCH) {
      bflush = _tr_tally(s, 1, s.match_length - MIN_MATCH);
      s.lookahead -= s.match_length;
      s.strstart += s.match_length;
      s.match_length = 0;
    } else {
      bflush = _tr_tally(s, 0, s.window[s.strstart]);
      s.lookahead--;
      s.strstart++;
    }
    if (bflush) {
      flush_block_only(s, false);
      if (s.strm.avail_out === 0) {
        return BS_NEED_MORE;
      }
    }
  }
  s.insert = 0;
  if (flush === Z_FINISH$3) {
    flush_block_only(s, true);
    if (s.strm.avail_out === 0) {
      return BS_FINISH_STARTED;
    }
    return BS_FINISH_DONE;
  }
  if (s.sym_next) {
    flush_block_only(s, false);
    if (s.strm.avail_out === 0) {
      return BS_NEED_MORE;
    }
  }
  return BS_BLOCK_DONE;
};
var deflate_huff = (s, flush) => {
  let bflush;
  for (; ; ) {
    if (s.lookahead === 0) {
      fill_window(s);
      if (s.lookahead === 0) {
        if (flush === Z_NO_FLUSH$2) {
          return BS_NEED_MORE;
        }
        break;
      }
    }
    s.match_length = 0;
    bflush = _tr_tally(s, 0, s.window[s.strstart]);
    s.lookahead--;
    s.strstart++;
    if (bflush) {
      flush_block_only(s, false);
      if (s.strm.avail_out === 0) {
        return BS_NEED_MORE;
      }
    }
  }
  s.insert = 0;
  if (flush === Z_FINISH$3) {
    flush_block_only(s, true);
    if (s.strm.avail_out === 0) {
      return BS_FINISH_STARTED;
    }
    return BS_FINISH_DONE;
  }
  if (s.sym_next) {
    flush_block_only(s, false);
    if (s.strm.avail_out === 0) {
      return BS_NEED_MORE;
    }
  }
  return BS_BLOCK_DONE;
};
function Config(good_length, max_lazy, nice_length, max_chain, func) {
  this.good_length = good_length;
  this.max_lazy = max_lazy;
  this.nice_length = nice_length;
  this.max_chain = max_chain;
  this.func = func;
}
var configuration_table = [
  /*      good lazy nice chain */
  new Config(0, 0, 0, 0, deflate_stored),
  /* 0 store only */
  new Config(4, 4, 8, 4, deflate_fast),
  /* 1 max speed, no lazy matches */
  new Config(4, 5, 16, 8, deflate_fast),
  /* 2 */
  new Config(4, 6, 32, 32, deflate_fast),
  /* 3 */
  new Config(4, 4, 16, 16, deflate_slow),
  /* 4 lazy matches */
  new Config(8, 16, 32, 32, deflate_slow),
  /* 5 */
  new Config(8, 16, 128, 128, deflate_slow),
  /* 6 */
  new Config(8, 32, 128, 256, deflate_slow),
  /* 7 */
  new Config(32, 128, 258, 1024, deflate_slow),
  /* 8 */
  new Config(32, 258, 258, 4096, deflate_slow)
  /* 9 max compression */
];
var lm_init = (s) => {
  s.window_size = 2 * s.w_size;
  zero(s.head);
  s.max_lazy_match = configuration_table[s.level].max_lazy;
  s.good_match = configuration_table[s.level].good_length;
  s.nice_match = configuration_table[s.level].nice_length;
  s.max_chain_length = configuration_table[s.level].max_chain;
  s.strstart = 0;
  s.block_start = 0;
  s.lookahead = 0;
  s.insert = 0;
  s.match_length = s.prev_length = MIN_MATCH - 1;
  s.match_available = 0;
  s.ins_h = 0;
};
function DeflateState() {
  this.strm = null;
  this.status = 0;
  this.pending_buf = null;
  this.pending_buf_size = 0;
  this.pending_out = 0;
  this.pending = 0;
  this.wrap = 0;
  this.gzhead = null;
  this.gzindex = 0;
  this.method = Z_DEFLATED$2;
  this.last_flush = -1;
  this.w_size = 0;
  this.w_bits = 0;
  this.w_mask = 0;
  this.window = null;
  this.window_size = 0;
  this.prev = null;
  this.head = null;
  this.ins_h = 0;
  this.legacy_hash = 0;
  this.hash_size = 0;
  this.hash_bits = 0;
  this.hash_mask = 0;
  this.hash_shift = 0;
  this.block_start = 0;
  this.match_length = 0;
  this.prev_match = 0;
  this.match_available = 0;
  this.strstart = 0;
  this.match_start = 0;
  this.lookahead = 0;
  this.prev_length = 0;
  this.max_chain_length = 0;
  this.max_lazy_match = 0;
  this.level = 0;
  this.strategy = 0;
  this.good_match = 0;
  this.nice_match = 0;
  this.dyn_ltree = new Uint16Array(HEAP_SIZE * 2);
  this.dyn_dtree = new Uint16Array((2 * D_CODES + 1) * 2);
  this.bl_tree = new Uint16Array((2 * BL_CODES + 1) * 2);
  zero(this.dyn_ltree);
  zero(this.dyn_dtree);
  zero(this.bl_tree);
  this.l_desc = null;
  this.d_desc = null;
  this.bl_desc = null;
  this.bl_count = new Uint16Array(MAX_BITS + 1);
  this.heap = new Uint16Array(2 * L_CODES + 1);
  zero(this.heap);
  this.heap_len = 0;
  this.heap_max = 0;
  this.depth = new Uint16Array(2 * L_CODES + 1);
  zero(this.depth);
  this.sym_buf = 0;
  this.lit_bufsize = 0;
  this.sym_next = 0;
  this.sym_end = 0;
  this.opt_len = 0;
  this.static_len = 0;
  this.matches = 0;
  this.insert = 0;
  this.bi_buf = 0;
  this.bi_valid = 0;
}
var deflateStateCheck = (strm) => {
  if (!strm) {
    return 1;
  }
  const s = strm.state;
  if (!s || s.strm !== strm || s.status !== INIT_STATE && //#ifdef GZIP
  s.status !== GZIP_STATE && //#endif
  s.status !== EXTRA_STATE && s.status !== NAME_STATE && s.status !== COMMENT_STATE && s.status !== HCRC_STATE && s.status !== BUSY_STATE && s.status !== FINISH_STATE) {
    return 1;
  }
  return 0;
};
var deflateResetKeep = (strm) => {
  if (deflateStateCheck(strm)) {
    return err(strm, Z_STREAM_ERROR$2);
  }
  strm.total_in = strm.total_out = 0;
  strm.data_type = Z_UNKNOWN;
  const s = strm.state;
  s.pending = 0;
  s.pending_out = 0;
  if (s.wrap < 0) {
    s.wrap = -s.wrap;
  }
  s.status = //#ifdef GZIP
  s.wrap === 2 ? GZIP_STATE : (
    //#endif
    s.wrap ? INIT_STATE : BUSY_STATE
  );
  strm.adler = s.wrap === 2 ? 0 : 1;
  s.last_flush = -2;
  _tr_init(s);
  return Z_OK$3;
};
var deflateReset = (strm) => {
  const ret = deflateResetKeep(strm);
  if (ret === Z_OK$3) {
    lm_init(strm.state);
  }
  return ret;
};
var deflateSetHeader = (strm, head) => {
  if (deflateStateCheck(strm) || strm.state.wrap !== 2) {
    return Z_STREAM_ERROR$2;
  }
  strm.state.gzhead = head;
  return Z_OK$3;
};
var deflateInit2 = (strm, level, method, windowBits, memLevel, strategy, legacyHash) => {
  if (!strm) {
    return Z_STREAM_ERROR$2;
  }
  let wrap = 1;
  if (level === Z_DEFAULT_COMPRESSION$1) {
    level = 6;
  }
  if (windowBits < 0) {
    wrap = 0;
    windowBits = -windowBits;
  } else if (windowBits > 15) {
    wrap = 2;
    windowBits -= 16;
  }
  if (memLevel < 1 || memLevel > MAX_MEM_LEVEL || method !== Z_DEFLATED$2 || windowBits < 8 || windowBits > 15 || level < 0 || level > 9 || strategy < 0 || strategy > Z_FIXED || windowBits === 8 && wrap !== 1) {
    return err(strm, Z_STREAM_ERROR$2);
  }
  if (windowBits === 8) {
    windowBits = 9;
  }
  const s = new DeflateState();
  strm.state = s;
  s.strm = strm;
  s.status = INIT_STATE;
  s.wrap = wrap;
  s.gzhead = null;
  s.w_bits = windowBits;
  s.w_size = 1 << s.w_bits;
  s.w_mask = s.w_size - 1;
  s.legacy_hash = legacyHash ? 1 : 0;
  s.hash_bits = memLevel + 7;
  if (!s.legacy_hash && s.hash_bits < 15) {
    s.hash_bits = 15;
  }
  s.hash_size = 1 << s.hash_bits;
  s.hash_mask = s.hash_size - 1;
  s.hash_shift = ~~((s.hash_bits + MIN_MATCH - 1) / MIN_MATCH);
  s.window = new Uint8Array(s.w_size * 2);
  s.head = new Uint16Array(s.hash_size);
  s.prev = new Uint16Array(s.w_size);
  s.lit_bufsize = 1 << memLevel + 6;
  s.pending_buf_size = s.lit_bufsize * 4;
  s.pending_buf = new Uint8Array(s.pending_buf_size);
  s.sym_buf = s.lit_bufsize;
  s.sym_end = (s.lit_bufsize - 1) * 3;
  s.level = level;
  s.strategy = strategy;
  s.method = method;
  return deflateReset(strm);
};
var deflateInit = (strm, level) => {
  return deflateInit2(strm, level, Z_DEFLATED$2, MAX_WBITS$1, DEF_MEM_LEVEL, Z_DEFAULT_STRATEGY$1);
};
var deflate$2 = (strm, flush) => {
  if (deflateStateCheck(strm) || flush > Z_BLOCK$1 || flush < 0) {
    return strm ? err(strm, Z_STREAM_ERROR$2) : Z_STREAM_ERROR$2;
  }
  const s = strm.state;
  if (!strm.output || strm.avail_in !== 0 && !strm.input || s.status === FINISH_STATE && flush !== Z_FINISH$3) {
    return err(strm, strm.avail_out === 0 ? Z_BUF_ERROR$2 : Z_STREAM_ERROR$2);
  }
  const old_flush = s.last_flush;
  s.last_flush = flush;
  if (s.pending !== 0) {
    flush_pending(strm);
    if (strm.avail_out === 0) {
      s.last_flush = -1;
      return Z_OK$3;
    }
  } else if (strm.avail_in === 0 && rank(flush) <= rank(old_flush) && flush !== Z_FINISH$3) {
    return err(strm, Z_BUF_ERROR$2);
  }
  if (s.status === FINISH_STATE && strm.avail_in !== 0) {
    return err(strm, Z_BUF_ERROR$2);
  }
  if (s.status === INIT_STATE && s.wrap === 0) {
    s.status = BUSY_STATE;
  }
  if (s.status === INIT_STATE) {
    let header = Z_DEFLATED$2 + (s.w_bits - 8 << 4) << 8;
    let level_flags = -1;
    if (s.strategy >= Z_HUFFMAN_ONLY || s.level < 2) {
      level_flags = 0;
    } else if (s.level < 6) {
      level_flags = 1;
    } else if (s.level === 6) {
      level_flags = 2;
    } else {
      level_flags = 3;
    }
    header |= level_flags << 6;
    if (s.strstart !== 0) {
      header |= PRESET_DICT;
    }
    header += 31 - header % 31;
    putShortMSB(s, header);
    if (s.strstart !== 0) {
      putShortMSB(s, strm.adler >>> 16);
      putShortMSB(s, strm.adler & 65535);
    }
    strm.adler = 1;
    s.status = BUSY_STATE;
    flush_pending(strm);
    if (s.pending !== 0) {
      s.last_flush = -1;
      return Z_OK$3;
    }
  }
  if (s.status === GZIP_STATE) {
    strm.adler = 0;
    put_byte(s, 31);
    put_byte(s, 139);
    put_byte(s, 8);
    if (!s.gzhead) {
      put_byte(s, 0);
      put_byte(s, 0);
      put_byte(s, 0);
      put_byte(s, 0);
      put_byte(s, 0);
      put_byte(s, s.level === 9 ? 2 : s.strategy >= Z_HUFFMAN_ONLY || s.level < 2 ? 4 : 0);
      put_byte(s, OS_CODE);
      s.status = BUSY_STATE;
      flush_pending(strm);
      if (s.pending !== 0) {
        s.last_flush = -1;
        return Z_OK$3;
      }
    } else {
      put_byte(
        s,
        (s.gzhead.text ? 1 : 0) + (s.gzhead.hcrc ? 2 : 0) + (!s.gzhead.extra ? 0 : 4) + (!s.gzhead.name ? 0 : 8) + (!s.gzhead.comment ? 0 : 16)
      );
      put_byte(s, s.gzhead.time & 255);
      put_byte(s, s.gzhead.time >> 8 & 255);
      put_byte(s, s.gzhead.time >> 16 & 255);
      put_byte(s, s.gzhead.time >> 24 & 255);
      put_byte(s, s.level === 9 ? 2 : s.strategy >= Z_HUFFMAN_ONLY || s.level < 2 ? 4 : 0);
      put_byte(s, s.gzhead.os & 255);
      if (s.gzhead.extra && s.gzhead.extra.length) {
        put_byte(s, s.gzhead.extra.length & 255);
        put_byte(s, s.gzhead.extra.length >> 8 & 255);
      }
      if (s.gzhead.hcrc) {
        strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending, 0);
      }
      s.gzindex = 0;
      s.status = EXTRA_STATE;
    }
  }
  if (s.status === EXTRA_STATE) {
    if (s.gzhead.extra) {
      let beg = s.pending;
      let left = (s.gzhead.extra.length & 65535) - s.gzindex;
      while (s.pending + left > s.pending_buf_size) {
        let copy = s.pending_buf_size - s.pending;
        s.pending_buf.set(s.gzhead.extra.subarray(s.gzindex, s.gzindex + copy), s.pending);
        s.pending = s.pending_buf_size;
        if (s.gzhead.hcrc && s.pending > beg) {
          strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
        }
        s.gzindex += copy;
        flush_pending(strm);
        if (s.pending !== 0) {
          s.last_flush = -1;
          return Z_OK$3;
        }
        beg = 0;
        left -= copy;
      }
      let gzhead_extra = new Uint8Array(s.gzhead.extra);
      s.pending_buf.set(gzhead_extra.subarray(s.gzindex, s.gzindex + left), s.pending);
      s.pending += left;
      if (s.gzhead.hcrc && s.pending > beg) {
        strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
      }
      s.gzindex = 0;
    }
    s.status = NAME_STATE;
  }
  if (s.status === NAME_STATE) {
    if (s.gzhead.name) {
      let beg = s.pending;
      let val;
      do {
        if (s.pending === s.pending_buf_size) {
          if (s.gzhead.hcrc && s.pending > beg) {
            strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
          }
          flush_pending(strm);
          if (s.pending !== 0) {
            s.last_flush = -1;
            return Z_OK$3;
          }
          beg = 0;
        }
        if (s.gzindex < s.gzhead.name.length) {
          val = s.gzhead.name.charCodeAt(s.gzindex++) & 255;
        } else {
          val = 0;
        }
        put_byte(s, val);
      } while (val !== 0);
      if (s.gzhead.hcrc && s.pending > beg) {
        strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
      }
      s.gzindex = 0;
    }
    s.status = COMMENT_STATE;
  }
  if (s.status === COMMENT_STATE) {
    if (s.gzhead.comment) {
      let beg = s.pending;
      let val;
      do {
        if (s.pending === s.pending_buf_size) {
          if (s.gzhead.hcrc && s.pending > beg) {
            strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
          }
          flush_pending(strm);
          if (s.pending !== 0) {
            s.last_flush = -1;
            return Z_OK$3;
          }
          beg = 0;
        }
        if (s.gzindex < s.gzhead.comment.length) {
          val = s.gzhead.comment.charCodeAt(s.gzindex++) & 255;
        } else {
          val = 0;
        }
        put_byte(s, val);
      } while (val !== 0);
      if (s.gzhead.hcrc && s.pending > beg) {
        strm.adler = crc32_1(strm.adler, s.pending_buf, s.pending - beg, beg);
      }
    }
    s.status = HCRC_STATE;
  }
  if (s.status === HCRC_STATE) {
    if (s.gzhead.hcrc) {
      if (s.pending + 2 > s.pending_buf_size) {
        flush_pending(strm);
        if (s.pending !== 0) {
          s.last_flush = -1;
          return Z_OK$3;
        }
      }
      put_byte(s, strm.adler & 255);
      put_byte(s, strm.adler >> 8 & 255);
      strm.adler = 0;
    }
    s.status = BUSY_STATE;
    flush_pending(strm);
    if (s.pending !== 0) {
      s.last_flush = -1;
      return Z_OK$3;
    }
  }
  if (strm.avail_in !== 0 || s.lookahead !== 0 || flush !== Z_NO_FLUSH$2 && s.status !== FINISH_STATE) {
    let bstate = s.level === 0 ? deflate_stored(s, flush) : s.strategy === Z_HUFFMAN_ONLY ? deflate_huff(s, flush) : s.strategy === Z_RLE ? deflate_rle(s, flush) : configuration_table[s.level].func(s, flush);
    if (bstate === BS_FINISH_STARTED || bstate === BS_FINISH_DONE) {
      s.status = FINISH_STATE;
    }
    if (bstate === BS_NEED_MORE || bstate === BS_FINISH_STARTED) {
      if (strm.avail_out === 0) {
        s.last_flush = -1;
      }
      return Z_OK$3;
    }
    if (bstate === BS_BLOCK_DONE) {
      if (flush === Z_PARTIAL_FLUSH) {
        _tr_align(s);
      } else if (flush !== Z_BLOCK$1) {
        _tr_stored_block(s, 0, 0, false);
        if (flush === Z_FULL_FLUSH$1) {
          zero(s.head);
          if (s.lookahead === 0) {
            s.strstart = 0;
            s.block_start = 0;
            s.insert = 0;
          }
        }
      }
      flush_pending(strm);
      if (strm.avail_out === 0) {
        s.last_flush = -1;
        return Z_OK$3;
      }
    }
  }
  if (flush !== Z_FINISH$3) {
    return Z_OK$3;
  }
  if (s.wrap <= 0) {
    return Z_STREAM_END$3;
  }
  if (s.wrap === 2) {
    put_byte(s, strm.adler & 255);
    put_byte(s, strm.adler >> 8 & 255);
    put_byte(s, strm.adler >> 16 & 255);
    put_byte(s, strm.adler >> 24 & 255);
    put_byte(s, strm.total_in & 255);
    put_byte(s, strm.total_in >> 8 & 255);
    put_byte(s, strm.total_in >> 16 & 255);
    put_byte(s, strm.total_in >> 24 & 255);
  } else {
    putShortMSB(s, strm.adler >>> 16);
    putShortMSB(s, strm.adler & 65535);
  }
  flush_pending(strm);
  if (s.wrap > 0) {
    s.wrap = -s.wrap;
  }
  return s.pending !== 0 ? Z_OK$3 : Z_STREAM_END$3;
};
var deflateEnd = (strm) => {
  if (deflateStateCheck(strm)) {
    return Z_STREAM_ERROR$2;
  }
  const status = strm.state.status;
  strm.state = null;
  return status === BUSY_STATE ? err(strm, Z_DATA_ERROR$2) : Z_OK$3;
};
var deflateSetDictionary = (strm, dictionary) => {
  let dictLength = dictionary.length;
  if (deflateStateCheck(strm)) {
    return Z_STREAM_ERROR$2;
  }
  const s = strm.state;
  const wrap = s.wrap;
  if (wrap === 2 || wrap === 1 && s.status !== INIT_STATE || s.lookahead) {
    return Z_STREAM_ERROR$2;
  }
  if (wrap === 1) {
    strm.adler = adler32_1(strm.adler, dictionary, dictLength, 0);
  }
  s.wrap = 0;
  if (dictLength >= s.w_size) {
    if (wrap === 0) {
      zero(s.head);
      s.strstart = 0;
      s.block_start = 0;
      s.insert = 0;
    }
    let tmpDict = new Uint8Array(s.w_size);
    tmpDict.set(dictionary.subarray(dictLength - s.w_size, dictLength), 0);
    dictionary = tmpDict;
    dictLength = s.w_size;
  }
  const avail = strm.avail_in;
  const next = strm.next_in;
  const input = strm.input;
  strm.avail_in = dictLength;
  strm.next_in = 0;
  strm.input = dictionary;
  fill_window(s);
  while (s.lookahead >= MIN_MATCH) {
    let str = s.strstart;
    let n = s.lookahead - (MIN_MATCH - 1);
    do {
      INSERT_STRING(s, str);
      str++;
    } while (--n);
    s.strstart = str;
    s.lookahead = MIN_MATCH - 1;
    fill_window(s);
  }
  s.strstart += s.lookahead;
  s.block_start = s.strstart;
  s.insert = s.lookahead;
  s.lookahead = 0;
  s.match_length = s.prev_length = MIN_MATCH - 1;
  s.match_available = 0;
  strm.next_in = next;
  strm.input = input;
  strm.avail_in = avail;
  s.wrap = wrap;
  return Z_OK$3;
};
var deflateInit_1 = deflateInit;
var deflateInit2_1 = deflateInit2;
var deflateReset_1 = deflateReset;
var deflateResetKeep_1 = deflateResetKeep;
var deflateSetHeader_1 = deflateSetHeader;
var deflate_2$1 = deflate$2;
var deflateEnd_1 = deflateEnd;
var deflateSetDictionary_1 = deflateSetDictionary;
var deflateInfo = "pako deflate (from Nodeca project)";
var deflate_1$2 = {
  deflateInit: deflateInit_1,
  deflateInit2: deflateInit2_1,
  deflateReset: deflateReset_1,
  deflateResetKeep: deflateResetKeep_1,
  deflateSetHeader: deflateSetHeader_1,
  deflate: deflate_2$1,
  deflateEnd: deflateEnd_1,
  deflateSetDictionary: deflateSetDictionary_1,
  deflateInfo
};
var _has = (obj, key) => {
  return Object.prototype.hasOwnProperty.call(obj, key);
};
var assign = function(obj) {
  const sources = Array.prototype.slice.call(arguments, 1);
  while (sources.length) {
    const source = sources.shift();
    if (!source) {
      continue;
    }
    if (typeof source !== "object") {
      throw new TypeError(source + "must be non-object");
    }
    for (const p in source) {
      if (_has(source, p)) {
        obj[p] = source[p];
      }
    }
  }
  return obj;
};
var flattenChunks = (chunks) => {
  let len = 0;
  for (let i = 0, l = chunks.length; i < l; i++) {
    len += chunks[i].length;
  }
  const result = new Uint8Array(len);
  for (let i = 0, pos = 0, l = chunks.length; i < l; i++) {
    let chunk = chunks[i];
    result.set(chunk, pos);
    pos += chunk.length;
  }
  return result;
};
var common = {
  assign,
  flattenChunks
};
var STR_APPLY_UIA_OK = true;
try {
  String.fromCharCode.apply(null, new Uint8Array(1));
} catch (__) {
  STR_APPLY_UIA_OK = false;
}
var _utf8len = new Uint8Array(256);
for (let q = 0; q < 256; q++) {
  _utf8len[q] = q >= 252 ? 6 : q >= 248 ? 5 : q >= 240 ? 4 : q >= 224 ? 3 : q >= 192 ? 2 : 1;
}
_utf8len[254] = _utf8len[255] = 1;
var string2buf = (str) => {
  if (typeof TextEncoder === "function" && TextEncoder.prototype.encode) {
    return new TextEncoder().encode(str);
  }
  let buf, c, c2, m_pos, i, str_len = str.length, buf_len = 0;
  for (m_pos = 0; m_pos < str_len; m_pos++) {
    c = str.charCodeAt(m_pos);
    if ((c & 64512) === 55296 && m_pos + 1 < str_len) {
      c2 = str.charCodeAt(m_pos + 1);
      if ((c2 & 64512) === 56320) {
        c = 65536 + (c - 55296 << 10) + (c2 - 56320);
        m_pos++;
      }
    }
    buf_len += c < 128 ? 1 : c < 2048 ? 2 : c < 65536 ? 3 : 4;
  }
  buf = new Uint8Array(buf_len);
  for (i = 0, m_pos = 0; i < buf_len; m_pos++) {
    c = str.charCodeAt(m_pos);
    if ((c & 64512) === 55296 && m_pos + 1 < str_len) {
      c2 = str.charCodeAt(m_pos + 1);
      if ((c2 & 64512) === 56320) {
        c = 65536 + (c - 55296 << 10) + (c2 - 56320);
        m_pos++;
      }
    }
    if (c < 128) {
      buf[i++] = c;
    } else if (c < 2048) {
      buf[i++] = 192 | c >>> 6;
      buf[i++] = 128 | c & 63;
    } else if (c < 65536) {
      buf[i++] = 224 | c >>> 12;
      buf[i++] = 128 | c >>> 6 & 63;
      buf[i++] = 128 | c & 63;
    } else {
      buf[i++] = 240 | c >>> 18;
      buf[i++] = 128 | c >>> 12 & 63;
      buf[i++] = 128 | c >>> 6 & 63;
      buf[i++] = 128 | c & 63;
    }
  }
  return buf;
};
var buf2binstring = (buf, len) => {
  if (len < 65534) {
    if (buf.subarray && STR_APPLY_UIA_OK) {
      return String.fromCharCode.apply(null, buf.length === len ? buf : buf.subarray(0, len));
    }
  }
  let result = "";
  for (let i = 0; i < len; i++) {
    result += String.fromCharCode(buf[i]);
  }
  return result;
};
var buf2string = (buf, max) => {
  const len = max || buf.length;
  if (typeof TextDecoder === "function" && TextDecoder.prototype.decode) {
    return new TextDecoder().decode(buf.subarray(0, max));
  }
  let i, out;
  const utf16buf = new Array(len * 2);
  for (out = 0, i = 0; i < len; ) {
    let c = buf[i++];
    if (c < 128) {
      utf16buf[out++] = c;
      continue;
    }
    let c_len = _utf8len[c];
    if (c_len > 4) {
      utf16buf[out++] = 65533;
      i += c_len - 1;
      continue;
    }
    c &= c_len === 2 ? 31 : c_len === 3 ? 15 : 7;
    while (c_len > 1 && i < len) {
      c = c << 6 | buf[i++] & 63;
      c_len--;
    }
    if (c_len > 1) {
      utf16buf[out++] = 65533;
      continue;
    }
    if (c < 65536) {
      utf16buf[out++] = c;
    } else {
      c -= 65536;
      utf16buf[out++] = 55296 | c >> 10 & 1023;
      utf16buf[out++] = 56320 | c & 1023;
    }
  }
  return buf2binstring(utf16buf, out);
};
var utf8border = (buf, max) => {
  max = max || buf.length;
  if (max > buf.length) {
    max = buf.length;
  }
  let pos = max - 1;
  while (pos >= 0 && (buf[pos] & 192) === 128) {
    pos--;
  }
  if (pos < 0) {
    return max;
  }
  if (pos === 0) {
    return max;
  }
  return pos + _utf8len[buf[pos]] > max ? pos : max;
};
var strings = {
  string2buf,
  buf2string,
  utf8border
};
function ZStream() {
  this.input = null;
  this.next_in = 0;
  this.avail_in = 0;
  this.total_in = 0;
  this.output = null;
  this.next_out = 0;
  this.avail_out = 0;
  this.total_out = 0;
  this.msg = "";
  this.state = null;
  this.data_type = 2;
  this.adler = 0;
}
var zstream = ZStream;
var toString$1 = Object.prototype.toString;
var {
  Z_NO_FLUSH: Z_NO_FLUSH$1,
  Z_SYNC_FLUSH,
  Z_FULL_FLUSH,
  Z_FINISH: Z_FINISH$2,
  Z_OK: Z_OK$2,
  Z_STREAM_END: Z_STREAM_END$2,
  Z_DEFAULT_COMPRESSION,
  Z_DEFAULT_STRATEGY,
  Z_DEFLATED: Z_DEFLATED$1
} = constants$2;
var defaultOptions$1 = {
  level: Z_DEFAULT_COMPRESSION,
  method: Z_DEFLATED$1,
  chunkSize: 16384,
  windowBits: 15,
  memLevel: 8,
  strategy: Z_DEFAULT_STRATEGY,
  legacyHash: true
};
function Deflate$1(options) {
  this.options = common.assign({}, defaultOptions$1, options || {});
  let opt = this.options;
  if (opt.raw && opt.windowBits > 0) {
    opt.windowBits = -opt.windowBits;
  } else if (opt.gzip && opt.windowBits > 0 && opt.windowBits < 16) {
    opt.windowBits += 16;
  }
  this.err = 0;
  this.msg = "";
  this.ended = false;
  this.chunks = [];
  this.strm = new zstream();
  this.strm.avail_out = 0;
  let status = deflate_1$2.deflateInit2(
    this.strm,
    opt.level,
    opt.method,
    opt.windowBits,
    opt.memLevel,
    opt.strategy,
    opt.legacyHash
  );
  if (status !== Z_OK$2) {
    throw new Error(messages[status]);
  }
  if (opt.header) {
    deflate_1$2.deflateSetHeader(this.strm, opt.header);
  }
  if (opt.dictionary) {
    let dict;
    if (typeof opt.dictionary === "string") {
      dict = strings.string2buf(opt.dictionary);
    } else if (toString$1.call(opt.dictionary) === "[object ArrayBuffer]") {
      dict = new Uint8Array(opt.dictionary);
    } else {
      dict = opt.dictionary;
    }
    status = deflate_1$2.deflateSetDictionary(this.strm, dict);
    if (status !== Z_OK$2) {
      throw new Error(messages[status]);
    }
    this._dict_set = true;
  }
}
Deflate$1.prototype.push = function(data, flush_mode) {
  const strm = this.strm;
  const chunkSize = this.options.chunkSize;
  let status, _flush_mode;
  if (this.ended) {
    return false;
  }
  if (flush_mode === ~~flush_mode) _flush_mode = flush_mode;
  else _flush_mode = flush_mode === true ? Z_FINISH$2 : Z_NO_FLUSH$1;
  if (typeof data === "string") {
    strm.input = strings.string2buf(data);
  } else if (toString$1.call(data) === "[object ArrayBuffer]") {
    strm.input = new Uint8Array(data);
  } else {
    strm.input = data;
  }
  strm.next_in = 0;
  strm.avail_in = strm.input.length;
  for (; ; ) {
    if (strm.avail_out === 0) {
      strm.output = new Uint8Array(chunkSize);
      strm.next_out = 0;
      strm.avail_out = chunkSize;
    }
    if ((_flush_mode === Z_SYNC_FLUSH || _flush_mode === Z_FULL_FLUSH) && strm.avail_out <= 6) {
      this.onData(strm.output.subarray(0, strm.next_out));
      strm.avail_out = 0;
      continue;
    }
    status = deflate_1$2.deflate(strm, _flush_mode);
    if (status === Z_STREAM_END$2) {
      if (strm.next_out > 0) {
        this.onData(strm.output.subarray(0, strm.next_out));
      }
      status = deflate_1$2.deflateEnd(this.strm);
      this.onEnd(status);
      this.ended = true;
      return status === Z_OK$2;
    }
    if (strm.avail_out === 0) {
      this.onData(strm.output);
      continue;
    }
    if (_flush_mode > 0 && strm.next_out > 0) {
      this.onData(strm.output.subarray(0, strm.next_out));
      strm.avail_out = 0;
      continue;
    }
    if (strm.avail_in === 0) break;
  }
  return true;
};
Deflate$1.prototype.onData = function(chunk) {
  this.chunks.push(chunk);
};
Deflate$1.prototype.onEnd = function(status) {
  if (status === Z_OK$2) {
    this.result = common.flattenChunks(this.chunks);
  }
  this.chunks = [];
  this.err = status;
  this.msg = this.strm.msg;
};
function deflate$1(input, options) {
  const deflator = new Deflate$1(options);
  deflator.push(input, true);
  if (deflator.err) {
    throw deflator.msg || messages[deflator.err];
  }
  return deflator.result;
}
function deflateRaw$1(input, options) {
  options = options || {};
  options.raw = true;
  return deflate$1(input, options);
}
function gzip$1(input, options) {
  options = options || {};
  options.gzip = true;
  return deflate$1(input, options);
}
var Deflate_1$1 = Deflate$1;
var deflate_2 = deflate$1;
var deflateRaw_1$1 = deflateRaw$1;
var gzip_1$1 = gzip$1;
var constants$1 = constants$2;
var deflate_1$1 = {
  Deflate: Deflate_1$1,
  deflate: deflate_2,
  deflateRaw: deflateRaw_1$1,
  gzip: gzip_1$1,
  constants: constants$1
};
var BAD$1 = 16209;
var TYPE$1 = 16191;
var inffast = function inflate_fast(strm, start) {
  let _in;
  let last;
  let _out;
  let beg;
  let end;
  let dmax;
  let wsize;
  let whave;
  let wnext;
  let s_window;
  let hold;
  let bits;
  let lcode;
  let dcode;
  let lmask;
  let dmask;
  let here;
  let op;
  let len;
  let dist;
  let from;
  let from_source;
  let input, output;
  const state = strm.state;
  _in = strm.next_in;
  input = strm.input;
  last = _in + (strm.avail_in - 5);
  _out = strm.next_out;
  output = strm.output;
  beg = _out - (start - strm.avail_out);
  end = _out + (strm.avail_out - 257);
  dmax = state.dmax;
  wsize = state.wsize;
  whave = state.whave;
  wnext = state.wnext;
  s_window = state.window;
  hold = state.hold;
  bits = state.bits;
  lcode = state.lencode;
  dcode = state.distcode;
  lmask = (1 << state.lenbits) - 1;
  dmask = (1 << state.distbits) - 1;
  top:
    do {
      if (bits < 15) {
        hold += input[_in++] << bits;
        bits += 8;
        hold += input[_in++] << bits;
        bits += 8;
      }
      here = lcode[hold & lmask];
      dolen:
        for (; ; ) {
          op = here >>> 24;
          hold >>>= op;
          bits -= op;
          op = here >>> 16 & 255;
          if (op === 0) {
            output[_out++] = here & 65535;
          } else if (op & 16) {
            len = here & 65535;
            op &= 15;
            if (op) {
              if (bits < op) {
                hold += input[_in++] << bits;
                bits += 8;
              }
              len += hold & (1 << op) - 1;
              hold >>>= op;
              bits -= op;
            }
            if (bits < 15) {
              hold += input[_in++] << bits;
              bits += 8;
              hold += input[_in++] << bits;
              bits += 8;
            }
            here = dcode[hold & dmask];
            dodist:
              for (; ; ) {
                op = here >>> 24;
                hold >>>= op;
                bits -= op;
                op = here >>> 16 & 255;
                if (op & 16) {
                  dist = here & 65535;
                  op &= 15;
                  if (bits < op) {
                    hold += input[_in++] << bits;
                    bits += 8;
                    if (bits < op) {
                      hold += input[_in++] << bits;
                      bits += 8;
                    }
                  }
                  dist += hold & (1 << op) - 1;
                  if (dist > dmax) {
                    strm.msg = "invalid distance too far back";
                    state.mode = BAD$1;
                    break top;
                  }
                  hold >>>= op;
                  bits -= op;
                  op = _out - beg;
                  if (dist > op) {
                    op = dist - op;
                    if (op > whave) {
                      if (state.sane) {
                        strm.msg = "invalid distance too far back";
                        state.mode = BAD$1;
                        break top;
                      }
                    }
                    from = 0;
                    from_source = s_window;
                    if (wnext === 0) {
                      from += wsize - op;
                      if (op < len) {
                        len -= op;
                        do {
                          output[_out++] = s_window[from++];
                        } while (--op);
                        from = _out - dist;
                        from_source = output;
                      }
                    } else if (wnext < op) {
                      from += wsize + wnext - op;
                      op -= wnext;
                      if (op < len) {
                        len -= op;
                        do {
                          output[_out++] = s_window[from++];
                        } while (--op);
                        from = 0;
                        if (wnext < len) {
                          op = wnext;
                          len -= op;
                          do {
                            output[_out++] = s_window[from++];
                          } while (--op);
                          from = _out - dist;
                          from_source = output;
                        }
                      }
                    } else {
                      from += wnext - op;
                      if (op < len) {
                        len -= op;
                        do {
                          output[_out++] = s_window[from++];
                        } while (--op);
                        from = _out - dist;
                        from_source = output;
                      }
                    }
                    while (len > 2) {
                      output[_out++] = from_source[from++];
                      output[_out++] = from_source[from++];
                      output[_out++] = from_source[from++];
                      len -= 3;
                    }
                    if (len) {
                      output[_out++] = from_source[from++];
                      if (len > 1) {
                        output[_out++] = from_source[from++];
                      }
                    }
                  } else {
                    from = _out - dist;
                    do {
                      output[_out++] = output[from++];
                      output[_out++] = output[from++];
                      output[_out++] = output[from++];
                      len -= 3;
                    } while (len > 2);
                    if (len) {
                      output[_out++] = output[from++];
                      if (len > 1) {
                        output[_out++] = output[from++];
                      }
                    }
                  }
                } else if ((op & 64) === 0) {
                  here = dcode[(here & 65535) + (hold & (1 << op) - 1)];
                  continue dodist;
                } else {
                  strm.msg = "invalid distance code";
                  state.mode = BAD$1;
                  break top;
                }
                break;
              }
          } else if ((op & 64) === 0) {
            here = lcode[(here & 65535) + (hold & (1 << op) - 1)];
            continue dolen;
          } else if (op & 32) {
            state.mode = TYPE$1;
            break top;
          } else {
            strm.msg = "invalid literal/length code";
            state.mode = BAD$1;
            break top;
          }
          break;
        }
    } while (_in < last && _out < end);
  len = bits >> 3;
  _in -= len;
  bits -= len << 3;
  hold &= (1 << bits) - 1;
  strm.next_in = _in;
  strm.next_out = _out;
  strm.avail_in = _in < last ? 5 + (last - _in) : 5 - (_in - last);
  strm.avail_out = _out < end ? 257 + (end - _out) : 257 - (_out - end);
  state.hold = hold;
  state.bits = bits;
  return;
};
var MAXBITS = 15;
var ENOUGH_LENS$1 = 852;
var ENOUGH_DISTS$1 = 592;
var CODES$1 = 0;
var LENS$1 = 1;
var DISTS$1 = 2;
var lbase = new Uint16Array([
  /* Length codes 257..285 base */
  3,
  4,
  5,
  6,
  7,
  8,
  9,
  10,
  11,
  13,
  15,
  17,
  19,
  23,
  27,
  31,
  35,
  43,
  51,
  59,
  67,
  83,
  99,
  115,
  131,
  163,
  195,
  227,
  258,
  0,
  0
]);
var lext = new Uint8Array([
  /* Length codes 257..285 extra */
  16,
  16,
  16,
  16,
  16,
  16,
  16,
  16,
  17,
  17,
  17,
  17,
  18,
  18,
  18,
  18,
  19,
  19,
  19,
  19,
  20,
  20,
  20,
  20,
  21,
  21,
  21,
  21,
  16,
  199,
  75
]);
var dbase = new Uint16Array([
  /* Distance codes 0..29 base */
  1,
  2,
  3,
  4,
  5,
  7,
  9,
  13,
  17,
  25,
  33,
  49,
  65,
  97,
  129,
  193,
  257,
  385,
  513,
  769,
  1025,
  1537,
  2049,
  3073,
  4097,
  6145,
  8193,
  12289,
  16385,
  24577,
  0,
  0
]);
var dext = new Uint8Array([
  /* Distance codes 0..29 extra */
  16,
  16,
  16,
  16,
  17,
  17,
  18,
  18,
  19,
  19,
  20,
  20,
  21,
  21,
  22,
  22,
  23,
  23,
  24,
  24,
  25,
  25,
  26,
  26,
  27,
  27,
  28,
  28,
  29,
  29,
  64,
  64
]);
var inflate_table = (type, lens, lens_index, codes, table, table_index, work, opts) => {
  const bits = opts.bits;
  let len = 0;
  let sym = 0;
  let min = 0, max = 0;
  let root = 0;
  let curr = 0;
  let drop = 0;
  let left = 0;
  let used = 0;
  let huff = 0;
  let incr;
  let fill;
  let low;
  let mask;
  let next;
  let base = null;
  let match;
  const count = new Uint16Array(MAXBITS + 1);
  const offs = new Uint16Array(MAXBITS + 1);
  let extra = null;
  let here_bits, here_op, here_val;
  for (len = 0; len <= MAXBITS; len++) {
    count[len] = 0;
  }
  for (sym = 0; sym < codes; sym++) {
    count[lens[lens_index + sym]]++;
  }
  root = bits;
  for (max = MAXBITS; max >= 1; max--) {
    if (count[max] !== 0) {
      break;
    }
  }
  if (root > max) {
    root = max;
  }
  if (max === 0) {
    table[table_index++] = 1 << 24 | 64 << 16 | 0;
    table[table_index++] = 1 << 24 | 64 << 16 | 0;
    opts.bits = 1;
    return 0;
  }
  for (min = 1; min < max; min++) {
    if (count[min] !== 0) {
      break;
    }
  }
  if (root < min) {
    root = min;
  }
  left = 1;
  for (len = 1; len <= MAXBITS; len++) {
    left <<= 1;
    left -= count[len];
    if (left < 0) {
      return -1;
    }
  }
  if (left > 0 && (type === CODES$1 || max !== 1)) {
    return -1;
  }
  offs[1] = 0;
  for (len = 1; len < MAXBITS; len++) {
    offs[len + 1] = offs[len] + count[len];
  }
  for (sym = 0; sym < codes; sym++) {
    if (lens[lens_index + sym] !== 0) {
      work[offs[lens[lens_index + sym]]++] = sym;
    }
  }
  if (type === CODES$1) {
    base = extra = work;
    match = 20;
  } else if (type === LENS$1) {
    base = lbase;
    extra = lext;
    match = 257;
  } else {
    base = dbase;
    extra = dext;
    match = 0;
  }
  huff = 0;
  sym = 0;
  len = min;
  next = table_index;
  curr = root;
  drop = 0;
  low = -1;
  used = 1 << root;
  mask = used - 1;
  if (type === LENS$1 && used > ENOUGH_LENS$1 || type === DISTS$1 && used > ENOUGH_DISTS$1) {
    return 1;
  }
  for (; ; ) {
    here_bits = len - drop;
    if (work[sym] + 1 < match) {
      here_op = 0;
      here_val = work[sym];
    } else if (work[sym] >= match) {
      here_op = extra[work[sym] - match];
      here_val = base[work[sym] - match];
    } else {
      here_op = 32 + 64;
      here_val = 0;
    }
    incr = 1 << len - drop;
    fill = 1 << curr;
    min = fill;
    do {
      fill -= incr;
      table[next + (huff >> drop) + fill] = here_bits << 24 | here_op << 16 | here_val | 0;
    } while (fill !== 0);
    incr = 1 << len - 1;
    while (huff & incr) {
      incr >>= 1;
    }
    if (incr !== 0) {
      huff &= incr - 1;
      huff += incr;
    } else {
      huff = 0;
    }
    sym++;
    if (--count[len] === 0) {
      if (len === max) {
        break;
      }
      len = lens[lens_index + work[sym]];
    }
    if (len > root && (huff & mask) !== low) {
      if (drop === 0) {
        drop = root;
      }
      next += min;
      curr = len - drop;
      left = 1 << curr;
      while (curr + drop < max) {
        left -= count[curr + drop];
        if (left <= 0) {
          break;
        }
        curr++;
        left <<= 1;
      }
      used += 1 << curr;
      if (type === LENS$1 && used > ENOUGH_LENS$1 || type === DISTS$1 && used > ENOUGH_DISTS$1) {
        return 1;
      }
      low = huff & mask;
      table[low] = root << 24 | curr << 16 | next - table_index | 0;
    }
  }
  if (huff !== 0) {
    table[next + huff] = len - drop << 24 | 64 << 16 | 0;
  }
  opts.bits = root;
  return 0;
};
var inftrees = inflate_table;
var CODES = 0;
var LENS = 1;
var DISTS = 2;
var {
  Z_FINISH: Z_FINISH$1,
  Z_BLOCK,
  Z_TREES,
  Z_OK: Z_OK$1,
  Z_STREAM_END: Z_STREAM_END$1,
  Z_NEED_DICT: Z_NEED_DICT$1,
  Z_STREAM_ERROR: Z_STREAM_ERROR$1,
  Z_DATA_ERROR: Z_DATA_ERROR$1,
  Z_MEM_ERROR: Z_MEM_ERROR$1,
  Z_BUF_ERROR: Z_BUF_ERROR$1,
  Z_DEFLATED
} = constants$2;
var HEAD = 16180;
var FLAGS = 16181;
var TIME = 16182;
var OS = 16183;
var EXLEN = 16184;
var EXTRA = 16185;
var NAME = 16186;
var COMMENT = 16187;
var HCRC = 16188;
var DICTID = 16189;
var DICT = 16190;
var TYPE = 16191;
var TYPEDO = 16192;
var STORED = 16193;
var COPY_ = 16194;
var COPY = 16195;
var TABLE = 16196;
var LENLENS = 16197;
var CODELENS = 16198;
var LEN_ = 16199;
var LEN = 16200;
var LENEXT = 16201;
var DIST = 16202;
var DISTEXT = 16203;
var MATCH = 16204;
var LIT = 16205;
var CHECK = 16206;
var LENGTH = 16207;
var DONE = 16208;
var BAD = 16209;
var MEM = 16210;
var SYNC = 16211;
var ENOUGH_LENS = 852;
var ENOUGH_DISTS = 592;
var MAX_WBITS = 15;
var DEF_WBITS = MAX_WBITS;
var zswap32 = (q) => {
  return (q >>> 24 & 255) + (q >>> 8 & 65280) + ((q & 65280) << 8) + ((q & 255) << 24);
};
function InflateState() {
  this.strm = null;
  this.mode = 0;
  this.last = false;
  this.wrap = 0;
  this.havedict = false;
  this.flags = 0;
  this.dmax = 0;
  this.check = 0;
  this.total = 0;
  this.head = null;
  this.wbits = 0;
  this.wsize = 0;
  this.whave = 0;
  this.wnext = 0;
  this.window = null;
  this.hold = 0;
  this.bits = 0;
  this.length = 0;
  this.offset = 0;
  this.extra = 0;
  this.lencode = null;
  this.distcode = null;
  this.lenbits = 0;
  this.distbits = 0;
  this.ncode = 0;
  this.nlen = 0;
  this.ndist = 0;
  this.have = 0;
  this.next = null;
  this.lens = new Uint16Array(320);
  this.work = new Uint16Array(288);
  this.lendyn = null;
  this.distdyn = null;
  this.sane = 0;
  this.back = 0;
  this.was = 0;
}
var inflateStateCheck = (strm) => {
  if (!strm) {
    return 1;
  }
  const state = strm.state;
  if (!state || state.strm !== strm || state.mode < HEAD || state.mode > SYNC) {
    return 1;
  }
  return 0;
};
var inflateResetKeep = (strm) => {
  if (inflateStateCheck(strm)) {
    return Z_STREAM_ERROR$1;
  }
  const state = strm.state;
  strm.total_in = strm.total_out = state.total = 0;
  strm.msg = "";
  if (state.wrap) {
    strm.adler = state.wrap & 1;
  }
  state.mode = HEAD;
  state.last = 0;
  state.havedict = 0;
  state.flags = -1;
  state.dmax = 32768;
  state.head = null;
  state.hold = 0;
  state.bits = 0;
  state.lencode = state.lendyn = new Int32Array(ENOUGH_LENS);
  state.distcode = state.distdyn = new Int32Array(ENOUGH_DISTS);
  state.sane = 1;
  state.back = -1;
  return Z_OK$1;
};
var inflateReset = (strm) => {
  if (inflateStateCheck(strm)) {
    return Z_STREAM_ERROR$1;
  }
  const state = strm.state;
  state.wsize = 0;
  state.whave = 0;
  state.wnext = 0;
  return inflateResetKeep(strm);
};
var inflateReset2 = (strm, windowBits) => {
  let wrap;
  if (inflateStateCheck(strm)) {
    return Z_STREAM_ERROR$1;
  }
  const state = strm.state;
  if (windowBits < 0) {
    wrap = 0;
    windowBits = -windowBits;
  } else {
    wrap = (windowBits >> 4) + 5;
    if (windowBits < 48) {
      windowBits &= 15;
    }
  }
  if (windowBits && (windowBits < 8 || windowBits > 15)) {
    return Z_STREAM_ERROR$1;
  }
  if (state.window !== null && state.wbits !== windowBits) {
    state.window = null;
  }
  state.wrap = wrap;
  state.wbits = windowBits;
  return inflateReset(strm);
};
var inflateInit2 = (strm, windowBits) => {
  if (!strm) {
    return Z_STREAM_ERROR$1;
  }
  const state = new InflateState();
  strm.state = state;
  state.strm = strm;
  state.window = null;
  state.mode = HEAD;
  const ret = inflateReset2(strm, windowBits);
  if (ret !== Z_OK$1) {
    strm.state = null;
  }
  return ret;
};
var inflateInit = (strm) => {
  return inflateInit2(strm, DEF_WBITS);
};
var virgin = true;
var lenfix;
var distfix;
var fixedtables = (state) => {
  if (virgin) {
    lenfix = new Int32Array(512);
    distfix = new Int32Array(32);
    let sym = 0;
    while (sym < 144) {
      state.lens[sym++] = 8;
    }
    while (sym < 256) {
      state.lens[sym++] = 9;
    }
    while (sym < 280) {
      state.lens[sym++] = 7;
    }
    while (sym < 288) {
      state.lens[sym++] = 8;
    }
    inftrees(LENS, state.lens, 0, 288, lenfix, 0, state.work, { bits: 9 });
    sym = 0;
    while (sym < 32) {
      state.lens[sym++] = 5;
    }
    inftrees(DISTS, state.lens, 0, 32, distfix, 0, state.work, { bits: 5 });
    virgin = false;
  }
  state.lencode = lenfix;
  state.lenbits = 9;
  state.distcode = distfix;
  state.distbits = 5;
};
var updatewindow = (strm, src, end, copy) => {
  let dist;
  const state = strm.state;
  if (state.window === null) {
    state.window = new Uint8Array(1 << state.wbits);
  }
  if (state.wsize === 0) {
    state.wsize = 1 << state.wbits;
    state.wnext = 0;
    state.whave = 0;
  }
  if (copy >= state.wsize) {
    state.window.set(src.subarray(end - state.wsize, end), 0);
    state.wnext = 0;
    state.whave = state.wsize;
  } else {
    dist = state.wsize - state.wnext;
    if (dist > copy) {
      dist = copy;
    }
    state.window.set(src.subarray(end - copy, end - copy + dist), state.wnext);
    copy -= dist;
    if (copy) {
      state.window.set(src.subarray(end - copy, end), 0);
      state.wnext = copy;
      state.whave = state.wsize;
    } else {
      state.wnext += dist;
      if (state.wnext === state.wsize) {
        state.wnext = 0;
      }
      if (state.whave < state.wsize) {
        state.whave += dist;
      }
    }
  }
  return 0;
};
var inflate$2 = (strm, flush) => {
  let state;
  let input, output;
  let next;
  let put;
  let have, left;
  let hold;
  let bits;
  let _in, _out;
  let copy;
  let from;
  let from_source;
  let here = 0;
  let here_bits, here_op, here_val;
  let last_bits, last_op, last_val;
  let len;
  let ret;
  const hbuf = new Uint8Array(4);
  let opts;
  let n;
  const order = (
    /* permutation of code lengths */
    new Uint8Array([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15])
  );
  if (inflateStateCheck(strm) || !strm.output || !strm.input && strm.avail_in !== 0) {
    return Z_STREAM_ERROR$1;
  }
  state = strm.state;
  if (state.mode === TYPE) {
    state.mode = TYPEDO;
  }
  put = strm.next_out;
  output = strm.output;
  left = strm.avail_out;
  next = strm.next_in;
  input = strm.input;
  have = strm.avail_in;
  hold = state.hold;
  bits = state.bits;
  _in = have;
  _out = left;
  ret = Z_OK$1;
  inf_leave:
    for (; ; ) {
      switch (state.mode) {
        case HEAD:
          if (state.wrap === 0) {
            state.mode = TYPEDO;
            break;
          }
          while (bits < 16) {
            if (have === 0) {
              break inf_leave;
            }
            have--;
            hold += input[next++] << bits;
            bits += 8;
          }
          if (state.wrap & 2 && hold === 35615) {
            if (state.wbits === 0) {
              state.wbits = 15;
            }
            state.check = 0;
            hbuf[0] = hold & 255;
            hbuf[1] = hold >>> 8 & 255;
            state.check = crc32_1(state.check, hbuf, 2, 0);
            hold = 0;
            bits = 0;
            state.mode = FLAGS;
            break;
          }
          if (state.head) {
            state.head.done = false;
          }
          if (!(state.wrap & 1) || /* check if zlib header allowed */
          (((hold & 255) << 8) + (hold >> 8)) % 31) {
            strm.msg = "incorrect header check";
            state.mode = BAD;
            break;
          }
          if ((hold & 15) !== Z_DEFLATED) {
            strm.msg = "unknown compression method";
            state.mode = BAD;
            break;
          }
          hold >>>= 4;
          bits -= 4;
          len = (hold & 15) + 8;
          if (state.wbits === 0) {
            state.wbits = len;
          }
          if (len > 15 || len > state.wbits) {
            strm.msg = "invalid window size";
            state.mode = BAD;
            break;
          }
          state.dmax = 1 << state.wbits;
          state.flags = 0;
          strm.adler = state.check = 1;
          state.mode = hold & 512 ? DICTID : TYPE;
          hold = 0;
          bits = 0;
          break;
        case FLAGS:
          while (bits < 16) {
            if (have === 0) {
              break inf_leave;
            }
            have--;
            hold += input[next++] << bits;
            bits += 8;
          }
          state.flags = hold;
          if ((state.flags & 255) !== Z_DEFLATED) {
            strm.msg = "unknown compression method";
            state.mode = BAD;
            break;
          }
          if (state.flags & 57344) {
            strm.msg = "unknown header flags set";
            state.mode = BAD;
            break;
          }
          if (state.head) {
            state.head.text = hold >> 8 & 1;
          }
          if (state.flags & 512 && state.wrap & 4) {
            hbuf[0] = hold & 255;
            hbuf[1] = hold >>> 8 & 255;
            state.check = crc32_1(state.check, hbuf, 2, 0);
          }
          hold = 0;
          bits = 0;
          state.mode = TIME;
        /* falls through */
        case TIME:
          while (bits < 32) {
            if (have === 0) {
              break inf_leave;
            }
            have--;
            hold += input[next++] << bits;
            bits += 8;
          }
          if (state.head) {
            state.head.time = hold;
          }
          if (state.flags & 512 && state.wrap & 4) {
            hbuf[0] = hold & 255;
            hbuf[1] = hold >>> 8 & 255;
            hbuf[2] = hold >>> 16 & 255;
            hbuf[3] = hold >>> 24 & 255;
            state.check = crc32_1(state.check, hbuf, 4, 0);
          }
          hold = 0;
          bits = 0;
          state.mode = OS;
        /* falls through */
        case OS:
          while (bits < 16) {
            if (have === 0) {
              break inf_leave;
            }
            have--;
            hold += input[next++] << bits;
            bits += 8;
          }
          if (state.head) {
            state.head.xflags = hold & 255;
            state.head.os = hold >> 8;
          }
          if (state.flags & 512 && state.wrap & 4) {
            hbuf[0] = hold & 255;
            hbuf[1] = hold >>> 8 & 255;
            state.check = crc32_1(state.check, hbuf, 2, 0);
          }
          hold = 0;
          bits = 0;
          state.mode = EXLEN;
        /* falls through */
        case EXLEN:
          if (state.flags & 1024) {
            while (bits < 16) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            state.length = hold;
            if (state.head) {
              state.head.extra_len = hold;
            }
            if (state.flags & 512 && state.wrap & 4) {
              hbuf[0] = hold & 255;
              hbuf[1] = hold >>> 8 & 255;
              state.check = crc32_1(state.check, hbuf, 2, 0);
            }
            hold = 0;
            bits = 0;
          } else if (state.head) {
            state.head.extra = null;
          }
          state.mode = EXTRA;
        /* falls through */
        case EXTRA:
          if (state.flags & 1024) {
            copy = state.length;
            if (copy > have) {
              copy = have;
            }
            if (copy) {
              if (state.head) {
                len = state.head.extra_len - state.length;
                if (!state.head.extra) {
                  state.head.extra = new Uint8Array(state.head.extra_len);
                }
                state.head.extra.set(
                  input.subarray(
                    next,
                    // extra field is limited to 65536 bytes
                    // - no need for additional size check
                    next + copy
                  ),
                  /*len + copy > state.head.extra_max - len ? state.head.extra_max : copy,*/
                  len
                );
              }
              if (state.flags & 512 && state.wrap & 4) {
                state.check = crc32_1(state.check, input, copy, next);
              }
              have -= copy;
              next += copy;
              state.length -= copy;
            }
            if (state.length) {
              break inf_leave;
            }
          }
          state.length = 0;
          state.mode = NAME;
        /* falls through */
        case NAME:
          if (state.flags & 2048) {
            if (have === 0) {
              break inf_leave;
            }
            copy = 0;
            do {
              len = input[next + copy++];
              if (state.head && len && state.length < 65536) {
                state.head.name += String.fromCharCode(len);
              }
            } while (len && copy < have);
            if (state.flags & 512 && state.wrap & 4) {
              state.check = crc32_1(state.check, input, copy, next);
            }
            have -= copy;
            next += copy;
            if (len) {
              break inf_leave;
            }
          } else if (state.head) {
            state.head.name = null;
          }
          state.length = 0;
          state.mode = COMMENT;
        /* falls through */
        case COMMENT:
          if (state.flags & 4096) {
            if (have === 0) {
              break inf_leave;
            }
            copy = 0;
            do {
              len = input[next + copy++];
              if (state.head && len && state.length < 65536) {
                state.head.comment += String.fromCharCode(len);
              }
            } while (len && copy < have);
            if (state.flags & 512 && state.wrap & 4) {
              state.check = crc32_1(state.check, input, copy, next);
            }
            have -= copy;
            next += copy;
            if (len) {
              break inf_leave;
            }
          } else if (state.head) {
            state.head.comment = null;
          }
          state.mode = HCRC;
        /* falls through */
        case HCRC:
          if (state.flags & 512) {
            while (bits < 16) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            if (state.wrap & 4 && hold !== (state.check & 65535)) {
              strm.msg = "header crc mismatch";
              state.mode = BAD;
              break;
            }
            hold = 0;
            bits = 0;
          }
          if (state.head) {
            state.head.hcrc = state.flags >> 9 & 1;
            state.head.done = true;
          }
          strm.adler = state.check = 0;
          state.mode = TYPE;
          break;
        case DICTID:
          while (bits < 32) {
            if (have === 0) {
              break inf_leave;
            }
            have--;
            hold += input[next++] << bits;
            bits += 8;
          }
          strm.adler = state.check = zswap32(hold);
          hold = 0;
          bits = 0;
          state.mode = DICT;
        /* falls through */
        case DICT:
          if (state.havedict === 0) {
            strm.next_out = put;
            strm.avail_out = left;
            strm.next_in = next;
            strm.avail_in = have;
            state.hold = hold;
            state.bits = bits;
            return Z_NEED_DICT$1;
          }
          strm.adler = state.check = 1;
          state.mode = TYPE;
        /* falls through */
        case TYPE:
          if (flush === Z_BLOCK || flush === Z_TREES) {
            break inf_leave;
          }
        /* falls through */
        case TYPEDO:
          if (state.last) {
            hold >>>= bits & 7;
            bits -= bits & 7;
            state.mode = CHECK;
            break;
          }
          while (bits < 3) {
            if (have === 0) {
              break inf_leave;
            }
            have--;
            hold += input[next++] << bits;
            bits += 8;
          }
          state.last = hold & 1;
          hold >>>= 1;
          bits -= 1;
          switch (hold & 3) {
            case 0:
              state.mode = STORED;
              break;
            case 1:
              fixedtables(state);
              state.mode = LEN_;
              if (flush === Z_TREES) {
                hold >>>= 2;
                bits -= 2;
                break inf_leave;
              }
              break;
            case 2:
              state.mode = TABLE;
              break;
            case 3:
              strm.msg = "invalid block type";
              state.mode = BAD;
          }
          hold >>>= 2;
          bits -= 2;
          break;
        case STORED:
          hold >>>= bits & 7;
          bits -= bits & 7;
          while (bits < 32) {
            if (have === 0) {
              break inf_leave;
            }
            have--;
            hold += input[next++] << bits;
            bits += 8;
          }
          if ((hold & 65535) !== (hold >>> 16 ^ 65535)) {
            strm.msg = "invalid stored block lengths";
            state.mode = BAD;
            break;
          }
          state.length = hold & 65535;
          hold = 0;
          bits = 0;
          state.mode = COPY_;
          if (flush === Z_TREES) {
            break inf_leave;
          }
        /* falls through */
        case COPY_:
          state.mode = COPY;
        /* falls through */
        case COPY:
          copy = state.length;
          if (copy) {
            if (copy > have) {
              copy = have;
            }
            if (copy > left) {
              copy = left;
            }
            if (copy === 0) {
              break inf_leave;
            }
            output.set(input.subarray(next, next + copy), put);
            have -= copy;
            next += copy;
            left -= copy;
            put += copy;
            state.length -= copy;
            break;
          }
          state.mode = TYPE;
          break;
        case TABLE:
          while (bits < 14) {
            if (have === 0) {
              break inf_leave;
            }
            have--;
            hold += input[next++] << bits;
            bits += 8;
          }
          state.nlen = (hold & 31) + 257;
          hold >>>= 5;
          bits -= 5;
          state.ndist = (hold & 31) + 1;
          hold >>>= 5;
          bits -= 5;
          state.ncode = (hold & 15) + 4;
          hold >>>= 4;
          bits -= 4;
          if (state.nlen > 286 || state.ndist > 30) {
            strm.msg = "too many length or distance symbols";
            state.mode = BAD;
            break;
          }
          state.have = 0;
          state.mode = LENLENS;
        /* falls through */
        case LENLENS:
          while (state.have < state.ncode) {
            while (bits < 3) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            state.lens[order[state.have++]] = hold & 7;
            hold >>>= 3;
            bits -= 3;
          }
          while (state.have < 19) {
            state.lens[order[state.have++]] = 0;
          }
          state.lencode = state.lendyn;
          state.lenbits = 7;
          opts = { bits: state.lenbits };
          ret = inftrees(CODES, state.lens, 0, 19, state.lencode, 0, state.work, opts);
          state.lenbits = opts.bits;
          if (ret) {
            strm.msg = "invalid code lengths set";
            state.mode = BAD;
            break;
          }
          state.have = 0;
          state.mode = CODELENS;
        /* falls through */
        case CODELENS:
          while (state.have < state.nlen + state.ndist) {
            for (; ; ) {
              here = state.lencode[hold & (1 << state.lenbits) - 1];
              here_bits = here >>> 24;
              here_op = here >>> 16 & 255;
              here_val = here & 65535;
              if (here_bits <= bits) {
                break;
              }
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            if (here_val < 16) {
              hold >>>= here_bits;
              bits -= here_bits;
              state.lens[state.have++] = here_val;
            } else {
              if (here_val === 16) {
                n = here_bits + 2;
                while (bits < n) {
                  if (have === 0) {
                    break inf_leave;
                  }
                  have--;
                  hold += input[next++] << bits;
                  bits += 8;
                }
                hold >>>= here_bits;
                bits -= here_bits;
                if (state.have === 0) {
                  strm.msg = "invalid bit length repeat";
                  state.mode = BAD;
                  break;
                }
                len = state.lens[state.have - 1];
                copy = 3 + (hold & 3);
                hold >>>= 2;
                bits -= 2;
              } else if (here_val === 17) {
                n = here_bits + 3;
                while (bits < n) {
                  if (have === 0) {
                    break inf_leave;
                  }
                  have--;
                  hold += input[next++] << bits;
                  bits += 8;
                }
                hold >>>= here_bits;
                bits -= here_bits;
                len = 0;
                copy = 3 + (hold & 7);
                hold >>>= 3;
                bits -= 3;
              } else {
                n = here_bits + 7;
                while (bits < n) {
                  if (have === 0) {
                    break inf_leave;
                  }
                  have--;
                  hold += input[next++] << bits;
                  bits += 8;
                }
                hold >>>= here_bits;
                bits -= here_bits;
                len = 0;
                copy = 11 + (hold & 127);
                hold >>>= 7;
                bits -= 7;
              }
              if (state.have + copy > state.nlen + state.ndist) {
                strm.msg = "invalid bit length repeat";
                state.mode = BAD;
                break;
              }
              while (copy--) {
                state.lens[state.have++] = len;
              }
            }
          }
          if (state.mode === BAD) {
            break;
          }
          if (state.lens[256] === 0) {
            strm.msg = "invalid code -- missing end-of-block";
            state.mode = BAD;
            break;
          }
          state.lenbits = 9;
          opts = { bits: state.lenbits };
          ret = inftrees(LENS, state.lens, 0, state.nlen, state.lencode, 0, state.work, opts);
          state.lenbits = opts.bits;
          if (ret) {
            strm.msg = "invalid literal/lengths set";
            state.mode = BAD;
            break;
          }
          state.distbits = 6;
          state.distcode = state.distdyn;
          opts = { bits: state.distbits };
          ret = inftrees(DISTS, state.lens, state.nlen, state.ndist, state.distcode, 0, state.work, opts);
          state.distbits = opts.bits;
          if (ret) {
            strm.msg = "invalid distances set";
            state.mode = BAD;
            break;
          }
          state.mode = LEN_;
          if (flush === Z_TREES) {
            break inf_leave;
          }
        /* falls through */
        case LEN_:
          state.mode = LEN;
        /* falls through */
        case LEN:
          if (have >= 6 && left >= 258) {
            strm.next_out = put;
            strm.avail_out = left;
            strm.next_in = next;
            strm.avail_in = have;
            state.hold = hold;
            state.bits = bits;
            inffast(strm, _out);
            put = strm.next_out;
            output = strm.output;
            left = strm.avail_out;
            next = strm.next_in;
            input = strm.input;
            have = strm.avail_in;
            hold = state.hold;
            bits = state.bits;
            if (state.mode === TYPE) {
              state.back = -1;
            }
            break;
          }
          state.back = 0;
          for (; ; ) {
            here = state.lencode[hold & (1 << state.lenbits) - 1];
            here_bits = here >>> 24;
            here_op = here >>> 16 & 255;
            here_val = here & 65535;
            if (here_bits <= bits) {
              break;
            }
            if (have === 0) {
              break inf_leave;
            }
            have--;
            hold += input[next++] << bits;
            bits += 8;
          }
          if (here_op && (here_op & 240) === 0) {
            last_bits = here_bits;
            last_op = here_op;
            last_val = here_val;
            for (; ; ) {
              here = state.lencode[last_val + ((hold & (1 << last_bits + last_op) - 1) >> last_bits)];
              here_bits = here >>> 24;
              here_op = here >>> 16 & 255;
              here_val = here & 65535;
              if (last_bits + here_bits <= bits) {
                break;
              }
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            hold >>>= last_bits;
            bits -= last_bits;
            state.back += last_bits;
          }
          hold >>>= here_bits;
          bits -= here_bits;
          state.back += here_bits;
          state.length = here_val;
          if (here_op === 0) {
            state.mode = LIT;
            break;
          }
          if (here_op & 32) {
            state.back = -1;
            state.mode = TYPE;
            break;
          }
          if (here_op & 64) {
            strm.msg = "invalid literal/length code";
            state.mode = BAD;
            break;
          }
          state.extra = here_op & 15;
          state.mode = LENEXT;
        /* falls through */
        case LENEXT:
          if (state.extra) {
            n = state.extra;
            while (bits < n) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            state.length += hold & (1 << state.extra) - 1;
            hold >>>= state.extra;
            bits -= state.extra;
            state.back += state.extra;
          }
          state.was = state.length;
          state.mode = DIST;
        /* falls through */
        case DIST:
          for (; ; ) {
            here = state.distcode[hold & (1 << state.distbits) - 1];
            here_bits = here >>> 24;
            here_op = here >>> 16 & 255;
            here_val = here & 65535;
            if (here_bits <= bits) {
              break;
            }
            if (have === 0) {
              break inf_leave;
            }
            have--;
            hold += input[next++] << bits;
            bits += 8;
          }
          if ((here_op & 240) === 0) {
            last_bits = here_bits;
            last_op = here_op;
            last_val = here_val;
            for (; ; ) {
              here = state.distcode[last_val + ((hold & (1 << last_bits + last_op) - 1) >> last_bits)];
              here_bits = here >>> 24;
              here_op = here >>> 16 & 255;
              here_val = here & 65535;
              if (last_bits + here_bits <= bits) {
                break;
              }
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            hold >>>= last_bits;
            bits -= last_bits;
            state.back += last_bits;
          }
          hold >>>= here_bits;
          bits -= here_bits;
          state.back += here_bits;
          if (here_op & 64) {
            strm.msg = "invalid distance code";
            state.mode = BAD;
            break;
          }
          state.offset = here_val;
          state.extra = here_op & 15;
          state.mode = DISTEXT;
        /* falls through */
        case DISTEXT:
          if (state.extra) {
            n = state.extra;
            while (bits < n) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            state.offset += hold & (1 << state.extra) - 1;
            hold >>>= state.extra;
            bits -= state.extra;
            state.back += state.extra;
          }
          if (state.offset > state.dmax) {
            strm.msg = "invalid distance too far back";
            state.mode = BAD;
            break;
          }
          state.mode = MATCH;
        /* falls through */
        case MATCH:
          if (left === 0) {
            break inf_leave;
          }
          copy = _out - left;
          if (state.offset > copy) {
            copy = state.offset - copy;
            if (copy > state.whave) {
              if (state.sane) {
                strm.msg = "invalid distance too far back";
                state.mode = BAD;
                break;
              }
            }
            if (copy > state.wnext) {
              copy -= state.wnext;
              from = state.wsize - copy;
            } else {
              from = state.wnext - copy;
            }
            if (copy > state.length) {
              copy = state.length;
            }
            from_source = state.window;
          } else {
            from_source = output;
            from = put - state.offset;
            copy = state.length;
          }
          if (copy > left) {
            copy = left;
          }
          left -= copy;
          state.length -= copy;
          do {
            output[put++] = from_source[from++];
          } while (--copy);
          if (state.length === 0) {
            state.mode = LEN;
          }
          break;
        case LIT:
          if (left === 0) {
            break inf_leave;
          }
          output[put++] = state.length;
          left--;
          state.mode = LEN;
          break;
        case CHECK:
          if (state.wrap) {
            while (bits < 32) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold |= input[next++] << bits;
              bits += 8;
            }
            _out -= left;
            strm.total_out += _out;
            state.total += _out;
            if (state.wrap & 4 && _out) {
              strm.adler = state.check = /*UPDATE_CHECK(state.check, put - _out, _out);*/
              state.flags ? crc32_1(state.check, output, _out, put - _out) : adler32_1(state.check, output, _out, put - _out);
            }
            _out = left;
            if (state.wrap & 4 && (state.flags ? hold : zswap32(hold)) !== state.check) {
              strm.msg = "incorrect data check";
              state.mode = BAD;
              break;
            }
            hold = 0;
            bits = 0;
          }
          state.mode = LENGTH;
        /* falls through */
        case LENGTH:
          if (state.wrap && state.flags) {
            while (bits < 32) {
              if (have === 0) {
                break inf_leave;
              }
              have--;
              hold += input[next++] << bits;
              bits += 8;
            }
            if (state.wrap & 4 && hold !== (state.total & 4294967295)) {
              strm.msg = "incorrect length check";
              state.mode = BAD;
              break;
            }
            hold = 0;
            bits = 0;
          }
          state.mode = DONE;
        /* falls through */
        case DONE:
          ret = Z_STREAM_END$1;
          break inf_leave;
        case BAD:
          ret = Z_DATA_ERROR$1;
          break inf_leave;
        case MEM:
          return Z_MEM_ERROR$1;
        case SYNC:
        /* falls through */
        default:
          return Z_STREAM_ERROR$1;
      }
    }
  strm.next_out = put;
  strm.avail_out = left;
  strm.next_in = next;
  strm.avail_in = have;
  state.hold = hold;
  state.bits = bits;
  if (state.wsize || _out !== strm.avail_out && state.mode < BAD && (state.mode < CHECK || flush !== Z_FINISH$1)) {
    if (updatewindow(strm, strm.output, strm.next_out, _out - strm.avail_out)) ;
  }
  _in -= strm.avail_in;
  _out -= strm.avail_out;
  strm.total_in += _in;
  strm.total_out += _out;
  state.total += _out;
  if (state.wrap & 4 && _out) {
    strm.adler = state.check = /*UPDATE_CHECK(state.check, strm.next_out - _out, _out);*/
    state.flags ? crc32_1(state.check, output, _out, strm.next_out - _out) : adler32_1(state.check, output, _out, strm.next_out - _out);
  }
  strm.data_type = state.bits + (state.last ? 64 : 0) + (state.mode === TYPE ? 128 : 0) + (state.mode === LEN_ || state.mode === COPY_ ? 256 : 0);
  if ((_in === 0 && _out === 0 || flush === Z_FINISH$1) && ret === Z_OK$1) {
    ret = Z_BUF_ERROR$1;
  }
  return ret;
};
var inflateEnd = (strm) => {
  if (inflateStateCheck(strm)) {
    return Z_STREAM_ERROR$1;
  }
  let state = strm.state;
  if (state.window) {
    state.window = null;
  }
  strm.state = null;
  return Z_OK$1;
};
var inflateGetHeader = (strm, head) => {
  if (inflateStateCheck(strm)) {
    return Z_STREAM_ERROR$1;
  }
  const state = strm.state;
  if ((state.wrap & 2) === 0) {
    return Z_STREAM_ERROR$1;
  }
  state.head = head;
  head.done = false;
  return Z_OK$1;
};
var inflateSetDictionary = (strm, dictionary) => {
  const dictLength = dictionary.length;
  let state;
  let dictid;
  let ret;
  if (inflateStateCheck(strm)) {
    return Z_STREAM_ERROR$1;
  }
  state = strm.state;
  if (state.wrap !== 0 && state.mode !== DICT) {
    return Z_STREAM_ERROR$1;
  }
  if (state.mode === DICT) {
    dictid = 1;
    dictid = adler32_1(dictid, dictionary, dictLength, 0);
    if (dictid !== state.check) {
      return Z_DATA_ERROR$1;
    }
  }
  ret = updatewindow(strm, dictionary, dictLength, dictLength);
  if (ret) {
    state.mode = MEM;
    return Z_MEM_ERROR$1;
  }
  state.havedict = 1;
  return Z_OK$1;
};
var inflateReset_1 = inflateReset;
var inflateReset2_1 = inflateReset2;
var inflateResetKeep_1 = inflateResetKeep;
var inflateInit_1 = inflateInit;
var inflateInit2_1 = inflateInit2;
var inflate_2$1 = inflate$2;
var inflateEnd_1 = inflateEnd;
var inflateGetHeader_1 = inflateGetHeader;
var inflateSetDictionary_1 = inflateSetDictionary;
var inflateInfo = "pako inflate (from Nodeca project)";
var inflate_1$2 = {
  inflateReset: inflateReset_1,
  inflateReset2: inflateReset2_1,
  inflateResetKeep: inflateResetKeep_1,
  inflateInit: inflateInit_1,
  inflateInit2: inflateInit2_1,
  inflate: inflate_2$1,
  inflateEnd: inflateEnd_1,
  inflateGetHeader: inflateGetHeader_1,
  inflateSetDictionary: inflateSetDictionary_1,
  inflateInfo
};
function GZheader() {
  this.text = 0;
  this.time = 0;
  this.xflags = 0;
  this.os = 0;
  this.extra = null;
  this.extra_len = 0;
  this.name = "";
  this.comment = "";
  this.hcrc = 0;
  this.done = false;
}
var gzheader = GZheader;
var toString = Object.prototype.toString;
var {
  Z_NO_FLUSH,
  Z_FINISH,
  Z_OK,
  Z_STREAM_END,
  Z_NEED_DICT,
  Z_STREAM_ERROR,
  Z_DATA_ERROR,
  Z_MEM_ERROR,
  Z_BUF_ERROR
} = constants$2;
var defaultOptions = {
  chunkSize: 1024 * 64,
  windowBits: 15,
  to: ""
};
function Inflate$1(options) {
  this.options = common.assign({}, defaultOptions, options || {});
  const opt = this.options;
  if (opt.raw && opt.windowBits >= 0 && opt.windowBits < 16) {
    opt.windowBits = -opt.windowBits;
    if (opt.windowBits === 0) {
      opt.windowBits = -15;
    }
  }
  if (opt.windowBits >= 0 && opt.windowBits < 16 && !(options && options.windowBits)) {
    opt.windowBits += 32;
  }
  if (opt.windowBits > 15 && opt.windowBits < 48) {
    if ((opt.windowBits & 15) === 0) {
      opt.windowBits |= 15;
    }
  }
  this.err = 0;
  this.msg = "";
  this.ended = false;
  this.chunks = [];
  this.strm = new zstream();
  this.strm.avail_out = 0;
  let status = inflate_1$2.inflateInit2(
    this.strm,
    opt.windowBits
  );
  if (status !== Z_OK) {
    throw new Error(messages[status]);
  }
  this.header = new gzheader();
  inflate_1$2.inflateGetHeader(this.strm, this.header);
  if (opt.dictionary) {
    if (typeof opt.dictionary === "string") {
      opt.dictionary = strings.string2buf(opt.dictionary);
    } else if (toString.call(opt.dictionary) === "[object ArrayBuffer]") {
      opt.dictionary = new Uint8Array(opt.dictionary);
    }
    if (opt.raw) {
      status = inflate_1$2.inflateSetDictionary(this.strm, opt.dictionary);
      if (status !== Z_OK) {
        throw new Error(messages[status]);
      }
    }
  }
}
Inflate$1.prototype.push = function(data, flush_mode) {
  const strm = this.strm;
  const chunkSize = this.options.chunkSize;
  const dictionary = this.options.dictionary;
  let status, _flush_mode, last_avail_out;
  if (this.ended) return false;
  if (flush_mode === ~~flush_mode) _flush_mode = flush_mode;
  else _flush_mode = flush_mode === true ? Z_FINISH : Z_NO_FLUSH;
  if (toString.call(data) === "[object ArrayBuffer]") {
    strm.input = new Uint8Array(data);
  } else {
    strm.input = data;
  }
  strm.next_in = 0;
  strm.avail_in = strm.input.length;
  for (; ; ) {
    if (strm.avail_out === 0) {
      strm.output = new Uint8Array(chunkSize);
      strm.next_out = 0;
      strm.avail_out = chunkSize;
    }
    status = inflate_1$2.inflate(strm, _flush_mode);
    if (status === Z_NEED_DICT && dictionary) {
      status = inflate_1$2.inflateSetDictionary(strm, dictionary);
      if (status === Z_OK) {
        status = inflate_1$2.inflate(strm, _flush_mode);
      } else if (status === Z_DATA_ERROR) {
        status = Z_NEED_DICT;
      }
    }
    while (strm.avail_in > 0 && status === Z_STREAM_END && strm.state.wrap & 2 && strm.state.flags !== 0 && strm.input[strm.next_in] !== 0) {
      inflate_1$2.inflateReset(strm);
      status = inflate_1$2.inflate(strm, _flush_mode);
    }
    switch (status) {
      case Z_STREAM_ERROR:
      case Z_DATA_ERROR:
      case Z_NEED_DICT:
      case Z_MEM_ERROR:
        this.onEnd(status);
        this.ended = true;
        return false;
    }
    last_avail_out = strm.avail_out;
    if (strm.next_out) {
      if (strm.avail_out === 0 || status === Z_STREAM_END || _flush_mode > 0) {
        if (this.options.to === "string") {
          let next_out_utf8 = strings.utf8border(strm.output, strm.next_out);
          let tail = strm.next_out - next_out_utf8;
          let utf8str = strings.buf2string(strm.output, next_out_utf8);
          strm.next_out = tail;
          strm.avail_out = chunkSize - tail;
          if (tail) strm.output.set(strm.output.subarray(next_out_utf8, next_out_utf8 + tail), 0);
          this.onData(utf8str);
        } else {
          this.onData(strm.output.length === strm.next_out ? strm.output : strm.output.subarray(0, strm.next_out));
          strm.avail_out = 0;
          strm.next_out = 0;
        }
      }
    }
    if ((status === Z_OK || status === Z_BUF_ERROR) && last_avail_out === 0) continue;
    if (status === Z_STREAM_END) {
      status = inflate_1$2.inflateEnd(this.strm);
      this.onEnd(status);
      this.ended = true;
      return true;
    }
    if (strm.avail_in === 0) {
      if (_flush_mode === Z_FINISH) {
        status = inflate_1$2.inflateEnd(this.strm);
        this.onEnd(status === Z_OK ? Z_BUF_ERROR : status);
        this.ended = true;
        return false;
      }
      break;
    }
  }
  return true;
};
Inflate$1.prototype.onData = function(chunk) {
  this.chunks.push(chunk);
};
Inflate$1.prototype.onEnd = function(status) {
  if (status === Z_OK) {
    if (this.options.to === "string") {
      this.result = this.chunks.join("");
    } else {
      this.result = common.flattenChunks(this.chunks);
    }
  }
  this.chunks = [];
  this.err = status;
  this.msg = this.strm.msg;
};
function inflate$1(input, options) {
  const inflator = new Inflate$1(options);
  inflator.push(input, true);
  if (inflator.err) throw inflator.msg || messages[inflator.err];
  return inflator.result;
}
function inflateRaw$1(input, options) {
  options = options || {};
  options.raw = true;
  return inflate$1(input, options);
}
var Inflate_1$1 = Inflate$1;
var inflate_2 = inflate$1;
var inflateRaw_1$1 = inflateRaw$1;
var ungzip$1 = inflate$1;
var constants = constants$2;
var inflate_1$1 = {
  Inflate: Inflate_1$1,
  inflate: inflate_2,
  inflateRaw: inflateRaw_1$1,
  ungzip: ungzip$1,
  constants
};
var { Deflate, deflate, deflateRaw, gzip } = deflate_1$1;
var { Inflate, inflate, inflateRaw, ungzip } = inflate_1$1;

// ../../node_modules/esptool-js/lib/util.js
function padTo(data, alignment, padCharacter = 255) {
  const padMod = data.length % alignment;
  if (padMod !== 0) {
    const padding = new Uint8Array(alignment - padMod).fill(padCharacter);
    const paddedData = new Uint8Array(data.length + padding.length);
    paddedData.set(data);
    paddedData.set(padding, data.length);
    return paddedData;
  }
  return data;
}
var ESP_CHECKSUM_MAGIC = 239;
function checksum(data, state = ESP_CHECKSUM_MAGIC) {
  for (let i = 0; i < data.length; i++) {
    state ^= data[i];
  }
  return state;
}
function bstrToUi8(bStr) {
  const u8Array = new Uint8Array(bStr.length);
  for (let i = 0; i < bStr.length; i++) {
    u8Array[i] = bStr.charCodeAt(i);
  }
  return u8Array;
}

// ../../node_modules/esptool-js/lib/stubFlasher.js
var import_atob_lite = __toESM(require_atob_browser());

// ../../node_modules/esptool-js/lib/image/base.js
init_esp8266();
var ESP_IMAGE_MAGIC = 233;
function alignFilePosition(position, size) {
  const align = size - 1 - position % size;
  return position + align;
}
function readUInt32LE(data, offset) {
  return data[offset] | data[offset + 1] << 8 | data[offset + 2] << 16 | data[offset + 3] << 24;
}
var ImageSegment = class _ImageSegment {
  constructor(addr, data, fileOffs = null, flags = 0) {
    this.addr = addr;
    this.data = data;
    this.fileOffs = fileOffs;
    this.flags = flags;
    this.includeInChecksum = true;
    if (this.addr !== 0) {
      this.padToAlignment(4);
    }
  }
  copyWithNewAddr(newAddr) {
    return new _ImageSegment(newAddr, this.data, 0);
  }
  splitImage(splitLen) {
    const result = new _ImageSegment(this.addr, this.data.slice(0, splitLen), 0);
    this.data = this.data.slice(splitLen);
    this.addr += splitLen;
    this.fileOffs = null;
    return result;
  }
  toString() {
    let r = `len 0x${this.data.length.toString(16).padStart(5, "0")} load 0x${this.addr.toString(16).padStart(8, "0")}`;
    if (this.fileOffs !== null) {
      r += ` file_offs 0x${this.fileOffs.toString(16).padStart(8, "0")}`;
    }
    return r;
  }
  getMemoryType(image) {
    return image.ROM_LOADER.MEMORY_MAP.filter((mapRange) => mapRange[0] <= this.addr && this.addr < mapRange[1]).map((mapRange) => mapRange[2]);
  }
  padToAlignment(alignment) {
    this.data = padTo(this.data, alignment, 0);
  }
};
var BaseFirmwareImage = class {
  constructor(rom) {
    this.SEG_HEADER_LEN = 8;
    this.SHA256_DIGEST_LEN = 32;
    this.ELF_FLAG_WRITE = 1;
    this.ELF_FLAG_READ = 2;
    this.ELF_FLAG_EXEC = 4;
    this.segments = [];
    this.entrypoint = 0;
    this.elfSha256 = null;
    this.elfSha256Offset = 0;
    this.padToSize = 0;
    this.flashMode = 0;
    this.flashSizeFreq = 0;
    this.checksum = 0;
    this.datalength = 0;
    this.IROM_ALIGN = 0;
    this.MMU_PAGE_SIZE_CONF = [];
    this.ROM_LOADER = rom;
  }
  loadCommonHeader(data, offset, expectedMagic) {
    const magic = data[offset];
    const segments = data[offset + 1];
    this.flashMode = data[offset + 2];
    this.flashSizeFreq = data[offset + 3];
    this.entrypoint = readUInt32LE(data, offset + 4);
    if (magic !== expectedMagic) {
      throw new ESPError(`Invalid firmware image magic=0x${magic.toString(16)}`);
    }
    return segments;
  }
  verify() {
    if (this.segments.length > 16) {
      throw new ESPError(`Invalid segment count ${this.segments.length} (max 16). Usually this indicates a linker script problem.`);
    }
  }
  loadSegment(data, offset, isIromSegment = false) {
    const fileOffs = offset;
    const segmentAddr = readUInt32LE(data, offset);
    const segmentSize = readUInt32LE(data, offset + 4);
    this.warnIfUnusualSegment(segmentAddr, segmentSize, isIromSegment);
    const segmentData = data.slice(offset + 8, offset + 8 + segmentSize);
    if (segmentData.length < segmentSize) {
      throw new ESPError(`End of file reading segment 0x${segmentAddr.toString(16)}, length ${segmentSize} (actual length ${segmentData.length})`);
    }
    const segment = new ImageSegment(segmentAddr, segmentData, fileOffs);
    this.segments.push(segment);
    return segment;
  }
  warnIfUnusualSegment(offset, size, isIromSegment) {
    if (!isIromSegment) {
      if (offset > 1075838976 || offset < 1073610752 || size > 65536) {
        console.warn(`WARNING: Suspicious segment 0x${offset.toString(16)}, length ${size}`);
      }
    }
  }
  maybePatchSegmentData(data, filePos) {
    const segmentLen = data.length;
    if (this.elfSha256Offset >= filePos && this.elfSha256Offset < filePos + segmentLen) {
      const patchOffset = this.elfSha256Offset - filePos;
      if (patchOffset < this.SEG_HEADER_LEN || patchOffset + this.SHA256_DIGEST_LEN > segmentLen) {
        throw new ESPError(`Cannot place SHA256 digest on segment boundary(elf_sha256_offset=${this.elfSha256Offset}, file_pos=${filePos}, segment_size=${segmentLen})`);
      }
      const dataPatchOffset = patchOffset - this.SEG_HEADER_LEN;
      const targetArea = data.slice(dataPatchOffset, dataPatchOffset + this.SHA256_DIGEST_LEN);
      const isAllZeros = targetArea.every((byte) => byte === 0);
      if (!isAllZeros) {
        throw new ESPError(`Contents of segment at SHA256 digest offset 0x${this.elfSha256Offset.toString(16)} are not all zero. Refusing to overwrite.`);
      }
      if (!this.elfSha256 || this.elfSha256.length !== this.SHA256_DIGEST_LEN) {
        throw new ESPError("ELF SHA256 digest is not properly initialized");
      }
      const beforePatch = data.slice(0, dataPatchOffset);
      const afterPatch = data.slice(dataPatchOffset + this.SHA256_DIGEST_LEN);
      const newLength = beforePatch.length + this.elfSha256.length + afterPatch.length;
      const result = new Uint8Array(newLength);
      result.set(beforePatch, 0);
      result.set(this.elfSha256, beforePatch.length);
      result.set(afterPatch, beforePatch.length + this.elfSha256.length);
      return result;
    }
    return data;
  }
  saveSegment(output, offset, segment, checksumValue = null) {
    const segmentData = this.maybePatchSegmentData(segment.data, offset);
    const view = new DataView(output.buffer, offset);
    view.setUint32(0, segment.addr, true);
    view.setUint32(4, segmentData.length, true);
    output.set(segmentData, offset + 8);
    if (checksumValue !== null) {
      return checksum(segmentData, checksumValue);
    }
    return 0;
  }
  saveFlashSegment(output, offset, segment, checksumValue = null) {
    if (this.ROM_LOADER.CHIP_NAME === "ESP32") {
      const segmentEndPos = offset + segment.data.length + this.SEG_HEADER_LEN;
      const segmentLenRemainder = segmentEndPos % this.IROM_ALIGN;
      if (segmentLenRemainder < 36) {
        const paddedData = new Uint8Array(segment.data.length + (36 - segmentLenRemainder));
        paddedData.set(segment.data);
        paddedData.fill(0, segment.data.length);
        segment.data = paddedData;
      }
    }
    return this.saveSegment(output, offset, segment, checksumValue);
  }
  /**
   * Return ESPLoader checksum from end of just-read image
   * @param {Uint8Array} data image to read checksum from
   * @param {number} offset Current offset in image
   * @returns {number} checksum value
   */
  readChecksum(data, offset) {
    const alignedOffset = alignFilePosition(offset, 16);
    return data[alignedOffset];
  }
  /**
   * Calculate checksum of loaded image, based on segments in segment array.
   * @returns {number} checksum value
   */
  calculateChecksum() {
    let checksumValue = ESP_CHECKSUM_MAGIC;
    for (const seg of this.segments) {
      if (seg.includeInChecksum) {
        checksumValue = checksum(seg.data, checksumValue);
      }
    }
    return checksumValue;
  }
  appendChecksum(output, offset, checksumValue) {
    const alignedOffset = alignFilePosition(offset, 16);
    output[alignedOffset] = checksumValue;
  }
  writeCommonHeader(output, offset, segments) {
    output[offset] = ESP_IMAGE_MAGIC;
    output[offset + 1] = segments;
    output[offset + 2] = this.flashMode;
    output[offset + 3] = this.flashSizeFreq;
    const view = new DataView(output.buffer, offset + 4);
    view.setUint32(0, this.entrypoint, true);
  }
  isIromAddr(addr) {
    return ESP8266ROM.IROM_MAP_START <= addr && addr < ESP8266ROM.IROM_MAP_END;
  }
  getIromSegment() {
    const iromSegments = this.segments.filter((s) => this.isIromAddr(s.addr));
    if (iromSegments.length > 0) {
      if (iromSegments.length !== 1) {
        throw new ESPError(`Found ${iromSegments.length} segments that could be irom0. Bad ELF file?`);
      }
      return iromSegments[0];
    }
    return null;
  }
  getNonIromSegments() {
    const iromSegment = this.getIromSegment();
    return this.segments.filter((s) => s !== iromSegment);
  }
  sortSegments() {
    if (!this.segments.length) {
      return;
    }
    this.segments.sort((a, b) => a.addr - b.addr);
  }
  mergeAdjacentSegments() {
    if (!this.segments.length) {
      return;
    }
    const segments = [];
    for (let i = this.segments.length - 1; i > 0; i--) {
      const elem = this.segments[i - 1];
      const nextElem = this.segments[i];
      if (elem.getMemoryType(this).join(",") === nextElem.getMemoryType(this).join(",") && elem.includeInChecksum === nextElem.includeInChecksum && nextElem.addr === elem.addr + elem.data.length && (nextElem.flags & this.ELF_FLAG_EXEC) === (elem.flags & this.ELF_FLAG_EXEC)) {
        const mergedData = new Uint8Array(elem.data.length + nextElem.data.length);
        mergedData.set(elem.data);
        mergedData.set(nextElem.data, elem.data.length);
        elem.data = mergedData;
      } else {
        segments.unshift(nextElem);
      }
    }
    segments.unshift(this.segments[0]);
    this.segments = segments;
  }
  setMmuPageSize(size) {
    if (!this.MMU_PAGE_SIZE_CONF && size !== this.IROM_ALIGN) {
      console.warn(`WARNING: Changing MMU page size is not supported on ${this.ROM_LOADER.CHIP_NAME}! ` + (this.IROM_ALIGN !== 0 ? `Defaulting to ${this.IROM_ALIGN / 1024}KB.` : ""));
    } else if (this.MMU_PAGE_SIZE_CONF && !this.MMU_PAGE_SIZE_CONF.includes(size)) {
      const validSizes = this.MMU_PAGE_SIZE_CONF.map((x) => `${x / 1024}KB`).join(", ");
      throw new ESPError(`${size} bytes is not a valid ${this.ROM_LOADER.CHIP_NAME} page size, select from ${validSizes}.`);
    } else {
      this.IROM_ALIGN = size;
    }
  }
};

// ../../node_modules/esptool-js/lib/image/esp8266.js
init_esp8266();
var ESP8266V2FirmwareImage = class _ESP8266V2FirmwareImage extends BaseFirmwareImage {
  constructor(rom, loadFile = null) {
    super(rom);
    this.version = 2;
    this.ROM_LOADER = rom;
    this.flashMode = 0;
    this.flashSizeFreq = 0;
    if (loadFile !== null) {
      this.loadFromFile(loadFile);
    }
  }
  async loadFromFile(fileStr) {
    const binaryData = fileStr instanceof Uint8Array ? fileStr : bstrToUi8(fileStr);
    let offset = 0;
    const segments = this.loadCommonHeader(binaryData, offset, _ESP8266V2FirmwareImage.IMAGE_V2_MAGIC);
    offset += 8;
    if (segments !== _ESP8266V2FirmwareImage.IMAGE_V2_SEGMENT) {
      console.warn(`Warning: V2 header has unexpected "segment" count ${segments} (usually 4)`);
    }
    const firstFlashMode = this.flashMode;
    const firstFlashSizeFreq = this.flashSizeFreq;
    const firstEntrypoint = this.entrypoint;
    const iromSegment = this.loadSegment(binaryData, offset, true);
    iromSegment.addr = 0;
    iromSegment.includeInChecksum = false;
    offset += 8 + iromSegment.data.length;
    const secondSegments = this.loadCommonHeader(binaryData, offset, ESP_IMAGE_MAGIC);
    offset += 8;
    if (firstFlashMode !== this.flashMode) {
      console.warn(`WARNING: Flash mode value in first header (0x${firstFlashMode.toString(16)}) disagrees with second (0x${this.flashMode.toString(16)}). Using second value.`);
    }
    if (firstFlashSizeFreq !== this.flashSizeFreq) {
      console.warn(`WARNING: Flash size/freq value in first header (0x${firstFlashSizeFreq.toString(16)}) disagrees with second (0x${this.flashSizeFreq.toString(16)}). Using second value.`);
    }
    if (firstEntrypoint !== this.entrypoint) {
      console.warn(`WARNING: Entrypoint address in first header (0x${firstEntrypoint.toString(16)}) disagrees with second header (0x${this.entrypoint.toString(16)}). Using second value.`);
    }
    for (let i = 0; i < secondSegments; i++) {
      const segment = this.loadSegment(binaryData, offset);
      offset += 8 + segment.data.length;
    }
    this.checksum = this.readChecksum(binaryData, offset);
    this.verify();
  }
  defaultOutputName(inputFile) {
    const iromSegment = this.getIromSegment();
    let iromOffs = 0;
    if (iromSegment !== null) {
      iromOffs = iromSegment.addr - ESP8266ROM.IROM_MAP_START;
    }
    const baseName2 = inputFile.replace(/\.[^/.]+$/, "");
    const FLASH_SECTOR_SIZE = 4096;
    const alignedOffset = iromOffs & ~(FLASH_SECTOR_SIZE - 1);
    return `${baseName2}-0x${alignedOffset.toString(16).padStart(5, "0")}.bin`;
  }
};
ESP8266V2FirmwareImage.IMAGE_V2_MAGIC = 234;
ESP8266V2FirmwareImage.IMAGE_V2_SEGMENT = 4;

// ../../node_modules/esptool-js/lib/index.js
init_rom();

// ../../packages/flasher-core/dist/nvs-image.js
var CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++)
      c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc322(data, start = 0) {
  let crc = ~start >>> 0;
  for (let i = 0; i < data.length; i++)
    crc = CRC_TABLE[(crc ^ data[i]) & 255] ^ crc >>> 8;
  return ~crc >>> 0;
}

// ../../packages/flasher-core/dist/device-status.js
var LOADER_MARKER = "Papilio ESP Bootloader";
var APP_MARKER = "FPGA Companion";
function classifyStatusResponseText(bodyText) {
  if (bodyText.includes(LOADER_MARKER))
    return "loader";
  if (bodyText.includes(APP_MARKER))
    return "app";
  return "unknown";
}

// ../../packages/flasher-core/dist/image-type.js
var ESP32_IMAGE_MAGIC = 233;
var GOWIN_PREAMBLE_LENGTH = 22;
var GOWIN_SYNC_A5 = 165;
var GOWIN_SYNC_C3 = 195;
function detectBinaryImageType(data) {
  if (data.length > 0 && data[0] === ESP32_IMAGE_MAGIC) {
    return "esp32";
  }
  if (data.length >= GOWIN_PREAMBLE_LENGTH + 2 && data.subarray(0, GOWIN_PREAMBLE_LENGTH).every((value) => value === 255) && data[GOWIN_PREAMBLE_LENGTH] === GOWIN_SYNC_A5 && data[GOWIN_PREAMBLE_LENGTH + 1] === GOWIN_SYNC_C3) {
    return "fpga";
  }
  return "unknown";
}

// ../../packages/flasher-core/dist/lifecycle.js
async function ensureHttpLoader(ip, port = OTA_PORT, options = {}) {
  const initialText = await fetchDeviceStatusText(ip, port);
  const initialRole = classifyStatusResponseText(initialText);
  if (initialRole === "loader")
    return { identity: "loader", handedOff: false };
  if (initialRole !== "app") {
    throw new Error("HTTP status endpoint did not positively identify a Papilio loader or compatible application.");
  }
  let handoffError = "";
  try {
    const handoffStatus = await requestGotoLoader(ip, port);
    if (handoffStatus === 404) {
      throw new Error("The identified application does not support POST /goto-loader; use explicit USB recovery if available.");
    }
    if (handoffStatus < 200 || handoffStatus >= 300) {
      throw new Error(`Application loader handoff failed with HTTP ${handoffStatus}.`);
    }
  } catch (error) {
    if (!(error instanceof TypeError) && !(error instanceof DOMException && error.name === "AbortError")) {
      throw error;
    }
    handoffError = `Handoff response was not received: ${error.message}.`;
  }
  const timeoutMs = options.timeoutMs ?? 2e4;
  const pollIntervalMs = options.pollIntervalMs ?? 500;
  const deadline = Date.now() + timeoutMs;
  let lastError = handoffError;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    try {
      const text = await fetchDeviceStatusText(ip, port);
      const role = classifyStatusResponseText(text);
      if (role === "loader") {
        return { identity: "loader", handedOff: true, ...handoffError && { handoffWarning: handoffError } };
      }
      if (role === "unknown")
        lastError = `${handoffError} HTTP endpoint responded with an unknown firmware identity.`.trim();
    } catch (error) {
      const message = error instanceof Error ? error.message : "HTTP status probe failed.";
      lastError = `${handoffError} ${message}`.trim();
    }
  }
  throw new Error(`Timed out waiting for the resident loader after HTTP handoff. ${lastError}`.trim());
}

// ../../packages/flasher-core/dist/gowin-fs.js
var CHAR_0 = 48;
var CHAR_1 = 49;
var CHAR_SLASH = 47;
var CHAR_LF = 10;
var CHAR_CR = 13;
var CHAR_SPACE = 32;
var CHAR_TAB = 9;
var MAX_FS_TEXT_LENGTH = 2097152 * 8 * 2;
function isSpace(c) {
  return c === CHAR_SPACE || c === CHAR_TAB || c === CHAR_CR;
}
function isGowinFsText(data) {
  let i = 0;
  if (data.length >= 3 && data[0] === 239 && data[1] === 187 && data[2] === 191)
    i = 3;
  while (i < data.length && (isSpace(data[i]) || data[i] === CHAR_LF))
    i++;
  if (i >= data.length)
    return false;
  const c = data[i];
  if (c === CHAR_SLASH)
    return i + 1 < data.length && data[i + 1] === CHAR_SLASH;
  return c === CHAR_0 || c === CHAR_1;
}
function parseGowinFs(input) {
  const data = typeof input === "string" ? new TextEncoder().encode(input) : input;
  if (data.length > MAX_FS_TEXT_LENGTH) {
    throw new Error(`The .fs file is too large (${data.length} characters).`);
  }
  const out = new Uint8Array(Math.ceil(data.length / 8));
  let outLength = 0;
  let current = 0;
  let bitCount = 0;
  let line = 1;
  let lineStart = true;
  let inComment = false;
  let i = 0;
  if (data.length >= 3 && data[0] === 239 && data[1] === 187 && data[2] === 191)
    i = 3;
  for (; i < data.length; i++) {
    const c = data[i];
    if (c === CHAR_LF) {
      line++;
      lineStart = true;
      inComment = false;
      continue;
    }
    if (inComment)
      continue;
    if (isSpace(c))
      continue;
    if (lineStart && c === CHAR_SLASH) {
      if (i + 1 < data.length && data[i + 1] === CHAR_SLASH) {
        inComment = true;
        continue;
      }
    }
    lineStart = false;
    if (c !== CHAR_0 && c !== CHAR_1) {
      throw new Error(`Line ${line} of the .fs file has a character other than 0 or 1, so it isn't a Gowin bitstream.`);
    }
    current = current << 1 | c - CHAR_0;
    bitCount++;
    if (bitCount === 8) {
      out[outLength++] = current;
      current = 0;
      bitCount = 0;
    }
  }
  if (bitCount !== 0) {
    throw new Error(`The .fs file has ${outLength * 8 + bitCount} bits, which isn't a whole number of bytes.`);
  }
  if (outLength === 0) {
    throw new Error("The .fs file has no bitstream data.");
  }
  return out.slice(0, outLength);
}
function normalizeFpgaImage(data) {
  return isGowinFsText(data) ? parseGowinFs(data) : data;
}

// ../../packages/flasher-core/dist/system-roms.js
var KB = 1024;
var SYSTEM_ROM_SLOTS = [
  {
    id: "ks31",
    group: "Amiga (NanoMig)",
    label: "Kickstart 3.1",
    addr: 4194304,
    sizes: [512 * KB],
    check: "kickstart",
    help: "512 KB, the default. Decrypted ROM only.",
    want: "Kickstart v3.1 rev 40.63 (A500/A600/A2000), 512 KB, decrypted."
  },
  {
    id: "ks13",
    group: "Amiga (NanoMig)",
    label: "Kickstart 1.3",
    addr: 7340032,
    sizes: [256 * KB, 512 * KB],
    check: "kickstart",
    copies: { [256 * KB]: [7602176] },
    help: "256 KB (written twice, as NanoMig expects) or the 512 KB HDD-boot ROM.",
    want: "Kickstart v1.3 rev 34.5 (A500/A1000/A2000), 256 KB, or the 512 KB HDD-boot 1.3."
  },
  {
    id: "ks32",
    group: "Amiga (NanoMig)",
    label: "Kickstart 3.2",
    addr: 7864320,
    sizes: [512 * KB],
    check: "kickstart",
    help: "512 KB.",
    want: "Kickstart v3.2, 512 KB, decrypted."
  },
  {
    id: "mac",
    group: "Macintosh (NanoMac)",
    label: "Mac Plus ROM",
    addr: 4718592,
    sizes: [128 * KB],
    check: "macplus",
    help: "128 KB plusrom.bin.",
    want: 'Mac Plus ROM (plusrom.bin), 128 KB. Version 3 "Loud Harmonicas" (4D1F8172) is the usual one.'
  },
  {
    id: "tos-st",
    group: "Atari ST (MiSTeryNano)",
    label: "TOS, ST (e.g. 1.04)",
    addr: 1048576,
    sizes: [192 * KB, 256 * KB],
    check: "none",
    help: "192 KB TOS or 256 KB EmuTOS.",
    want: "Atari TOS 1.04 for the ST (192 KB), or EmuTOS 256 KB (free)."
  },
  {
    id: "tos-ste",
    group: "Atari ST (MiSTeryNano)",
    label: "TOS, STE (e.g. 1.62)",
    addr: 1310720,
    sizes: [192 * KB, 256 * KB],
    check: "none",
    help: "192 KB TOS or 256 KB EmuTOS.",
    want: "Atari TOS 1.62 for the STE (192 KB), or EmuTOS 256 KB (free)."
  },
  {
    id: "tos-st2",
    group: "Atari ST (MiSTeryNano)",
    label: "TOS, secondary ST (e.g. 2.06)",
    addr: 1572864,
    sizes: [192 * KB, 256 * KB],
    check: "none",
    help: "Optional second ST ROM.",
    want: "Atari TOS 2.06, 256 KB. Optional second ROM."
  },
  {
    id: "tos-ste2",
    group: "Atari ST (MiSTeryNano)",
    label: "TOS, secondary STE (e.g. 2.06)",
    addr: 1835008,
    sizes: [192 * KB, 256 * KB],
    check: "none",
    help: "Optional second STE ROM.",
    want: "Atari TOS 2.06, 256 KB. Optional second ROM."
  },
  {
    id: "c64-dolphin",
    group: "Commodore 64 (C64Nano) 1541 DOS",
    label: "Dolphin DOS 2",
    addr: 2097152,
    sizes: [32 * KB],
    check: "none",
    help: "32 KB, the default drive ROM.",
    want: "Dolphin DOS 2.0 for the 1541, 32 KB. The default drive ROM."
  },
  {
    id: "c64-cbm",
    group: "Commodore 64 (C64Nano) 1541 DOS",
    label: "CBM DOS 2.6",
    addr: 2146304,
    sizes: [16 * KB],
    check: "none",
    help: "16 KB, the stock 1541 ROM.",
    want: "Commodore 1541 DOS 2.6 (CBM DOS), 16 KB."
  },
  {
    id: "c64-speed",
    group: "Commodore 64 (C64Nano) 1541 DOS",
    label: "SpeedDOS Plus",
    addr: 2179072,
    sizes: [16 * KB],
    check: "none",
    help: "16 KB, optional.",
    want: "SpeedDOS Plus for the 1541, 16 KB. Optional."
  },
  {
    id: "c64-jiffy",
    group: "Commodore 64 (C64Nano) 1541 DOS",
    label: "JiffyDOS",
    addr: 2211840,
    sizes: [16 * KB],
    check: "none",
    help: "16 KB, optional.",
    want: "JiffyDOS 1541 ROM, 16 KB. Optional."
  }
];
function kickstartChecksumOk(data) {
  if (data.length % 4)
    return false;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    total += v.getUint32(i, false);
    if (total > 4294967295)
      total = (total & 4294967295) + 1;
  }
  return total === 4294967295;
}
function macPlusChecksum(data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let sum = 0;
  for (let i = 4; i + 1 < data.length; i += 2)
    sum = sum + v.getUint16(i, false) >>> 0;
  return { stored: v.getUint32(0, false), computed: sum };
}

// ../../packages/flasher-core/dist/rom-detect.js
var KB2 = 1024;
var CANDIDATE_SIZES = /* @__PURE__ */ new Set([16 * KB2, 32 * KB2, 128 * KB2, 192 * KB2, 256 * KB2, 512 * KB2]);
function u16(d, o) {
  return d[o] << 8 | d[o + 1];
}
function ascii(d, start, end) {
  let s = "";
  for (let i = start; i < Math.min(end, d.length); i++)
    s += String.fromCharCode(d[i]);
  return s;
}
var KICKSTART_NAMES = { 31: "1.0", 33: "1.2", 34: "1.3", 37: "2.04", 38: "2.05", 39: "3.0", 40: "3.1", 45: "3.1.4", 46: "3.1.4", 47: "3.2" };
var MAC_ROMS = { 1293872865: "Mac Plus ROM v1", 1293871841: "Mac Plus ROM v2", 1293910386: "Mac Plus ROM v3" };
var TOS_VERSIONS = {
  256: { name: "TOS 1.00", slots: ["tos-st"] },
  258: { name: "TOS 1.02", slots: ["tos-st"] },
  260: { name: "TOS 1.04", slots: ["tos-st"] },
  262: { name: "TOS 1.06", slots: ["tos-ste"] },
  354: { name: "TOS 1.62", slots: ["tos-ste"] },
  518: { name: "TOS 2.06", slots: ["tos-st2", "tos-ste2"] }
};
function identifyRom(fileName, data) {
  const size = data.length;
  const name = fileName.toLowerCase();
  if (size >= 11 && ascii(data, 0, 11) === "AMIROMTYPE1") {
    return {
      label: "Encrypted Amiga Forever ROM",
      slotIds: [],
      confidence: "certain",
      note: "Encrypted Cloanto ROM. It cannot be used; use a decrypted ROM or your own dump."
    };
  }
  if ((size === 256 * KB2 || size === 512 * KB2) && kickstartChecksumOk(data)) {
    const major = u16(data, 12);
    const rev = u16(data, 14);
    const ver = KICKSTART_NAMES[major];
    const label = `Kickstart ${ver ?? `v${major}`} (${major}.${rev})`;
    if (major === 40 && size === 512 * KB2)
      return { label, slotIds: ["ks31"], confidence: "certain" };
    if (major === 47 && size === 512 * KB2)
      return { label, slotIds: ["ks32"], confidence: "certain" };
    if (major === 34)
      return { label, slotIds: ["ks13"], confidence: "certain" };
    return { label, slotIds: [], confidence: "certain", note: `No slot for ${label}; NanoMig uses Kickstart 1.3, 3.1 or 3.2.` };
  }
  if (size === 128 * KB2) {
    const { stored, computed } = macPlusChecksum(data);
    if (stored === computed) {
      return {
        label: MAC_ROMS[stored] ?? "Mac ROM",
        slotIds: MAC_ROMS[stored] ? ["mac"] : [],
        confidence: MAC_ROMS[stored] ? "certain" : "likely",
        note: MAC_ROMS[stored] ? void 0 : "A valid Mac ROM, but not a known Plus ROM; NanoMac needs a Plus ROM."
      };
    }
  }
  if (size === 192 * KB2 || size === 256 * KB2 || size === 512 * KB2) {
    if (size === 256 * KB2 && ascii(data, 0, size).includes("EmuTOS")) {
      return {
        label: "EmuTOS 256 KB",
        slotIds: ["tos-st", "tos-ste"],
        confidence: "likely",
        note: "EmuTOS runs on both ST and STE, so it is offered for both slots."
      };
    }
    if (data[0] === 96) {
      const tos = TOS_VERSIONS[u16(data, 2)];
      if (tos)
        return { label: tos.name, slotIds: tos.slots, confidence: "certain" };
      return { label: `Atari TOS 0x${u16(data, 2).toString(16)}`, slotIds: [], confidence: "likely", note: "This TOS version has no slot (MiSTeryNano supports ST and STE TOS)." };
    }
  }
  if (size === 32 * KB2 || size === 16 * KB2) {
    if (/dolphin/.test(name) && size === 32 * KB2)
      return { label: "Dolphin DOS 2 (by file name)", slotIds: ["c64-dolphin"], confidence: "likely" };
    if (/jiffy/.test(name) && size === 16 * KB2)
      return { label: "JiffyDOS (by file name)", slotIds: ["c64-jiffy"], confidence: "likely" };
    if (/speed/.test(name) && size === 16 * KB2)
      return { label: "SpeedDOS Plus (by file name)", slotIds: ["c64-speed"], confidence: "likely" };
    if (/(cbm|1541|325302|901229|dos2\.?6)/.test(name) && size === 16 * KB2)
      return {
        label: "CBM 1541 DOS (by file name)",
        slotIds: ["c64-cbm"],
        confidence: "guess",
        note: "Matched by name and size only."
      };
  }
  return null;
}

// ../../packages/flasher-core/dist/zip.js
var u162 = (d, o) => d[o] | d[o + 1] << 8;
var u32 = (d, o) => (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0;
var ZIP64_MSG = "Zip64 files aren't supported. Unzip this one first and drop the image itself.";
function readZip(data) {
  const min = Math.max(0, data.length - 22 - 65535);
  let eocd = -1;
  for (let i = data.length - 22; i >= min; i--) {
    if (u32(data, i) === 101010256) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error(data.length >= 4 && u32(data, 0) === 67324752 ? "The zip file is cut short." : "This isn't a zip file.");
  }
  if (eocd >= 20 && u32(data, eocd - 20) === 117853008)
    throw new Error(ZIP64_MSG);
  const count = u162(data, eocd + 10);
  const cdSize = u32(data, eocd + 12);
  const cdOffset = u32(data, eocd + 16);
  if (count === 65535 || cdOffset === 4294967295 || cdSize === 4294967295)
    throw new Error(ZIP64_MSG);
  if (cdOffset + cdSize > data.length)
    throw new Error("The zip file is cut short.");
  const entries = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > data.length || u32(data, p) !== 33639248)
      throw new Error("The zip's file list is damaged.");
    const nameLen = u162(data, p + 28);
    const extraLen = u162(data, p + 30);
    const commentLen = u162(data, p + 32);
    const name = new TextDecoder("utf-8").decode(data.subarray(p + 46, p + 46 + nameLen));
    const compressedSize = u32(data, p + 20);
    const size = u32(data, p + 24);
    const localOffset = u32(data, p + 42);
    if (compressedSize === 4294967295 || size === 4294967295 || localOffset === 4294967295)
      throw new Error(ZIP64_MSG);
    if (!name.endsWith("/")) {
      entries.push({ name, method: u162(data, p + 10), flags: u162(data, p + 8), crc32: u32(data, p + 16), compressedSize, size, localOffset });
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { data, entries };
}
function zipEntryProblem(entry) {
  if (entry.flags & 1)
    return `${entry.name} is password-protected. Unzip it yourself first and drop the image itself.`;
  if (entry.method !== 0 && entry.method !== 8) {
    const what = entry.method === 14 ? "LZMA" : entry.method === 12 ? "bzip2" : entry.method === 9 ? "Deflate64" : `method ${entry.method}`;
    return `${entry.name} is packed with ${what}, which this page can't open. Re-zip it as a normal zip (or unzip it first) and try again.`;
  }
  return null;
}
async function readLimited(stream, limit, what) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done)
        break;
      total += value.length;
      if (total > limit) {
        await reader.cancel().catch(() => {
        });
        throw new Error(`${what} unpacks to more than the ${limit} bytes the file says it has, so it was stopped (damaged file, or a zip bomb).`);
      }
      chunks.push(value);
    }
  } catch (err2) {
    if (err2 instanceof Error && /unpacks to more than/.test(err2.message))
      throw err2;
    throw new Error(`${what} is damaged and can't be unpacked (${err2 instanceof Error ? err2.message : err2}).`);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
function inflate2(raw, format, limit, what) {
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream(format));
  return readLimited(stream, limit, what);
}
async function zipEntryData(zip, entry) {
  const d = zip.data;
  const problem = zipEntryProblem(entry);
  if (problem)
    throw new Error(problem);
  if (entry.localOffset + 30 > d.length || u32(d, entry.localOffset) !== 67324752)
    throw new Error(`${entry.name}: the zip's local header is damaged.`);
  const start = entry.localOffset + 30 + u162(d, entry.localOffset + 26) + u162(d, entry.localOffset + 28);
  if (start + entry.compressedSize > d.length)
    throw new Error("The zip file is cut short.");
  const raw = d.subarray(start, start + entry.compressedSize);
  const out = entry.method === 0 ? raw : await inflate2(raw, "deflate-raw", entry.size, entry.name);
  if (out.length !== entry.size)
    throw new Error(`${entry.name}: the zip entry is ${out.length} bytes, expected ${entry.size}.`);
  if (crc322(out) !== entry.crc32)
    throw new Error(`${entry.name}: the zip entry is damaged (CRC32 mismatch).`);
  return out;
}
var isGzip = (d) => d.length >= 18 && d[0] === 31 && d[1] === 139 && d[2] === 8;
async function gunzipData(data, name = "The file", maxBytes = Infinity) {
  if (!isGzip(data))
    throw new Error(`${name} isn't a gzip file.`);
  const claimed = u32(data, data.length - 4);
  const crc = u32(data, data.length - 8);
  if (claimed > maxBytes)
    throw new Error(`${name} unpacks to ${claimed} bytes, more than the ${maxBytes} this page unpacks.`);
  const out = await inflate2(data, "gzip", claimed, name);
  if (out.length !== claimed)
    throw new Error(`${name} unpacks to ${out.length} bytes, expected ${claimed}.`);
  if (crc322(out) !== crc)
    throw new Error(`${name} is damaged (CRC32 mismatch).`);
  return out;
}

// ../../packages/flasher-core/dist/arcade-rom.js
var hex8 = (n) => n.toString(16).padStart(8, "0");
function hexBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++)
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
var partsOf = (r) => r.items.filter((i) => i.type === "part");
var crcsOf = (p) => [p.crc32.toLowerCase(), ...(p.alt ?? []).map((c) => c.toLowerCase())];
function indexZips(zips) {
  const map = /* @__PURE__ */ new Map();
  for (const zip of zips)
    for (const entry of zip.entries)
      if (entry.size > 0 && !map.has(hex8(entry.crc32)))
        map.set(hex8(entry.crc32), { zip, entry });
  return map;
}
function matchRecipe(recipe, zips) {
  const idx = indexZips(zips);
  const seen = /* @__PURE__ */ new Set();
  const missing = [];
  let found = 0;
  for (const p of partsOf(recipe)) {
    const key = p.crc32.toLowerCase();
    if (seen.has(key))
      continue;
    seen.add(key);
    const hit = crcsOf(p).map((c) => idx.get(c)).find((h) => h && h.entry.size === p.size);
    if (hit)
      found++;
    else
      missing.push(p.name);
  }
  return { recipe, found, needed: seen.size, missing };
}
function matchRecipes(recipes, zips) {
  return recipes.map((r) => matchRecipe(r, zips)).filter((m) => m.found > 0).sort((a, b) => b.found / b.needed - a.found / a.needed || b.found - a.found);
}
function missingPartsMessage(match) {
  const zips = match.recipe.mame_zips.map((z) => `${z}.zip`).join(", ");
  return `${match.recipe.title}: ${match.missing.length} of ${match.needed} ROM files are missing (${match.missing.join(", ")}). The set is ${zips}; add the ones you haven't dropped.`;
}
async function buildArcadeRom(recipe, zips) {
  const match = matchRecipe(recipe, zips);
  if (match.missing.length)
    throw new Error(missingPartsMessage(match));
  const idx = indexZips(zips);
  const cache = /* @__PURE__ */ new Map();
  const chunks = [];
  let total = 0;
  const push = (b) => {
    chunks.push(b);
    total += b.length;
  };
  for (const item of recipe.items) {
    const rep = item.repeat ?? 1;
    if (item.type === "part") {
      const key = item.crc32.toLowerCase();
      let data = cache.get(key);
      if (!data) {
        const hit = crcsOf(item).map((c) => idx.get(c)).find((h) => h && h.entry.size === item.size);
        data = await zipEntryData(hit.zip, hit.entry);
        cache.set(key, data);
      }
      for (let i = 0; i < rep; i++)
        push(data);
    } else if (item.type === "literal") {
      const b = hexBytes(item.hex);
      for (let i = 0; i < rep; i++)
        push(b);
    } else {
      push(new Uint8Array(item.size).fill(item.value ?? 0));
    }
  }
  const stream = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    stream.set(c, o);
    o += c.length;
  }
  for (const p of recipe.patches ?? []) {
    const b = hexBytes(p.hex);
    if (p.offset + b.length > stream.length)
      throw new Error(`${recipe.title}: a patch at ${p.offset} lies outside the ROM data.`);
    stream.set(b, p.offset);
  }
  let out = stream;
  if (recipe.variant_byte) {
    if (stream.length > recipe.variant_byte.offset)
      throw new Error(`${recipe.title}: the ROM data runs into the variant byte.`);
    out = new Uint8Array(recipe.variant_byte.offset + 1);
    out.set(stream);
    out[recipe.variant_byte.offset] = recipe.variant_byte.value;
  }
  if (out.length !== recipe.size)
    throw new Error(`${recipe.title}: built ${out.length} bytes, the recipe says ${recipe.size}.`);
  return out;
}

// ../../packages/flasher-core/dist/data/cores.json
var cores_default = {
  schema: 1,
  about: "Papilio Retrocade core catalog. Hand-written fields only; scripts/fetch-cores.mjs adds each core's latest release, file size and SHA-256 at build time. Game and system ROMs are never listed here as files: owners supply them.",
  cores: [
    {
      id: "c64",
      name: "Commodore 64",
      repo: "Papilio-Retrocade/C64Nano",
      tagPattern: "-retrocade$",
      assetPattern: "\\.(bin|fs)$",
      companion: { coreId: 2, xmlName: "C64Nano" },
      romDir: "c64",
      games: [
        { ext: ["d64", "g64"], kind: "floppy", label: "Disk" },
        { ext: ["crt"], kind: "cartridge", label: "Cartridge" },
        { ext: ["prg"], kind: "program", label: "Program" },
        { ext: ["tap"], kind: "tape", label: "Tape" }
      ],
      bios: [
        { slot: "c64-dolphin", store: "flash", required: true, free: false, note: "The 1541 drive needs a DOS ROM in flash to load disks." }
      ],
      license: "GPL-3.0",
      preinstall: true
    },
    {
      id: "amiga",
      name: "Amiga 500",
      repo: "Papilio-Retrocade/NanoMig",
      tagPattern: "-retrocade$",
      assetPattern: "\\.(bin|fs)$",
      companion: { coreId: 4, xmlName: "NanoMig" },
      romDir: "amiga",
      games: [
        { ext: ["adf"], kind: "floppy", label: "Floppy" },
        { ext: ["hdf"], kind: "harddisk", label: "Hard disk" }
      ],
      bios: [
        { slot: "ks13", store: "sd-or-flash", sdFile: "kick.rom", required: true, free: false, note: "Kickstart 1.3 or 3.1. The core reads /roms/amiga/kick.rom from the SD card, or its flash slot if the file is missing." },
        { slot: "ks31", store: "flash", required: false, free: false }
      ],
      license: "GPL-3.0",
      preinstall: true
    },
    {
      id: "atarist",
      name: "Atari ST",
      repo: "Papilio-Retrocade/MiSTeryNano",
      tagPattern: "-retrocade$",
      assetPattern: "\\.(bin|fs)$",
      companion: { coreId: 1, xmlName: "MiSTeryNano" },
      romDir: "atarist",
      games: [
        { ext: ["st"], kind: "floppy", label: "Floppy" },
        { ext: ["hd", "img"], kind: "harddisk", label: "Hard disk" }
      ],
      bios: [
        { slot: "tos-st", store: "flash", required: true, free: true, note: "TOS 1.04, or the free EmuTOS." }
      ],
      license: "GPL-3.0",
      preinstall: true
    },
    {
      id: "macplus",
      name: "Macintosh Plus",
      repo: "Papilio-Retrocade/NanoMac",
      tagPattern: "-retrocade$",
      assetPattern: "\\.(bin|fs)$",
      companion: { coreId: 0, xmlName: "NanoMac" },
      romDir: "macplus",
      games: [
        { ext: ["dsk"], kind: "floppy", label: "Floppy", sizes: [409600, 819200] },
        { ext: ["vhd"], kind: "harddisk", label: "SCSI disk" }
      ],
      bios: [
        { slot: "mac", store: "flash", required: true, free: false, note: "Mac Plus ROM (plusrom.bin)." }
      ],
      swapNote: "The Mac Plus has one internal floppy: if it was already past startup, choose Reset in the OSD so it boots the new disk.",
      license: "GPL-3.0",
      preinstall: true
    },
    {
      id: "apple2",
      name: "Apple IIe",
      repo: "Papilio-Retrocade/NanoApple2",
      tagPattern: "-retrocade$",
      assetPattern: "\\.(bin|fs)$",
      companion: { coreId: 0, xmlName: "NanoAppleIIe" },
      romDir: "apple2",
      games: [
        { ext: ["nib"], kind: "floppy", label: "Disk" },
        { ext: ["hdv"], kind: "harddisk", label: "Hard disk" }
      ],
      bios: [],
      license: "GPL-3.0",
      preinstall: true
    },
    {
      id: "trs80",
      name: "TRS-80 Model I",
      repo: "Papilio-Retrocade/TRS80Nano",
      tagPattern: "-retrocade$",
      assetPattern: "trs80nano_retrocade\\.(bin|fs)$",
      companion: { coreId: 0, xmlName: "TRS80Nano" },
      romDir: "trs80",
      games: [
        { ext: ["dsk", "jv1"], kind: "floppy", label: "Disk" },
        { ext: ["cas"], kind: "tape", label: "Cassette" },
        { ext: ["cmd", "bas"], kind: "program", label: "Program" }
      ],
      bios: [
        { slot: "trs80-level2", store: "sd", sdFile: "level2.rom", required: true, free: false, note: "Level II ROM, 12 or 14 KB. Picked in the menu under Storage, Load ROM after each power-up." }
      ],
      license: "GPL-3.0",
      preinstall: true
    },
    {
      id: "a2600",
      name: "Atari 2600",
      repo: "Papilio-Retrocade/A2600Nano",
      tagPattern: "-retrocade$",
      assetPattern: "a2600nano_retrocade\\.bin$",
      companion: { coreId: 5, xmlName: "A2600Nano" },
      romDir: "a2600",
      games: [
        { ext: ["a26", "bin", "f8", "f6", "fe", "e0", "3f", "f4", "p2", "fa", "cv", "2k", "ua", "e7", "f0", "32", "ar"], kind: "cartridge", label: "Cartridge", maxSize: 65536 }
      ],
      bios: [],
      license: "GPL-3.0",
      preinstall: true
    },
    {
      id: "snes",
      name: "Super Nintendo",
      repo: "Papilio-Retrocade/snescore",
      tagPattern: "retrocade",
      assetPattern: "\\.(bin|fs)$",
      companion: { coreId: 0, xmlName: "SNES" },
      romDir: "snes",
      games: [
        { ext: ["sfc", "smc"], kind: "cartridge", label: "Cartridge" }
      ],
      bios: [],
      license: "GPL-3.0",
      preinstall: true,
      variantLabel: "SDRAM",
      variants: [
        {
          id: "snesddr3",
          label: "DDR3 (test version)",
          tagPattern: "-ddr3(-|$)",
          assetPattern: "snes_ddr3\\.bin$",
          xmlName: "SNES-DDR3",
          note: "Test version: runs from the Tang module's DDR3 memory instead of the SDRAM chip. Same games, same menu. If a game hangs, glitches or sounds wrong, try it on the SDRAM version too and tell us at community.papilioworks.com."
        }
      ]
    },
    {
      id: "pce",
      name: "PC Engine / TurboGrafx-16",
      repo: "Papilio-Retrocade/PCENano",
      tagPattern: "-retrocade$",
      assetPattern: "pce_retrocade\\.bin$",
      companion: { coreId: 0, xmlName: "PCE" },
      romDir: "pce",
      games: [
        { ext: ["pce", "sgx"], kind: "cartridge", label: "HuCard / SuperGrafx" }
      ],
      bios: [],
      license: "GPL-3.0",
      preinstall: true
    },
    {
      id: "megadrive",
      name: "Sega Mega Drive / Genesis",
      repo: "Papilio-Retrocade/MegaDriveNano",
      tagPattern: "^v[0-9]+\\.[0-9]+\\.[0-9]+$",
      assetPattern: "megadrive_retrocade\\.bin$",
      companion: { coreId: 0, xmlName: "MegaDrive" },
      romDir: "megadrive",
      games: [
        { ext: ["md", "gen"], kind: "cartridge", label: "Cartridge" }
      ],
      bios: [],
      license: "GPL-3.0",
      preinstall: true
    },
    {
      id: "gameboy",
      name: "Game Boy / Game Boy Color",
      repo: "Papilio-Retrocade/open-pocket-gbc",
      tagPattern: "-retrocade$",
      assetPattern: "gb_retrocade\\.bin$",
      companion: { coreId: 0, xmlName: "GameBoy" },
      romDir: "gameboy",
      games: [
        { ext: ["gb", "gbc"], kind: "cartridge", label: "Cartridge" }
      ],
      bios: [],
      license: "GPL-3.0",
      preinstall: true
    },
    {
      id: "atari800",
      name: "Atari 800XL",
      repo: "Papilio-Retrocade/Atari800Nano",
      tagPattern: "-retrocade$",
      assetPattern: "atari800-retrocade\\.bin$",
      companion: { coreId: 0, xmlName: "Atari800" },
      romDir: "atari800",
      games: [
        { ext: ["atr", "xfd"], kind: "floppy", label: "Disk image" },
        { ext: ["xex"], kind: "program", label: "XEX program" },
        { ext: ["car", "rom"], kind: "cartridge", label: "Cartridge" }
      ],
      bios: [],
      license: "Non-commercial (Mark Watson, Atari800Core)",
      preinstall: false
    },
    {
      id: "sega8",
      name: "Game Gear / Master System",
      repo: "Papilio-Retrocade/PCENano",
      tagPattern: "^sega8-v[0-9.]+$",
      assetPattern: "sega8_retrocade\\.bin$",
      companion: { coreId: 0, xmlName: "Sega 8-bit" },
      romDir: "gamegear",
      games: [
        { ext: ["gg"], kind: "cartridge", label: "Game Gear cartridge" }
      ],
      bios: [],
      license: "GPL-3.0",
      preinstall: true
    },
    {
      id: "nes",
      name: "Nintendo (NES)",
      repo: "Papilio-Retrocade/nestang",
      tagPattern: "retrocade",
      assetPattern: "nestang_retrocade\\.(bin|fs)$",
      companion: { coreId: 7, xmlName: null },
      romDir: "nes",
      games: [
        { ext: ["nes"], kind: "cartridge", label: "Cartridge" }
      ],
      bios: [],
      license: "GPL-3.0",
      preinstall: true,
      variantLabel: "SDRAM",
      variants: [
        {
          id: "nesddr3",
          label: "DDR3 (test version)",
          tagPattern: "-ddr3(-|$)",
          assetPattern: "nes_ddr3\\.bin$",
          xmlName: "NES-DDR3",
          coreId: 0,
          note: "Test version: runs from the Tang module's DDR3 memory instead of the SDRAM chip. Same games, same menu. If a game hangs, glitches or sounds wrong, try it on the SDRAM version too and tell us at community.papilioworks.com."
        }
      ]
    },
    {
      id: "arcade",
      name: "Arcade",
      repo: "Papilio-Retrocade/ArcadeNano",
      tagPattern: "^v0\\.([2-9]|[1-9][0-9]+)\\.[0-9]+$",
      assetPattern: "_retrocade\\.bin$",
      companion: { coreId: 0, xmlName: null },
      romDir: "arcade",
      games: [
        { ext: ["zip"], kind: "arcade", label: "MAME zip" }
      ],
      bios: [],
      swapNote: "Each arcade game is its own core. The Loader builds the game's .rom from your MAME zip and saves it as /roms/arcade/<game>.rom; the core starts it from there.",
      arcade: {
        games: [
          { id: "pacman", name: "Pac-Man", xmlName: "Pac-Man", assetPattern: "^pacman_retrocade\\.bin$" },
          { id: "galaga", name: "Galaga", xmlName: "Galaga", assetPattern: "^galaga_retrocade\\.bin$" },
          { id: "galaxian", name: "Galaxian", xmlName: "Galaxian", assetPattern: "^galaxian_retrocade\\.bin$" },
          { id: "invaders", name: "Space Invaders", xmlName: "Space Invaders", assetPattern: "^invaders_retrocade\\.bin$" },
          { id: "centiped", name: "Centipede", xmlName: "Centipede", assetPattern: "^centipede_retrocade\\.bin$" },
          { id: "scramble", name: "Scramble", xmlName: "Scramble", assetPattern: "^scramble_retrocade\\.bin$" },
          { id: "amidar", name: "Amidar", xmlName: "Amidar", assetPattern: "^amidar_retrocade\\.bin$" },
          { id: "frogger", name: "Frogger", xmlName: "Frogger", assetPattern: "^frogger_retrocade\\.bin$" },
          { id: "scobra", name: "Super Cobra", xmlName: "Super Cobra", assetPattern: "^scobra_retrocade\\.bin$" }
        ]
      },
      license: "GPL-3.0 (core sources; some parts non-commercial: see LICENSES.md in the repo)",
      preinstall: false
    }
  ]
};

// ../../packages/flasher-core/dist/data/arcade-recipes.json
var arcade_recipes_default = {
  centiped: {
    recipe_version: 1,
    game: "centiped",
    title: "Centipede",
    rom_file: "centiped.rom",
    size: 12544,
    mame_zips: [
      "centiped"
    ],
    items: [
      {
        type: "part",
        name: "136001-407.d1",
        crc32: "c4d995eb",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "136001-408.e1",
        crc32: "bcdebe1b",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "136001-409.fh1",
        crc32: "66d7b04a",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "136001-410.j1",
        crc32: "33ce4640",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "136001-211.f7",
        crc32: "880acfb9",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "136001-212.hj7",
        crc32: "b1397029",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "136001-213.p4",
        crc32: "6fa3093a",
        size: 256,
        repeat: 1
      }
    ],
    alternates: [],
    notes: "Part names, sizes and CRC32 only. alternates is empty: no other set has been verified on the board."
  },
  galaga: {
    recipe_version: 1,
    game: "galaga",
    title: "Galaga",
    rom_file: "galaga.rom",
    size: 43008,
    mame_zips: [
      "galaga",
      "namco51",
      "namco54"
    ],
    items: [
      {
        type: "part",
        name: "3200a",
        crc32: "3ef0b053",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "3300b",
        crc32: "1b280831",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "3400c",
        crc32: "16233d33",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "3500d",
        crc32: "0aaf5c23",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "3600e",
        crc32: "bc556e76",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "3700g",
        crc32: "b07f0aa4",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "2800l",
        crc32: "ad447c80",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "2700k",
        crc32: "dd6f1afc",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "2600j",
        crc32: "58b2f47c",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "2600j",
        crc32: "58b2f47c",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "51xx",
        crc32: "c2f57ef8",
        size: 1024,
        repeat: 1
      },
      {
        type: "part",
        name: "54xx",
        crc32: "ee7357e0",
        size: 1024,
        repeat: 1
      }
    ],
    alternates: [],
    notes: 'Midway set 1 (MRA "Galaga (Midway, Set 1)"). Namco 51xx/54xx MCU ROMs come from the namco51 and namco54 zips. No other set verified on the board.'
  },
  galaxian: {
    recipe_version: 1,
    game: "galaxian",
    title: "Galaxian",
    rom_file: "galaxian.rom",
    size: 24608,
    mame_zips: [
      "galaxian"
    ],
    items: [
      {
        type: "part",
        name: "galmidw.u",
        crc32: "745e2d61",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "galmidw.v",
        crc32: "9c999a40",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "galmidw.w",
        crc32: "b5894925",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "galmidw.y",
        crc32: "6b3ca10b",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "7l",
        crc32: "1b933207",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "7l",
        crc32: "1b933207",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "7l",
        crc32: "1b933207",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "7l",
        crc32: "1b933207",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "1h.bin",
        crc32: "39fb43a4",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "1h.bin",
        crc32: "39fb43a4",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "1k.bin",
        crc32: "7e3f56a2",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "1k.bin",
        crc32: "7e3f56a2",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "6l.bpr",
        crc32: "c3ac9467",
        size: 32,
        repeat: 1
      }
    ],
    alternates: [],
    notes: "Part names, sizes and CRC32 only. alternates is empty: no other set has been verified on the board."
  },
  invaders: {
    recipe_version: 1,
    game: "invaders",
    title: "Space Invaders",
    rom_file: "invaders.rom",
    size: 18433,
    mame_zips: [
      "invaders"
    ],
    items: [
      {
        type: "part",
        name: "invaders.h",
        crc32: "734f5ad8",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "invaders.g",
        crc32: "6bfaca4a",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "invaders.f",
        crc32: "0ccead96",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "invaders.e",
        crc32: "14e538b0",
        size: 2048,
        repeat: 1
      },
      {
        type: "fill",
        size: 8192,
        value: 0
      },
      {
        type: "literal",
        hex: "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000070704040404040404070707070707070707070707070707010101010707070707070404040404040407070707070707070707070707070701010101070707070404040404040404040707070707070707070707070707070101010107070707040404040404040404070707070707070707070707070707010101010707070704040404040404040407070707070707070707070707070701010101070707070404040404040404040707070707070707070707070707070101010107070707040404040404040404070707070707070707070707070707010101010707070704040404040404040407070707070707070707070707070701010101070707070404040404040404040707070707070707070707070707070101010107070707040404040404040404070707070707070707070707070707010101010707070704040404040404040407070707070707070707070707070701010101070707070404040404040404040707070707070707070707070707070101010107070707040404040404040404070707070707070707070707070707010101010707070704040404040404040407070707070707070707070707070701010101070707070404040404040404040707070707070707070707070707070101010107070707040404040404040404070707070707070707070707070707010101010707070704040404040404040407070707070707070707070707070701010101070707070707040404040404040707070707070707070707070707070101010107070707070704040404040404070707070707070707070707070707010101010707070707070404040404040407070707070707070707070707070701010101070707070707040404040404040707070707070707070707070707070101010107070707070704040404040404070707070707070707070707070707010101010707070707070404040404040407070707070707070707070707070701010101070707070707040404040404040707070707070707070707070707070101010107070707070704040404040404070707070707070707070707070707010101010707070707070404040404040407070707070707070707070707070701010101070707070707040404040404040707070707070707070707070707070101010107070707070704040404040404070707070707070707070707070707010101010707070700000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000707040404040404040707070707070707070707070707070101010107070707070704040404040404070707070707070707070707070707010101010707070704040404040404040407070707070707070707070707070701010101070707070404040404040404040707070707070707070707070707070101010107070707040404040404040404070707070707070707070707070707010101010707070704040404040404040407070707070707070707070707070701010101070707070404040404040404040707070707070707070707070707070101010107070707040404040404040404070707070707070707070707070707010101010707070704040404040404040407070707070707070707070707070701010101070707070404040404040404040707070707070707070707070707070101010107070707040404040404040404070707070707070707070707070707010101010707070704040404040404040407070707070707070707070707070701010101070707070404040404040404040707070707070707070707070707070101010107070707040404040404040404070707070707070707070707070707010101010707070704040404040404040407070707070707070707070707070701010101070707070404040404040404040707070707070707070707070707070101010107070707040404040404040404070707070707070707070707070707010101010707070707070404040404040407070707070707070707070707070701010101070707070707040404040404040707070707070707070707070707070101010107070707070704040404040404070707070707070707070707070707010101010707070707070404040404040407070707070707070707070707070701010101070707070707040404040404040707070707070707070707070707070101010107070707070704040404040404070707070707070707070707070707010101010707070707070404040404040407070707070707070707070707070701010101070707070707040404040404040707070707070707070707070707070101010107070707070704040404040404070707070707070707070707070707010101010707070707070404040404040407070707070707070707070707070701010101070707070707040404040404040707070707070707070707070707070101010107070707",
        repeat: 1,
        comment: "colour overlay map from the MiSTer MRA (2 KB)"
      },
      {
        type: "fill",
        size: 1,
        value: 0,
        comment: "mod byte 0 = Space Invaders"
      }
    ],
    alternates: [],
    notes: "Part names, sizes and CRC32 only. alternates is empty: no other set has been verified on the board."
  },
  pacman: {
    recipe_version: 1,
    game: "pacman",
    title: "Pac-Man",
    rom_file: "pacman.rom",
    size: 25376,
    mame_zips: [
      "pacman"
    ],
    items: [
      {
        type: "part",
        name: "pacman.6e",
        crc32: "c1e6ab10",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "pacman.6f",
        crc32: "1a6fb2d4",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "pacman.6h",
        crc32: "bcdd1beb",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "pacman.6j",
        crc32: "817d94e3",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "pacman.5e",
        crc32: "0c944964",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "pacman.5f",
        crc32: "958fedf9",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "82s123.7f",
        crc32: "2fc650bd",
        size: 32,
        repeat: 1
      },
      {
        type: "part",
        name: "82s126.4a",
        crc32: "3eb3a8e4",
        size: 256,
        repeat: 1
      },
      {
        type: "part",
        name: "82s126.1m",
        crc32: "a9cc86bf",
        size: 256,
        repeat: 1
      },
      {
        type: "part",
        name: "82s126.3m",
        crc32: "77245b66",
        size: 256,
        repeat: 1
      }
    ],
    alternates: [],
    notes: "Part names, sizes and CRC32 only. alternates is empty: no other set has been verified on the board."
  },
  amidar: {
    recipe_version: 1,
    game: "amidar",
    title: "Amidar",
    rom_file: "amidar.rom",
    size: 65536,
    mame_zips: [
      "amidar",
      "amidars"
    ],
    items: [
      {
        type: "part",
        name: "am2d",
        crc32: "24b79547",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2e",
        crc32: "4c64161e",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2f",
        crc32: "b3987a72",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2h",
        crc32: "29873461",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2j",
        crc32: "0fdd54d8",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2l",
        crc32: "5382f7ed",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2m",
        crc32: "1d7109e9",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2p",
        crc32: "c9163ac6",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2d",
        crc32: "24b79547",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2e",
        crc32: "4c64161e",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2f",
        crc32: "b3987a72",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2h",
        crc32: "29873461",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2j",
        crc32: "0fdd54d8",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2l",
        crc32: "5382f7ed",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2m",
        crc32: "1d7109e9",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "am2p",
        crc32: "c9163ac6",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "amidarus.5c",
        crc32: "8ca7b750",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "amidarus.5d",
        crc32: "9b5bdc0a",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "2716.a5",
        crc32: "3029f94f",
        size: 2048,
        repeat: 4
      },
      {
        type: "part",
        name: "2716.a6",
        crc32: "2082ad0a",
        size: 2048,
        repeat: 4
      },
      {
        type: "part",
        name: "amidar.clr",
        crc32: "f940dcc3",
        size: 32,
        repeat: 1
      }
    ],
    variant_byte: {
      offset: 65535,
      value: 1
    },
    alternates: [],
    notes: 'From MiSTer MRA "Amidar (Scramble).mra". Variant byte at 0xFFFF = core mod (1). Patches applied after the parts. alternates empty: no other set verified on the board.'
  },
  frogger: {
    recipe_version: 1,
    game: "frogger",
    title: "Frogger",
    rom_file: "frogger.rom",
    size: 65536,
    mame_zips: [
      "frogger",
      "froggers2"
    ],
    items: [
      {
        type: "part",
        name: "frogger.26",
        crc32: "597696d6",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "frogger.27",
        crc32: "b6e6fcc3",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "frsm3.7",
        crc32: "aca22ae0",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "epr-1015.ic8",
        crc32: "bf293a02",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "frogger.26",
        crc32: "597696d6",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "frogger.27",
        crc32: "b6e6fcc3",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "frsm3.7",
        crc32: "aca22ae0",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "epr-1015.ic8",
        crc32: "bf293a02",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "epr-608.ic32",
        crc32: "e8ab0256",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "epr-609.ic33",
        crc32: "7380a48f",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "epr-610.ic34",
        crc32: "31d7eb27",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "epr-610.ic34",
        crc32: "31d7eb27",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "epr-606.ic102",
        crc32: "f524ee30",
        size: 2048,
        repeat: 4
      },
      {
        type: "part",
        name: "epr-607.ic101",
        crc32: "05f7d883",
        size: 2048,
        repeat: 4
      },
      {
        type: "part",
        name: "pr-91.6l",
        crc32: "413703bf",
        size: 32,
        repeat: 1
      }
    ],
    patches: [
      {
        offset: 4630,
        hex: "40"
      },
      {
        offset: 4638,
        hex: "23"
      },
      {
        offset: 4646,
        hex: "60"
      },
      {
        offset: 4654,
        hex: "30"
      },
      {
        offset: 4662,
        hex: "33"
      },
      {
        offset: 4765,
        hex: "06"
      },
      {
        offset: 4841,
        hex: "c3"
      },
      {
        offset: 4842,
        hex: "eb"
      },
      {
        offset: 4843,
        hex: "2f"
      },
      {
        offset: 4920,
        hex: "40"
      },
      {
        offset: 4928,
        hex: "23"
      },
      {
        offset: 4936,
        hex: "60"
      },
      {
        offset: 4944,
        hex: "30"
      },
      {
        offset: 4952,
        hex: "33"
      },
      {
        offset: 7140,
        hex: "c3"
      },
      {
        offset: 7141,
        hex: "d8"
      },
      {
        offset: 7142,
        hex: "2f"
      },
      {
        offset: 7243,
        hex: "df"
      },
      {
        offset: 7280,
        hex: "cd"
      },
      {
        offset: 7281,
        hex: "c9"
      },
      {
        offset: 7282,
        hex: "2d"
      },
      {
        offset: 7338,
        hex: "12"
      },
      {
        offset: 7375,
        hex: "cd"
      },
      {
        offset: 7376,
        hex: "df"
      },
      {
        offset: 7377,
        hex: "2d"
      },
      {
        offset: 7549,
        hex: "97"
      },
      {
        offset: 7557,
        hex: "97"
      },
      {
        offset: 7568,
        hex: "cd"
      },
      {
        offset: 7569,
        hex: "d1"
      },
      {
        offset: 7570,
        hex: "2f"
      },
      {
        offset: 7571,
        hex: "00"
      },
      {
        offset: 7572,
        hex: "00"
      },
      {
        offset: 7576,
        hex: "97"
      },
      {
        offset: 7649,
        hex: "cd"
      },
      {
        offset: 7650,
        hex: "d1"
      },
      {
        offset: 7651,
        hex: "2f"
      },
      {
        offset: 7652,
        hex: "00"
      },
      {
        offset: 7653,
        hex: "00"
      },
      {
        offset: 7657,
        hex: "97"
      },
      {
        offset: 7730,
        hex: "cd"
      },
      {
        offset: 7731,
        hex: "d1"
      },
      {
        offset: 7732,
        hex: "2f"
      },
      {
        offset: 7733,
        hex: "00"
      },
      {
        offset: 7734,
        hex: "00"
      },
      {
        offset: 7738,
        hex: "97"
      },
      {
        offset: 7811,
        hex: "cd"
      },
      {
        offset: 7812,
        hex: "d1"
      },
      {
        offset: 7813,
        hex: "2f"
      },
      {
        offset: 7814,
        hex: "00"
      },
      {
        offset: 7815,
        hex: "00"
      },
      {
        offset: 7819,
        hex: "97"
      },
      {
        offset: 7892,
        hex: "cd"
      },
      {
        offset: 7893,
        hex: "d1"
      },
      {
        offset: 7894,
        hex: "2f"
      },
      {
        offset: 7895,
        hex: "00"
      },
      {
        offset: 7896,
        hex: "00"
      },
      {
        offset: 7900,
        hex: "97"
      },
      {
        offset: 11721,
        hex: "c5"
      },
      {
        offset: 11722,
        hex: "3a"
      },
      {
        offset: 11723,
        hex: "58"
      },
      {
        offset: 11724,
        hex: "82"
      },
      {
        offset: 11725,
        hex: "47"
      },
      {
        offset: 11726,
        hex: "3a"
      },
      {
        offset: 11727,
        hex: "44"
      },
      {
        offset: 11728,
        hex: "80"
      },
      {
        offset: 11729,
        hex: "fe"
      },
      {
        offset: 11730,
        hex: "d1"
      },
      {
        offset: 11731,
        hex: "38"
      },
      {
        offset: 11732,
        hex: "07"
      },
      {
        offset: 11733,
        hex: "47"
      },
      {
        offset: 11734,
        hex: "3e"
      },
      {
        offset: 11735,
        hex: "e2"
      },
      {
        offset: 11736,
        hex: "90"
      },
      {
        offset: 11737,
        hex: "cb"
      },
      {
        offset: 11738,
        hex: "1f"
      },
      {
        offset: 11739,
        hex: "47"
      },
      {
        offset: 11740,
        hex: "78"
      },
      {
        offset: 11741,
        hex: "c1"
      },
      {
        offset: 11742,
        hex: "c9"
      },
      {
        offset: 11743,
        hex: "c5"
      },
      {
        offset: 11744,
        hex: "3a"
      },
      {
        offset: 11745,
        hex: "59"
      },
      {
        offset: 11746,
        hex: "82"
      },
      {
        offset: 11747,
        hex: "47"
      },
      {
        offset: 11748,
        hex: "3a"
      },
      {
        offset: 11749,
        hex: "44"
      },
      {
        offset: 11750,
        hex: "80"
      },
      {
        offset: 11751,
        hex: "fe"
      },
      {
        offset: 11752,
        hex: "20"
      },
      {
        offset: 11753,
        hex: "30"
      },
      {
        offset: 11754,
        hex: "05"
      },
      {
        offset: 11755,
        hex: "d6"
      },
      {
        offset: 11756,
        hex: "0e"
      },
      {
        offset: 11757,
        hex: "cb"
      },
      {
        offset: 11758,
        hex: "1f"
      },
      {
        offset: 11759,
        hex: "47"
      },
      {
        offset: 11760,
        hex: "78"
      },
      {
        offset: 11761,
        hex: "c1"
      },
      {
        offset: 11762,
        hex: "c9"
      },
      {
        offset: 12241,
        hex: "32"
      },
      {
        offset: 12242,
        hex: "3e"
      },
      {
        offset: 12243,
        hex: "81"
      },
      {
        offset: 12244,
        hex: "3a"
      },
      {
        offset: 12245,
        hex: "47"
      },
      {
        offset: 12246,
        hex: "80"
      },
      {
        offset: 12247,
        hex: "c9"
      },
      {
        offset: 12248,
        hex: "3a"
      },
      {
        offset: 12249,
        hex: "51"
      },
      {
        offset: 12250,
        hex: "82"
      },
      {
        offset: 12251,
        hex: "a7"
      },
      {
        offset: 12252,
        hex: "c2"
      },
      {
        offset: 12253,
        hex: "fa"
      },
      {
        offset: 12254,
        hex: "1b"
      },
      {
        offset: 12255,
        hex: "3a"
      },
      {
        offset: 12256,
        hex: "3e"
      },
      {
        offset: 12257,
        hex: "81"
      },
      {
        offset: 12258,
        hex: "b7"
      },
      {
        offset: 12259,
        hex: "ca"
      },
      {
        offset: 12260,
        hex: "ea"
      },
      {
        offset: 12261,
        hex: "1b"
      },
      {
        offset: 12262,
        hex: "af"
      },
      {
        offset: 12263,
        hex: "32"
      },
      {
        offset: 12264,
        hex: "3e"
      },
      {
        offset: 12265,
        hex: "81"
      },
      {
        offset: 12266,
        hex: "c9"
      },
      {
        offset: 12267,
        hex: "21"
      },
      {
        offset: 12268,
        hex: "47"
      },
      {
        offset: 12269,
        hex: "80"
      },
      {
        offset: 12270,
        hex: "7e"
      },
      {
        offset: 12271,
        hex: "fe"
      },
      {
        offset: 12272,
        hex: "80"
      },
      {
        offset: 12273,
        hex: "d8"
      },
      {
        offset: 12274,
        hex: "c3"
      },
      {
        offset: 12275,
        hex: "ec"
      },
      {
        offset: 12276,
        hex: "12"
      },
      {
        offset: 12277,
        hex: "70"
      },
      {
        offset: 12278,
        hex: "68"
      },
      {
        offset: 12279,
        hex: "69"
      },
      {
        offset: 12280,
        hex: "6c"
      },
      {
        offset: 12281,
        hex: "6d"
      },
      {
        offset: 12282,
        hex: "75"
      },
      {
        offset: 12283,
        hex: "72"
      },
      {
        offset: 12284,
        hex: "72"
      },
      {
        offset: 12285,
        hex: "2d"
      },
      {
        offset: 12286,
        hex: "32"
      },
      {
        offset: 12287,
        hex: "30"
      }
    ],
    variant_byte: {
      offset: 65535,
      value: 2
    },
    alternates: [],
    notes: 'From MiSTer MRA "Frogger (Konami Bugfixed).mra". Variant byte at 0xFFFF = core mod (2). Patches applied after the parts. alternates empty: no other set verified on the board.'
  },
  scobra: {
    recipe_version: 1,
    game: "scobra",
    title: "Super Cobra",
    rom_file: "scobra.rom",
    size: 65536,
    mame_zips: [
      "scobra"
    ],
    items: [
      {
        type: "part",
        name: "epr1265.2c",
        crc32: "a0744b3f",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "2e",
        crc32: "8e7245cd",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "epr1267.2f",
        crc32: "47a4e6fb",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "2h",
        crc32: "7244f21c",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "epr1269.2j",
        crc32: "e1f8a801",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "2l",
        crc32: "d52affde",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "epr1265.2c",
        crc32: "a0744b3f",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "2e",
        crc32: "8e7245cd",
        size: 4096,
        repeat: 1
      },
      {
        type: "part",
        name: "5c",
        crc32: "d4346959",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "5d",
        crc32: "cc025d95",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "5e",
        crc32: "1628c53f",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "5e",
        crc32: "1628c53f",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "epr1273.5f",
        crc32: "a96316d3",
        size: 2048,
        repeat: 4
      },
      {
        type: "part",
        name: "epr1274.5h",
        crc32: "64d113b4",
        size: 2048,
        repeat: 4
      },
      {
        type: "part",
        name: "82s123.6e",
        crc32: "9b87f90d",
        size: 32,
        repeat: 1
      }
    ],
    variant_byte: {
      offset: 65535,
      value: 3
    },
    alternates: [],
    notes: 'From MiSTer MRA "Super Cobra.mra". Variant byte at 0xFFFF = core mod (3). Patches applied after the parts. alternates empty: no other set verified on the board.'
  },
  scramble: {
    recipe_version: 1,
    game: "scramble",
    title: "Scramble",
    rom_file: "scramble.rom",
    size: 65536,
    mame_zips: [
      "scramble",
      "scrambles"
    ],
    items: [
      {
        type: "part",
        name: "2d",
        crc32: "b89207a1",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2e",
        crc32: "e9b4b9eb",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2f",
        crc32: "a1f14f4c",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2h",
        crc32: "591bc0d9",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2j",
        crc32: "22f11b6b",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2l",
        crc32: "705ffe49",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2m",
        crc32: "ea26c35c",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2p",
        crc32: "94d8f5e3",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2d",
        crc32: "b89207a1",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2e",
        crc32: "e9b4b9eb",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2f",
        crc32: "a1f14f4c",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2h",
        crc32: "591bc0d9",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2j",
        crc32: "22f11b6b",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2l",
        crc32: "705ffe49",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2m",
        crc32: "ea26c35c",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "2p",
        crc32: "94d8f5e3",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "ot1.5c",
        crc32: "bcd297f0",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "ot2.5d",
        crc32: "de7912da",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "ot3.5e",
        crc32: "ba2fa933",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "ot3.5e",
        crc32: "ba2fa933",
        size: 2048,
        repeat: 1
      },
      {
        type: "part",
        name: "5h",
        crc32: "516e029e",
        size: 2048,
        repeat: 4
      },
      {
        type: "part",
        name: "5f",
        crc32: "5f30311a",
        size: 2048,
        repeat: 4
      },
      {
        type: "part",
        name: "c01s.6e",
        crc32: "4e3caeab",
        size: 32,
        repeat: 1
      }
    ],
    variant_byte: {
      offset: 65535,
      value: 0
    },
    alternates: [],
    notes: 'From MiSTer MRA "Scramble (Stern, Set 1).mra". Variant byte at 0xFFFF = core mod (0). Patches applied after the parts. alternates empty: no other set verified on the board.'
  }
};

// ../../packages/flasher-core/dist/core-catalog.js
var CORE_CATALOG = cores_default;
function findCore(id, catalog = CORE_CATALOG) {
  return allCoreVersions(catalog).find((c) => c.id === id);
}
function coreVersions(core) {
  return [core, ...(core.variants ?? []).map((v) => ({
    ...core,
    id: v.id,
    name: `${core.name}, ${v.label}`,
    tagPattern: v.tagPattern,
    assetPattern: v.assetPattern,
    companion: { coreId: v.coreId ?? core.companion.coreId, xmlName: v.xmlName },
    preinstall: false,
    variantLabel: v.label,
    variantOf: core.id,
    variantNote: v.note,
    variants: void 0
  }))];
}
function allCoreVersions(catalog = CORE_CATALOG) {
  return catalog.cores.flatMap(coreVersions);
}
function gameExtensions(core) {
  return [...new Set(core.games.flatMap((g) => g.ext.map((e) => e.toLowerCase())))];
}
var ARCADE_RECIPES = arcade_recipes_default;
function arcadeGames(core) {
  return core.arcade?.games ?? [];
}
function arcadeRecipe(game) {
  const r = ARCADE_RECIPES[game.id];
  if (!r)
    throw new Error(`No ROM recipe for ${game.name}.`);
  return r;
}
function arcadeReleaseId(game) {
  return `arcade:${game.id}`;
}
function arcadeGameCore(core, game) {
  return { ...core, id: arcadeReleaseId(game), name: game.name, assetPattern: game.assetPattern, companion: { coreId: 0, xmlName: game.xmlName }, arcade: void 0 };
}
function matchRunningArcadeGame(running, catalog = CORE_CATALOG) {
  if (!running.name)
    return void 0;
  for (const core of catalog.cores) {
    const game = arcadeGames(core).find((g) => g.xmlName.toLowerCase() === running.name.toLowerCase());
    if (game)
      return { core, game };
  }
  return void 0;
}
function checkRunningArcadeGame(statusText, game) {
  const running = parseRunningCore(statusText);
  if (!running)
    return "unknown";
  return running.name?.toLowerCase() === game.xmlName.toLowerCase() ? "running" : "other";
}
function parseRunningCore(statusText) {
  const line = statusText.split(/\r?\n/).find((l) => /^\s*PAPILIO_CORE\s/.test(l));
  if (!line)
    return null;
  const fields = /* @__PURE__ */ new Map();
  for (const m of line.matchAll(/(\w+)=("[^"]*"|\S+)/g))
    fields.set(m[1].toLowerCase(), m[2].replace(/^"|"$/g, ""));
  const idText = fields.get("id");
  if (idText === void 0)
    return null;
  const coreId = Number(idText);
  if (!Number.isInteger(coreId) || coreId < 0 || coreId > 255)
    return null;
  const name = fields.get("name");
  const version = fields.get("version");
  return {
    coreId,
    name: name && name !== "unknown" ? name : void 0,
    version: version && version !== "unknown" && version !== "unset" && version !== "0" ? version : void 0
  };
}
function parseCompanionFeatures(statusText) {
  const line = statusText.split(/\r?\n/).find((l) => /^\s*PAPILIO_FEATURES\b/.test(l));
  return line ? line.trim().split(/\s+/).slice(1) : [];
}
function matchRunningCore(running, catalog = CORE_CATALOG) {
  if (running.name) {
    const arcade = matchRunningArcadeGame(running, catalog);
    if (arcade)
      return arcade.core;
    const byName = allCoreVersions(catalog).find((c) => c.companion.xmlName?.toLowerCase() === running.name.toLowerCase());
    if (byName)
      return byName;
  }
  if (running.coreId === 0)
    return void 0;
  return catalog.cores.find((c) => c.companion.coreId === running.coreId && !c.companion.xmlName) ?? catalog.cores.find((c) => c.companion.coreId === running.coreId);
}
function checkRunningCore(statusText, wanted, lastWrittenId, catalog = CORE_CATALOG) {
  const running = parseRunningCore(statusText);
  if (running) {
    const core = matchRunningCore(running, catalog);
    if (core?.id === wanted.id)
      return { state: "running", core, version: running.version };
    return { state: "other", core, running };
  }
  if (lastWrittenId) {
    const core = findCore(lastWrittenId, catalog);
    if (core?.id === wanted.id)
      return { state: "running", core };
    if (core)
      return { state: "other", core, running: { coreId: core.companion.coreId, name: core.companion.xmlName ?? void 0 } };
  }
  return { state: "unknown", reason: "This board's FPGA-Companion doesn't report which core is running, and this Loader hasn't written one to it." };
}

// ../../packages/flasher-core/dist/game-detect.js
var KB3 = 1024;
var RANK = { certain: 3, likely: 2, guess: 1 };
function ascii2(d, start, len) {
  let s = "";
  for (let i = start; i < Math.min(start + len, d.length); i++)
    s += String.fromCharCode(d[i]);
  return s;
}
function extOf(fileName) {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}
function snesHeaderOk(data) {
  const body = data.length % (32 * KB3) === 512 ? data.subarray(512) : data;
  for (const base of [32704, 65472]) {
    if (body.length < base + 32)
      continue;
    const complement = body[base + 28] | body[base + 29] << 8;
    const checksum2 = body[base + 30] | body[base + 31] << 8;
    if ((complement + checksum2 & 65535) === 65535 && checksum2 !== 0 && complement !== 0)
      return true;
  }
  return false;
}
var D64_SIZES = /* @__PURE__ */ new Set([174848, 175531, 196608, 197376]);
var ADF_SIZE = 901120;
var NIB_SIZE = 232960;
var MAC_FLOPPY_SIZES = /* @__PURE__ */ new Set([400 * KB3, 800 * KB3]);
function contentRules(ext, data) {
  const hits = [];
  const size = data.length;
  if (ascii2(data, 0, 4) === "NES")
    hits.push({ coreId: "nes", confidence: "certain", reason: "iNES header" });
  if (ascii2(data, 0, 16) === "C64 CARTRIDGE   ")
    hits.push({ coreId: "c64", confidence: "certain", reason: "C64 cartridge header" });
  if (ascii2(data, 0, 8) === "GCR-1541")
    hits.push({ coreId: "c64", confidence: "certain", reason: "G64 disk header" });
  if (ext === "d64" && D64_SIZES.has(size))
    hits.push({ coreId: "c64", confidence: "certain", reason: "1541 disk image size" });
  if ((ext === "sfc" || ext === "smc") && snesHeaderOk(data))
    hits.push({ coreId: "snes", confidence: "certain", reason: "SNES cartridge header" });
  if (ext === "adf" && size === ADF_SIZE)
    hits.push({ coreId: "amiga", confidence: "certain", reason: "Amiga floppy size" });
  if (ext === "nib" && size === NIB_SIZE)
    hits.push({ coreId: "apple2", confidence: "certain", reason: "Apple II nibble disk size" });
  if (ext === "dsk" && MAC_FLOPPY_SIZES.has(size))
    hits.push({ coreId: "macplus", confidence: "certain", reason: "Mac 400/800 KB floppy size" });
  return hits;
}
var APPLE_SECTOR_DISK = 143360;
function looksLikeJv1(size) {
  return size > 0 && size % 2560 === 0 && size / 2560 <= 80;
}
function identifyGame(fileName, data, catalog = CORE_CATALOG) {
  const ext = extOf(fileName);
  const rom = identifyRom(fileName, data);
  if (rom && (rom.confidence !== "guess" || ext === "rom" || ext === "bin"))
    return { kind: "bios", rom };
  if ((ext === "dsk" || ext === "do" || ext === "po") && data.length === APPLE_SECTOR_DISK) {
    return { kind: "unknown", reason: "This looks like an Apple II disk in .dsk/.po order. The Apple IIe core only takes .nib disks, so convert it to .nib first." };
  }
  if (ext === "zip") {
    let zip;
    try {
      zip = readZip(data);
    } catch (err2) {
      return { kind: "unknown", reason: `${fileName}: ${err2 instanceof Error ? err2.message : err2}` };
    }
    return identifyArcadeZips([zip], catalog);
  }
  const found = /* @__PURE__ */ new Map();
  const add = (coreId, confidence, reason) => {
    const core = catalog.cores.find((c) => c.id === coreId);
    if (!core)
      return;
    const type = core.games.find((g) => g.ext.includes(ext)) ?? core.games[0];
    const cur = found.get(coreId);
    if (!cur || RANK[confidence] > RANK[cur.confidence])
      found.set(coreId, { core, type, confidence, reason });
  };
  for (const hit of contentRules(ext, data))
    add(hit.coreId, hit.confidence, hit.reason);
  for (const core of catalog.cores) {
    for (const type of core.games) {
      if (!type.ext.includes(ext))
        continue;
      if (type.sizes && !type.sizes.includes(data.length))
        continue;
      if (type.maxSize && data.length > type.maxSize)
        continue;
      if (ext === "dsk" && core.id === "trs80") {
        if (looksLikeJv1(data.length))
          add(core.id, "guess", "TRS-80 disk size (.dsk is shared with other machines)");
        continue;
      }
      add(core.id, "likely", `.${ext} file`);
    }
  }
  const candidates = [...found.values()].sort((a, b) => RANK[b.confidence] - RANK[a.confidence]);
  if (!candidates.length) {
    return { kind: "unknown", reason: ext ? `No Retrocade core takes .${ext} files.` : "The file has no extension, so its system can't be told." };
  }
  if (candidates[0].confidence === "certain") {
    return { kind: "game", candidates: candidates.filter((c) => c.confidence === "certain") };
  }
  return { kind: "game", candidates };
}
function needsSystemChoice(id) {
  if (id.kind !== "game")
    return false;
  if (id.candidates[0].confidence === "guess")
    return true;
  return id.candidates.length > 1 && id.candidates[0].confidence === id.candidates[1].confidence;
}
function identifyArcadeZips(zips, catalog = CORE_CATALOG) {
  const core = catalog.cores.find((c) => c.arcade);
  if (!core)
    return { kind: "unknown", reason: "This Loader has no arcade cores." };
  const games = arcadeGames(core);
  const byId = new Map(games.map((g) => [g.id, g]));
  const matches = matchRecipes(games.map((g) => ARCADE_RECIPES[g.id]).filter(Boolean), zips);
  if (!matches.length) {
    return { kind: "unknown", reason: "None of the files in this zip belong to an arcade game the Retrocade cores can run (checked by CRC32, so zip and file names don't matter). A different MAME version of the set may have other files." };
  }
  const type = core.games[0];
  const candidates = matches.map((m) => {
    const game = byId.get(m.recipe.rom_file.replace(/\.rom$/, ""));
    const confidence = m.missing.length === 0 ? "certain" : m.found * 2 >= m.needed ? "likely" : "guess";
    const reason = m.missing.length === 0 ? `${game.name}: all ${m.needed} ROM files found` : `${game.name}: ${m.found} of ${m.needed} ROM files found (missing ${m.missing.join(", ")})`;
    return { core, type, confidence, reason, arcade: { game, match: m } };
  });
  const complete = candidates.filter((c) => c.confidence === "certain");
  return { kind: "game", candidates: complete.length ? complete : candidates };
}

// ../../packages/flasher-core/dist/zip-game.js
var MB = 1024 * 1024;
var MAX_ZIP_FILE_BYTES = 64 * MB;
var MAX_ZIP_TOTAL_BYTES = 256 * MB;
var UNZIP_FIRST = "Unzip this one first and drop the image itself.";
var DISK_EXTS = /* @__PURE__ */ new Set(["d64", "g64", "adf", "st", "dsk", "nib", "jv1", "do", "po", "atr", "xfd"]);
var baseName = (path) => path.split(/[\\/]/).pop() ?? path;
var extOf2 = (path) => {
  const b = baseName(path);
  const dot = b.lastIndexOf(".");
  return dot > 0 ? b.slice(dot + 1).toLowerCase() : "";
};
var ART_OR_DOC = /* @__PURE__ */ new Set(["txt", "nfo", "diz", "png", "jpg", "jpeg", "gif", "bmp", "pdf", "htm", "html", "url", "xml", "json", "sfv", "md5", "ini", "cfg", "log", "doc", "rtf", "webp", "ico", "db"]);
var README_NAME = /^(read[ _-]?me|file_id|licen[cs]e|changelog|changes|about|info|instructions?|manual|cover|box|screenshot|screen)\b/i;
function isIgnoredZipFile(path) {
  if (/(^|\/)__MACOSX\//.test(path))
    return true;
  const base = baseName(path);
  if (base.startsWith("."))
    return true;
  if (ART_OR_DOC.has(extOf2(base)))
    return true;
  const stem = base.replace(/\.[^.]*$/, "");
  return (!extOf2(base) || extOf2(base) === "md") && README_NAME.test(stem);
}
var collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
var naturalCompare = (a, b) => collator.compare(baseName(a), baseName(b)) || collator.compare(a, b);
function coresFor(ext, size, catalog) {
  const out = [];
  for (const core of catalog.cores) {
    if (core.arcade)
      continue;
    for (const type of core.games) {
      if (!type.ext.includes(ext))
        continue;
      if (type.sizes && !type.sizes.includes(size))
        continue;
      if (type.maxSize && size > type.maxSize)
        continue;
      out.push({ core, type });
      break;
    }
  }
  return out;
}
var unknown = (reason) => ({ kind: "unknown", reason });
function describeEntries(entries) {
  const names = entries.map((e) => baseName(e.name));
  if (!names.length)
    return "nothing";
  return names.slice(0, 8).join(", ") + (names.length > 8 ? ` and ${names.length - 8} more` : "");
}
async function unpack(zip, entry) {
  const data = await zipEntryData(zip, entry);
  return { innerName: entry.name, storedName: sdSafeFileName(baseName(entry.name)), data };
}
function verdict(file, catalog) {
  const id = identifyGame(baseName(file.innerName), file.data, catalog);
  if (id.kind === "bios")
    return { stop: { kind: "bios", rom: id.rom, innerName: file.innerName, storedName: file.storedName } };
  if (id.kind === "unknown")
    return { stop: unknown(`${baseName(file.innerName)}: ${id.reason}`) };
  return { identity: id };
}
async function identifyZip(fileName, zips, opts = {}) {
  const catalog = opts.catalog ?? CORE_CATALOG;
  try {
    if (!opts.innerFile) {
      const arcade = identifyArcadeZips(zips, catalog);
      if (arcade.kind === "game")
        return { kind: "arcade", identity: arcade };
    }
    if (zips.length !== 1)
      return unknown("Drop one zip at a time. Several zips only work together for an arcade game's MAME set, and these don't match one.");
    return await identifyConsoleZip(fileName, zips[0], opts.innerFile, catalog, opts.forCore);
  } catch (err2) {
    return unknown(`${fileName}: ${err2 instanceof Error ? err2.message : err2}`);
  }
}
async function identifyConsoleZip(fileName, zip, innerFile, catalog, forCore) {
  const total = zip.entries.reduce((n, e) => n + e.size, 0);
  if (total > MAX_ZIP_TOTAL_BYTES) {
    return unknown(`${fileName} unpacks to ${Math.round(total / MB)} MB, more than the ${MAX_ZIP_TOTAL_BYTES / MB} MB this page opens from one zip. ${UNZIP_FIRST}`);
  }
  if (!zip.entries.length)
    return unknown(`${fileName} is empty.`);
  const usable = zip.entries.filter((e) => !isIgnoredZipFile(e.name));
  let wanted = usable;
  if (innerFile) {
    wanted = zip.entries.filter((e) => e.name === innerFile);
    if (!wanted.length) {
      const byBase = zip.entries.filter((e) => baseName(e.name) === innerFile);
      if (byBase.length === 1)
        wanted = byBase;
    }
    if (!wanted.length)
      return unknown(`${fileName} has no file called ${innerFile}. It holds: ${describeEntries(usable)}.`);
  }
  const cands = [];
  let tooBig;
  let tooBigForCore;
  for (const entry of wanted) {
    const ext = extOf2(entry.name);
    if (!ext || ext === "zip")
      continue;
    const cores = coresFor(ext, entry.size, catalog);
    if (!cores.length) {
      if (catalog.cores.some((c) => !c.arcade && c.games.some((g) => g.ext.includes(ext))))
        tooBigForCore ??= entry;
      continue;
    }
    if (entry.size > MAX_ZIP_FILE_BYTES) {
      tooBig ??= entry;
      continue;
    }
    cands.push({ entry, ext, cores });
  }
  if (forCore && !innerFile) {
    const mine = cands.filter((c) => c.cores.some((x) => x.core.id === (forCore.variantOf ?? forCore.id)));
    if (mine.length)
      cands.splice(0, cands.length, ...mine);
  }
  if (!cands.length) {
    if (tooBig)
      return unknown(`${baseName(tooBig.name)} unpacks to ${Math.round(tooBig.size / MB)} MB, more than the ${MAX_ZIP_FILE_BYTES / MB} MB this page opens from a zip. ${UNZIP_FIRST}`);
    const probes = wanted.filter((e) => /^(rom|bin|img|)$/.test(extOf2(e.name)) && CANDIDATE_SIZES.has(e.size) && !zipEntryProblem(e)).slice(0, 4);
    for (const entry of probes) {
      const file = await unpack(zip, entry);
      const rom = identifyRom(baseName(entry.name), file.data);
      if (rom && rom.confidence !== "guess")
        return { kind: "bios", rom, innerName: file.innerName, storedName: file.storedName };
    }
    const nested = zip.entries.find((e) => /\.(zip|7z|rar|gz|tar|lzh|lha)$/i.test(e.name));
    if (nested)
      return unknown(`${fileName} holds another archive (${baseName(nested.name)}). Unzip it first and drop what's inside.`);
    if (tooBigForCore)
      return unknown(`${baseName(tooBigForCore.name)} is the wrong size for the core that takes .${extOf2(tooBigForCore.name)} files.`);
    return unknown(`${fileName} holds ${describeEntries(usable.length ? usable : zip.entries)}, and no Retrocade core takes ${usable.length === 1 ? "that" : "those"}. Cores take: ${[...new Set(catalog.cores.filter((c) => !c.arcade).flatMap(gameExtensions))].map((e) => "." + e).join(" ")}.`);
  }
  if (!innerFile && cands.every((c) => c.ext === "bin") && usable.length > cands.length) {
    return unknown(`${fileName} looks like a MAME arcade set (${describeEntries(usable)}), but its files match no game the Retrocade arcade cores run (checked by CRC32). It was not loaded as an Atari 2600 cartridge.`);
  }
  if (cands.length === 1)
    return singleFile(zip, cands[0].entry, catalog);
  const options = () => cands.map((c) => ({ entry: c.entry.name, size: c.entry.size, coreIds: c.cores.map((x) => x.core.id) }));
  const names = describeEntries(cands.map((c) => c.entry));
  if (cands.every((c) => DISK_EXTS.has(c.ext))) {
    const sorted = [...cands].sort((a, b) => naturalCompare(a.entry.name, b.entry.name));
    const disks = [];
    const cores = /* @__PURE__ */ new Set();
    let first;
    for (const c of sorted) {
      const file = await unpack(zip, c.entry);
      const v = verdict(file, catalog);
      if ("stop" in v)
        return v.stop;
      if (needsSystemChoice(v.identity))
        cores.add("?");
      else
        cores.add(v.identity.candidates[0].core.id);
      first ??= v.identity;
      disks.push(file);
    }
    if (cores.size === 1 && !cores.has("?")) {
      const core = first.candidates[0].core;
      const type = core.games.find((g) => g.ext.includes(extOf2(disks[0].innerName))) ?? core.games[0];
      return { kind: "disks", core, type, disks, identity: first };
    }
  }
  return { kind: "choose", options: options(), reason: `${fileName} holds more than one game file (${names}). Pick the one to load.` };
}
async function singleFile(zip, entry, catalog) {
  const file = await unpack(zip, entry);
  const v = verdict(file, catalog);
  if ("stop" in v)
    return v.stop;
  return { kind: "game", ...file, identity: v.identity };
}
function archiveKind(fileName) {
  const ext = extOf2(fileName);
  return ext === "zip" ? "zip" : ext === "gz" || ext === "adz" ? "gzip" : null;
}
function gunzippedName(fileName) {
  const base = baseName(fileName);
  if (/\.adz$/i.test(base))
    return base.replace(/\.adz$/i, ".adf");
  return base.replace(/\.gz$/i, "");
}
async function identifyGzip(fileName, data, catalog = CORE_CATALOG) {
  try {
    if (!isGzip(data))
      return unknown(`${fileName} isn't a gzip file.`);
    const innerName = gunzippedName(fileName);
    if (!extOf2(innerName))
      return unknown(`${fileName} unpacks to a file with no extension, so its system can't be told.`);
    const out = await gunzipData(data, fileName, MAX_ZIP_FILE_BYTES);
    const file = { innerName, storedName: sdSafeFileName(innerName), data: out };
    const v = verdict(file, catalog);
    if ("stop" in v)
      return v.stop;
    return { kind: "game", ...file, identity: v.identity };
  } catch (err2) {
    return unknown(`${fileName}: ${err2 instanceof Error ? err2.message : err2}`);
  }
}

// ../../packages/flasher-core/dist/game-load.js
async function sha256Hex(data) {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function prepareCoreBitstream(release, file) {
  if (release.size !== void 0 && file.length !== release.size) {
    throw new Error(`The ${release.id} core download is ${file.length} bytes, but the release says ${release.size}. Try again.`);
  }
  if (release.sha256) {
    const got = await sha256Hex(file);
    if (got !== release.sha256)
      throw new Error(`The ${release.id} core download doesn't match its checksum. Try again.`);
  }
  const bin = normalizeFpgaImage(file);
  if (detectBinaryImageType(bin) !== "fpga")
    throw new Error(`The ${release.id} core file is not a Gowin FPGA bitstream.`);
  return bin;
}
async function installCoreOverWifi(opts) {
  const port = opts.port ?? OTA_PORT;
  const say = opts.onStatus ?? (() => {
  });
  say("Switching the board to the bootloader\u2026");
  await ensureHttpLoader(opts.ip, port);
  say("Writing the core\u2026");
  await flashFpgaOta(opts.poster, opts.ip, "/fpga-update", opts.bitstream, opts.onProgress ?? (() => {
  }), port);
  say("Starting FPGA-Companion again\u2026");
  try {
    await resumeEsp32Ota(opts.ip, port);
  } catch {
  }
  await waitForCompanion(opts.ip, port, opts.returnTimeoutMs ?? 3e4);
}
async function waitForCompanion(ip, port = OTA_PORT, timeoutMs = 3e4, pollMs = 750) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const text = await fetchDeviceStatusText(ip, port);
      if (classifyStatusResponseText(text) === "app")
        return text;
      last = "the board is still in the bootloader";
    } catch (err2) {
      last = err2 instanceof Error ? err2.message : String(err2);
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error(`FPGA-Companion didn't come back at ${ip} (${last}).`);
}
var LoadGameStopped = class extends Error {
  reason;
  constructor(message, reason) {
    super(message);
    this.reason = reason;
  }
};
async function loadGame(opts) {
  const { core, board } = opts;
  const say = opts.onStatus ?? (() => {
  });
  const notes = [];
  for (const bios of core.bios.filter((b) => b.required && b.store !== "flash")) {
    const exists = await board.romExists(core.romDir, bios.sdFile);
    if (exists === false && bios.store === "sd") {
      throw new LoadGameStopped(`${core.name} needs ${bios.sdFile} in /roms/${core.romDir}/ on the SD card first. ${bios.note ?? ""}`.trim(), "bios-missing");
    }
    if (exists === false)
      notes.push(`/roms/${core.romDir}/${bios.sdFile} isn't on the SD card, so ${core.name} will use the copy in flash if there is one.`);
    if (exists === null)
      notes.push(`This FPGA-Companion can't check the SD card for ${bios.sdFile}; update it to get that check.`);
  }
  for (const bios of core.bios.filter((b) => b.required && b.store === "flash")) {
    notes.push(`${core.name} needs its BIOS in flash (${bios.note ?? bios.slot}). If the game doesn't start, install it from BIOS / System ROMs.`);
  }
  say("Checking which core is on the board\u2026");
  const statusText = await board.status();
  const check = checkRunningCore(statusText, core, opts.lastWrittenId);
  let coreInstalled = false;
  if (check.state !== "running") {
    if (!await opts.confirmCoreSwitch(check, core))
      throw new LoadGameStopped("Nothing was changed.", "cancelled");
    say(`Putting the ${core.name} core on the board\u2026`);
    await board.installCore(core);
    coreInstalled = true;
  }
  if (board.hideOsd)
    await board.hideOsd().catch(() => {
    });
  const storedName = sdSafeFileName(opts.fileName);
  let extras = opts.extraDisks ?? [];
  if (extras.length && !parseCompanionFeatures(statusText).includes("rom-dir")) {
    notes.push(`This FPGA-Companion can't save more than one disk in the ${core.name} folder, so only Disk 1 (${opts.fileName}) was loaded. Update FPGA-Companion to load all ${extras.length + 1} disks.`);
    extras = [];
  }
  let first = true;
  const put = (name, data, insert) => insert ? board.upload(core.romDir, name, data) : board.upload(core.romDir, name, data, { insert: false });
  const send = async (label, name, data, insert) => {
    say(`Uploading ${label}\u2026`);
    try {
      return await put(name, data, insert);
    } catch (err2) {
      if (!coreInstalled || !first)
        throw err2;
      say("The board was still starting the new core, so I'm sending the game again\u2026");
      await new Promise((r) => setTimeout(r, opts.retryDelayMs ?? 5e3));
      if (board.hideOsd)
        await board.hideOsd().catch(() => {
        });
      return await put(name, data, insert);
    } finally {
      first = false;
    }
  };
  const extraStored = [];
  for (let i = 0; i < extras.length; i++) {
    const name = sdSafeFileName(extras[i].fileName);
    await send(`${extras[i].fileName} (disk ${i + 2} of ${extras.length + 1})`, name, extras[i].data, false);
    extraStored.push(name);
  }
  const reply = await send(extras.length ? `${opts.fileName} (disk 1 of ${extras.length + 1})` : opts.fileName, storedName, opts.data, true);
  if (extraStored.length)
    notes.push(`Disks 2 to ${extraStored.length + 1} are in /roms/${core.romDir}/ on the SD card; swap with the OSD file browser.`);
  if (!coreInstalled && core.swapNote)
    notes.unshift(core.swapNote);
  return { coreInstalled, notes, reply, storedName, ...extraStored.length ? { extraStored } : {} };
}
async function loadArcadeGame(opts) {
  const { core, game, board } = opts;
  const say = opts.onStatus ?? (() => {
  });
  const recipe = arcadeRecipe(game);
  const storedName = recipe.rom_file;
  say(`Building ${storedName} from your zip\u2026`);
  const rom = await buildArcadeRom(recipe, opts.zips);
  const target = arcadeGameCore(core, game);
  say("Checking which core is on the board\u2026");
  const statusText = await board.status();
  let coreInstalled = false;
  if (checkRunningArcadeGame(statusText, game) !== "running") {
    const from = checkRunningCore(statusText, target, opts.lastWrittenId);
    if (!await opts.confirmCoreSwitch(from, target))
      throw new LoadGameStopped("Nothing was changed.", "cancelled");
    say(`Putting the ${game.name} core on the board\u2026`);
    await board.installCore(target);
    coreInstalled = true;
  }
  const notes = [];
  const exists = await board.romExists(core.romDir, storedName);
  if (exists === true && !opts.replaceExisting) {
    notes.push(`/roms/${core.romDir}/${storedName} is already on the SD card, so it was not sent again${coreInstalled ? "; the core starts it by itself" : ""}. Send it again with the replace option if the ROM changed.`);
    return { coreInstalled, notes, reply: "", storedName, uploaded: false };
  }
  if (exists === null)
    notes.push("This FPGA-Companion can't say whether the .rom is already on the card, so it was sent again.");
  if (board.hideOsd)
    await board.hideOsd().catch(() => {
    });
  say(`Uploading ${storedName} (${rom.length} bytes)\u2026`);
  let reply;
  try {
    reply = await board.upload(core.romDir, storedName, rom);
  } catch (err2) {
    if (!coreInstalled)
      throw err2;
    say("The board was still starting the new core, so I'm sending the game again\u2026");
    await new Promise((r) => setTimeout(r, opts.retryDelayMs ?? 5e3));
    if (board.hideOsd)
      await board.hideOsd().catch(() => {
      });
    reply = await board.upload(core.romDir, storedName, rom);
  }
  return { coreInstalled, notes, reply, storedName, uploaded: true };
}

// ../../packages/loader-ui/src/dom.js
function setStatus(el, message, kind) {
  el.textContent = message;
  el.classList.remove("is-error", "is-ok");
  if (kind) el.classList.add(kind === "error" ? "is-error" : "is-ok");
}

// ../../packages/loader-ui/src/find-ip.js
var BOARD_IP_KEY = "papilio.cores.ip";
function canFindIpOverUsb(serial = globalThis.navigator?.serial) {
  return Boolean(serial?.requestPort);
}
async function findBoardIpOverUsb({
  serial = globalThis.navigator?.serial,
  log = () => {
  },
  onListening = () => {
  },
  timeoutMs = 9e4,
  Reader = SerialLineReader
} = {}) {
  if (!canFindIpOverUsb(serial)) throw new Error("This browser can't open USB ports. Use Chrome or Edge on a computer.");
  const firstPort = await serial.requestPort();
  let port = null;
  let reader = null;
  let finished = false;
  let awaitingReconnect = false;
  let resolveIp;
  let rejectIp;
  const result = new Promise((resolve, reject) => {
    resolveIp = resolve;
    rejectIp = reject;
  });
  async function closePort() {
    const r = reader;
    const p = port;
    reader = null;
    if (r?.isRunning) await r.stop().catch(() => {
    });
    if (p?.close && (p.readable || p.writable)) await p.close().catch(() => {
    });
  }
  function finish(err2, ip) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    serial.removeEventListener?.("connect", onConnect);
    closePort().finally(() => err2 ? rejectIp(err2) : resolveIp(ip));
  }
  async function listen(p) {
    port = p;
    reader = new Reader(p);
    reader.onLine((line) => {
      log(line);
      watchProvisioningLine(line, { onIp: (ip) => finish(null, ip) });
    });
    reader.onDisconnect(() => {
      if (finished) return;
      log("Board USB is restarting, waiting for it to come back...");
      awaitingReconnect = true;
    });
    await reader.start();
  }
  function onConnect(event) {
    if (!awaitingReconnect || finished) return;
    awaitingReconnect = false;
    listen(event.target).catch((err2) => log(`Could not reopen the USB port: ${err2.message}`));
  }
  serial.addEventListener?.("connect", onConnect);
  const timer = setTimeout(
    () => finish(new Error("The board didn't report an IP. Check that it has WiFi set up (2.4 GHz only), then try again.")),
    timeoutMs
  );
  try {
    await listen(firstPort);
    onListening();
  } catch (err2) {
    finish(err2);
  }
  return result;
}

// ../../packages/loader-ui/src/cores-page.js
var IP_KEY = BOARD_IP_KEY;
var LAST_CORE_KEY = "papilio.cores.lastWritten";
function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
  }
}
function lastWrittenFor(ip) {
  try {
    return JSON.parse(storageGet(LAST_CORE_KEY) || "{}")[ip];
  } catch {
    return void 0;
  }
}
function rememberWritten(ip, coreId) {
  let map = {};
  try {
    map = JSON.parse(storageGet(LAST_CORE_KEY) || "{}");
  } catch {
  }
  map[ip] = coreId;
  storageSet(LAST_CORE_KEY, JSON.stringify(map));
}
var IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
function initCoresPage(options = {}) {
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
    log: doc.getElementById("cores-log")
  };
  let manifest = { cores: [] };
  let running = null;
  let lastFound = null;
  let busy = false;
  let findingIp = false;
  const cardEls = /* @__PURE__ */ new Map();
  const chosen = /* @__PURE__ */ new Map();
  const log = (line) => {
    if (!els.log) return;
    els.log.textContent += `${(/* @__PURE__ */ new Date()).toLocaleTimeString()}  ${line}
`;
    els.log.scrollTop = els.log.scrollHeight;
  };
  const choiceFor = (coreId) => cardEls.get(coreId)?.choiceEl ?? els.choice;
  const releaseOf = (id) => manifest.cores.find((c) => c.id === id);
  const ip = () => els.ip.value.trim();
  const versionOf = (core) => coreVersions(core).find((v) => v.id === chosen.get(core.id)) ?? core;
  els.ip.value = storageGet(IP_KEY) || "";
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
        meta.textContent = `${rel?.available ? `Core ${rel.release}` : "Core not available yet"} \xB7 Games: ${exts}`;
      }
      const versions = coreVersions(core);
      const versionRow = doc.createElement("div");
      const versionNote = doc.createElement("p");
      versionNote.className = "flash-step-desc";
      const versionSelect = doc.createElement("select");
      const showVersion = () => {
        const v = versionOf(core);
        const r = releaseOf(v.id);
        versionSelect.value = v.id;
        meta.textContent = `${r?.available ? `Core ${r.release}` : "Core not available yet"} \xB7 Games: ${exts}`;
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
        versionSelect.addEventListener("change", () => {
          chosen.set(core.id, versionSelect.value);
          showVersion();
          updateButtons();
        });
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
      const choiceEl = doc.createElement("div");
      choiceEl.className = "flash-row";
      const row = doc.createElement("div");
      row.className = "flash-row";
      const pick = doc.createElement("label");
      pick.className = "btn btn-primary file-picker";
      const input = doc.createElement("input");
      input.type = "file";
      input.accept = [...gameExtensions(core).map((e) => `.${e}`), ...arcade.length ? [] : [".zip", ".gz", ".adz"]].join(",");
      input.hidden = true;
      input.multiple = arcade.length > 0;
      pick.append(input, "Load a game");
      input.addEventListener("change", () => {
        const files = [...input.files ?? []];
        input.value = "";
        if (!files.length) return;
        if (arcade.length) runLoadArcade(files, state);
        else if (archiveKind(files[0].name)) runArchive(files, { card: core, statusEl: state, choiceEl: choiceFor(core.id) });
        else runLoad(versionOf(core), files[0], state);
      });
      const install = doc.createElement("button");
      install.className = "btn btn-outline";
      install.textContent = "Switch to this system";
      install.addEventListener("click", () => runInstall(versionOf(core), state));
      install.hidden = arcade.length > 0;
      row.append(pick, install);
      const license = doc.createElement("p");
      license.className = "flash-step-desc core-license";
      license.textContent = `${core.license}${core.preinstall ? "" : " \xB7 download only"} \xB7 `;
      const src = doc.createElement("a");
      src.href = `https://github.com/${core.repo}`;
      src.target = "_blank";
      src.rel = "noopener";
      src.textContent = "source";
      license.append(src);
      card.append(h, meta, ...versions.length > 1 ? [versionRow, versionNote] : [], biosLine, row, state, choiceEl, license);
      els.cards.append(card);
      cardEls.set(core.id, {
        card,
        state,
        choiceEl,
        install,
        pick,
        input,
        core,
        showVersion,
        versionSelect,
        available: () => arcade.length ? arcade.some((g) => releaseOf(arcadeReleaseId(g))?.available) : !!releaseOf(versionOf(core).id)?.available
      });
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
      const text = await fetchDeviceStatusText(ip(), OTA_PORT, 3e3);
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
        setStatus(els.boardStatus, running ? `This FPGA-Companion doesn't say which core runs; this page last put ${running.name} on it.` : "This FPGA-Companion doesn't say which core runs. Update it, or switch to a system to be sure.");
      }
      followRunning();
      if (!features.includes("rom-dir")) log("This FPGA-Companion saves every game to /roms/ (no per-system folders yet).");
      updateButtons();
      return text;
    } catch (err2) {
      running = null;
      setStatus(els.boardStatus, `No answer from ${ip()}: ${err2.message}. Check the IP and that the board is on WiFi.`, "error");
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
      status: () => fetchDeviceStatusText(ip(), OTA_PORT, 3e3),
      installCore: async (core) => {
        const bitstream = await downloadCore(core);
        await installCoreOverWifi({
          ip: ip(),
          bitstream,
          poster,
          onStatus: (t) => {
            setStatus(state, t);
            log(`${core.name}: ${t}`);
          },
          onProgress: (done, total) => setStatus(state, `Writing the ${core.name} core\u2026 ${Math.round(done / total * 100)}%`)
        });
        rememberWritten(ip(), core.id);
        running = core;
      },
      romExists: (dir, name) => romExistsOta(ip(), dir, name),
      hideOsd: () => hideOsdOta(ip()),
      upload: (dir, name, data, o) => uploadRomOta(poster, ip(), name, data, (done, total) => setStatus(state, `Uploading ${name}\u2026 ${Math.round(done / total * 100)}%`), OTA_PORT, { dir, insert: o?.insert })
    };
  }
  function confirmSwitch(from, to) {
    const now = from.state === "other" && from.core ? `the ${from.core.name} core` : "the core on the board";
    return Promise.resolve(window.confirm(`This replaces ${now} with the ${to.name} core. The board restarts during the switch. Continue?`));
  }
  async function runLoad(core, file, state) {
    if (busy) return;
    if (!IPV4.test(ip())) {
      setStatus(state, "Enter the board's IP address at the top first.", "error");
      return;
    }
    return runLoadBytes(core, file.name, new Uint8Array(await file.arrayBuffer()), state);
  }
  async function runLoadBytes(core, fileName, data, state, { extraDisks, source } = {}) {
    if (busy) return;
    if (!IPV4.test(ip())) {
      setStatus(state, "Enter the board's IP address at the top first.", "error");
      return;
    }
    busy = true;
    updateButtons();
    const label = `${fileName}${source ? ` (from ${source})` : ""}`;
    try {
      const result = await loadGame({
        core,
        fileName,
        data,
        extraDisks,
        board: boardAccess(state),
        lastWrittenId: lastWrittenFor(ip()),
        confirmCoreSwitch: confirmSwitch,
        onStatus: (t) => {
          setStatus(state, t);
          log(`${core.name}: ${t}`);
        }
      });
      for (const n of result.notes) log(`${core.name}: ${n}`);
      const disks = result.extraStored?.length ? `, with ${result.extraStored.length + 1} disks on the card` : "";
      setStatus(state, `${label} is loaded${result.coreInstalled ? ` on the new ${core.name} core` : ""}${disks}.${result.notes.length ? ` ${result.notes[0]}` : ""}`, "ok");
      log(`${core.name}: ${result.reply.trim()}`);
    } catch (err2) {
      const msg = err2 instanceof LoadGameStopped ? err2.message : `That didn't work: ${err2.message}`;
      setStatus(state, msg, err2 instanceof LoadGameStopped && err2.reason === "cancelled" ? void 0 : "error");
      log(`${core.name}: ${msg}`);
    } finally {
      busy = false;
      await checkBoard();
    }
  }
  async function runArchive(files, ctx) {
    if (busy) return;
    const say = (t, kind) => setStatus(ctx.statusEl, t, kind);
    ctx.choiceEl.replaceChildren();
    const button = (text, onClick) => {
      const b = doc.createElement("button");
      b.className = "btn btn-outline";
      b.textContent = text;
      b.addEventListener("click", () => {
        ctx.choiceEl.replaceChildren();
        onClick();
      });
      ctx.choiceEl.append(b);
    };
    const first = files[0];
    let id;
    try {
      if (archiveKind(first.name) === "gzip") {
        id = await identifyGzip(first.name, new Uint8Array(await first.arrayBuffer()));
      } else {
        const zips = [];
        for (const f of files) {
          try {
            zips.push(readZip(new Uint8Array(await f.arrayBuffer())));
          } catch (err2) {
            throw new Error(`${f.name}: ${err2.message}`);
          }
        }
        id = await identifyZip(first.name, zips, { innerFile: ctx.innerFile, forCore: ctx.card ?? void 0 });
      }
    } catch (err2) {
      say(`That didn't work: ${err2.message}`, "error");
      return;
    }
    const arcadeState = () => cardEls.get(CORE_CATALOG.cores.find((c) => c.arcade).id).state;
    switch (id.kind) {
      case "unknown":
        say(id.reason, "error");
        return;
      case "bios":
        say(`${id.innerName} in ${first.name} looks like a system ROM (${id.rom.label}), not a game. Install it from BIOS / System ROMs on the Board Recovery page.`);
        return;
      case "arcade":
        if (ctx.card && !ctx.card.arcade) {
          say(`This zip holds an arcade game, not ${ctx.card.name}.`);
          button("Load it as an arcade game", () => runLoadArcade(files, arcadeState()));
        } else {
          say(`${files.map((f) => f.name).join(", ")}: arcade game zip.`);
          await runLoadArcade(files, arcadeState());
        }
        return;
      case "choose":
        say(id.reason);
        for (const o of id.options) {
          button(`${o.entry.split("/").pop()} (${Math.max(1, Math.round(o.size / 1024))} KB)`, () => runArchive(files, { ...ctx, innerFile: o.entry }));
        }
        return;
    }
    const bytesOf = (g) => ({ fileName: g.innerName.split("/").pop(), data: g.data });
    const go = async (core) => {
      const state = cardEls.get(core.id).state;
      if (ctx.statusEl !== state) say(`${first.name}: ${id.kind === "disks" ? `${id.disks.length} disks` : id.innerName} \u2192 ${core.name}.`);
      if (id.kind === "disks") {
        const [d1, ...rest] = id.disks.map(bytesOf);
        await runLoadBytes(versionOf(core), d1.fileName, d1.data, state, { extraDisks: rest, source: first.name });
      } else {
        const g = bytesOf(id);
        await runLoadBytes(versionOf(core), g.fileName, g.data, state, { source: first.name });
      }
    };
    const proceed = (core) => {
      if (ctx.card && core.id !== ctx.card.id) {
        say(`This zip holds ${id.kind === "disks" ? `${core.name} disks` : `a ${core.name} game`} (${id.kind === "disks" ? id.disks[0].innerName : id.innerName}), not ${ctx.card.name}.`);
        button(`Load it on ${core.name}`, () => go(core));
      } else {
        go(core);
      }
    };
    if (id.kind === "disks") {
      proceed(id.core);
      return;
    }
    if (needsSystemChoice(id.identity)) {
      say(id.identity.candidates.length === 1 ? `${id.innerName} might be for the ${id.identity.candidates[0].core.name} (${id.identity.candidates[0].reason}). Is it?` : `${id.innerName} could be for more than one system. Which one?`);
      for (const c of id.identity.candidates) button(c.core.name, () => proceed(c.core));
      return;
    }
    proceed(id.identity.candidates[0].core);
  }
  async function runLoadArcade(files, state, chosenGameId) {
    if (busy) return;
    const core = CORE_CATALOG.cores.find((c) => c.arcade);
    if (!IPV4.test(ip())) {
      setStatus(state, "Enter the board's IP address at the top first.", "error");
      return;
    }
    busy = true;
    updateButtons();
    try {
      const zips = [];
      for (const f of files) {
        try {
          zips.push(readZip(new Uint8Array(await f.arrayBuffer())));
        } catch (err2) {
          throw new Error(`${f.name}: ${err2.message}`);
        }
      }
      const id = identifyArcadeZips(zips);
      if (id.kind !== "game") throw new Error(id.kind === "unknown" ? id.reason : "That isn't a game.");
      const options2 = id.candidates.filter((c) => c.arcade);
      let pick = chosenGameId ? options2.find((c) => c.arcade.game.id === chosenGameId) : void 0;
      if (!pick && (options2.length === 1 || options2[0].confidence !== options2[1].confidence)) pick = options2[0];
      if (!pick) {
        setStatus(state, "These files fit more than one game. Which one?");
        els.choice.replaceChildren();
        for (const c of options2) {
          const b = doc.createElement("button");
          b.className = "btn btn-outline";
          b.textContent = c.arcade.game.name;
          b.addEventListener("click", () => {
            els.choice.replaceChildren();
            runLoadArcade(files, state, c.arcade.game.id);
          });
          els.choice.append(b);
        }
        return;
      }
      const game = pick.arcade.game;
      const result = await loadArcadeGame({
        core,
        game,
        zips,
        board: boardAccess(state),
        lastWrittenId: lastWrittenFor(ip()),
        confirmCoreSwitch: confirmSwitch,
        onStatus: (t) => {
          setStatus(state, t);
          log(`${game.name}: ${t}`);
        }
      });
      for (const n of result.notes) log(`${game.name}: ${n}`);
      setStatus(state, `${game.name} is loaded${result.coreInstalled ? " on its own new core" : ""}.${result.notes.length ? ` ${result.notes[0]}` : ""}`, "ok");
      if (result.reply) log(`${game.name}: ${result.reply.trim()}`);
    } catch (err2) {
      const msg = err2 instanceof LoadGameStopped ? err2.message : `That didn't work: ${err2.message}`;
      setStatus(state, msg, err2 instanceof LoadGameStopped && err2.reason === "cancelled" ? void 0 : "error");
      log(`Arcade: ${msg}`);
    } finally {
      busy = false;
      await checkBoard();
    }
  }
  async function runInstall(core, state) {
    if (busy) return;
    busy = true;
    updateButtons();
    try {
      const text = await fetchDeviceStatusText(ip(), OTA_PORT, 3e3).catch(() => "");
      const check = checkRunningCore(text, core, lastWrittenFor(ip()));
      if (check.state !== "running" && !await confirmSwitch(check, core)) {
        setStatus(state, "Nothing was changed.");
        return;
      }
      await boardAccess(state).installCore(core);
      setStatus(state, `The ${core.name} core is on the board.`, "ok");
    } catch (err2) {
      setStatus(state, `That didn't work: ${err2.message}`, "error");
      log(`${core.name}: ${err2.message}`);
    } finally {
      busy = false;
      await checkBoard();
    }
  }
  async function handleDropped(files) {
    els.choice.replaceChildren();
    const file = files[0];
    if (files.every((f) => archiveKind(f.name) === "zip") || files.length === 1 && archiveKind(file.name)) {
      await runArchive(files, { card: null, statusEl: els.dropStatus, choiceEl: els.choice });
      return;
    }
    const data = new Uint8Array(await file.arrayBuffer());
    const id = identifyGame(file.name, data);
    if (id.kind === "bios") {
      setStatus(els.dropStatus, `${file.name} looks like a system ROM (${id.rom.label}). Install it from BIOS / System ROMs on the Board Recovery page.`);
      return;
    }
    if (id.kind === "unknown") {
      setStatus(els.dropStatus, id.reason, "error");
      return;
    }
    if (!needsSystemChoice(id)) {
      const core = id.candidates[0].core;
      setStatus(els.dropStatus, `${file.name}: ${core.name} (${id.candidates[0].reason}).`);
      await runLoad(versionOf(core), file, cardEls.get(core.id).state);
      return;
    }
    setStatus(els.dropStatus, id.candidates.length === 1 ? `${file.name} might be for the ${id.candidates[0].core.name} (${id.candidates[0].reason}). Is it?` : `${file.name} could be for more than one system. Which one?`);
    for (const c of id.candidates) {
      const b = doc.createElement("button");
      b.className = "btn btn-outline";
      b.textContent = c.core.name;
      b.addEventListener("click", () => {
        els.choice.replaceChildren();
        runLoad(versionOf(c.core), file, cardEls.get(c.core.id).state);
      });
      els.choice.append(b);
    }
  }
  els.drop.addEventListener("dragover", (e) => {
    e.preventDefault();
    els.drop.classList.add("is-over");
  });
  els.drop.addEventListener("dragleave", () => els.drop.classList.remove("is-over"));
  els.drop.addEventListener("drop", (e) => {
    e.preventDefault();
    els.drop.classList.remove("is-over");
    const files = [...e.dataTransfer?.files ?? []];
    if (files.length) handleDropped(files);
  });
  els.dropInput.addEventListener("change", () => {
    const files = [...els.dropInput.files ?? []];
    els.dropInput.value = "";
    if (files.length) handleDropped(files);
  });
  els.ip.addEventListener("input", updateButtons);
  els.ip.addEventListener("change", () => checkBoard());
  els.check.addEventListener("click", () => checkBoard());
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
    findingIp = true;
    updateButtons();
    try {
      const found = await findBoardIpOverUsb({
        log,
        onListening: () => setStatus(els.boardStatus, "Listening on USB. Press the RESET button on your board.")
      });
      els.ip.value = found;
      storageSet(IP_KEY, found);
      log(`Found the board at ${found} over USB.`);
      findingIp = false;
      updateButtons();
      await checkBoard();
    } catch (err2) {
      log(`Find my IP failed: ${err2.message}`);
      setStatus(els.boardStatus, err2?.name === "NotFoundError" ? "No port was picked. Click Find my IP to try again." : `Find my IP failed: ${err2.message}`, "error");
    } finally {
      findingIp = false;
      updateButtons();
    }
  });
  renderCards();
  fetch(manifestUrl).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }).then((m) => {
    manifest = m;
    renderCards();
  }).catch((err2) => log(`Core list unavailable (${err2.message}); cores can't be installed from this page right now.`)).finally(() => {
    if (IPV4.test(ip())) checkBoard();
  });
}

// src/cores-entry.js
initCoresPage();
/*! Bundled license information:

pako/dist/pako.esm.mjs:
  (*! pako 2.2.0 https://github.com/nodeca/pako @license (MIT AND Zlib) *)
*/
//# sourceMappingURL=cores.bundle.js.map
