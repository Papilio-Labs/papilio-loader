import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  provision: vi.fn(),
  requestPort: vi.fn(),
  role: vi.fn(),
  checkFlashSlots: vi.fn(),
  readFlashOta: vi.fn(),
}));

vi.mock("@papilio-loader/flasher-core", () => ({
  SerialLineReader: class {
    isRunning = false;
    onLine(callback) { this.lineCallback = callback; }
    onDisconnect() {}
    async start() {
      this.isRunning = true;
      if (mocks.provision.mock.calls.length) this.lineCallback("connected");
    }
    async stop() { this.isRunning = false; }
  },
  createBrowserXhrPoster: () => ({}),
  provisionBoardOverUsb: mocks.provision,
  SYSTEM_ROM_SLOTS: [],
  CANDIDATE_SIZES: [],
  planRomFolder: () => ({ found: [], missing: [] }),
  checkSystemRom: () => ({ ok: false }),
  loaderCanWrite: () => true,
  writeFlashOta: async () => ({}),
  readFlashOta: mocks.readFlashOta,
  checkFlashSlots: mocks.checkFlashSlots,
  writesAlreadyInFlash: () => false,
  missingSlots: (check) => check.slots.filter((s) => ["empty", "wrong", "damaged"].includes(s.status)),
  fetchDeviceStatusText: async () => "status",
  identifyDeviceText: () => ({ role: mocks.role() }),
  watchProvisioningLine: (line, { onIp }) => {
    if (line === "connected") onIp("192.0.2.1");
  },
}));

import { initFlashPage } from "../../../packages/loader-ui/src/flash-page.js";

function setupPage(serial = true) {
  const elements = new Map();
  const doc = {
    getElementById(id) {
      if (id === "esp32-bundled-version") return null;
      if (!elements.has(id)) {
        elements.set(id, {
          tagName: id === "flash-log" ? "PRE" : "DIV",
          value: "",
          files: [],
          disabled: false,
          textContent: "",
          classList: { add() {}, remove() {} },
          children: [],
          appendChild(child) { this.children.push(child); return child; },
          querySelector() { return null; },
          addEventListener(event, callback) { this[event] = callback; },
        });
      }
      return elements.get(id);
    },
    createElement(tagName) {
      return {
        tagName: tagName.toUpperCase(),
        textContent: "",
        className: "",
        children: [],
        appendChild(child) { this.children.push(child); return child; },
      };
    },
  };
  vi.stubGlobal("navigator", serial ? {
    serial: { requestPort: mocks.requestPort, addEventListener() {}, getPorts: async () => [] },
  } : {});
  initFlashPage(doc);
  return (id) => doc.getElementById(id);
}

describe("recovery page WiFi provisioning", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.provision.mockReset().mockResolvedValue({});
    mocks.requestPort.mockReset().mockResolvedValue({ connected: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("allows Send to Board to select USB and provision without an existing connection", async () => {
    const html = readFileSync(new URL("../../web/board-recovery/index.html", import.meta.url), "utf8");
    expect(html.match(/<button id="btn-send-wifi"[^>]*>/)[0]).not.toMatch(/\bdisabled\b/);
    const el = setupPage();
    el("wifi-ssid").value = "test-network";
    el("wifi-pass").value = "test-password";
    const action = el("btn-send-wifi").click();
    await vi.advanceTimersByTimeAsync(1000);
    await action;
    expect(mocks.requestPort).toHaveBeenCalledOnce();
    expect(mocks.provision).toHaveBeenCalledWith(
      await mocks.requestPort.mock.results[0].value,
      expect.objectContaining({ ssid: "test-network", password: "test-password" })
    );
    expect(el("device-ip").textContent).toBe("192.0.2.1");
    expect(el("btn-send-wifi").disabled).toBe(false);
  });

  it("reuses a port selected in Step 1", async () => {
    const el = setupPage();
    await el("btn-connect").click();
    el("wifi-ssid").value = "test-network";
    const action = el("btn-send-wifi").click();
    await vi.advanceTimersByTimeAsync(1000);
    await action;
    expect(mocks.requestPort).toHaveBeenCalledOnce();
    expect(mocks.provision).toHaveBeenCalledOnce();
  });

  it("reports a cancelled port selection and allows another attempt", async () => {
    mocks.requestPort.mockRejectedValueOnce(new Error("No port selected"));
    const el = setupPage();
    el("wifi-ssid").value = "test-network";
    await el("btn-send-wifi").click();
    expect(el("status-wifi").textContent).toContain("No port selected");
    expect(el("btn-send-wifi").disabled).toBe(false);
    expect(mocks.provision).not.toHaveBeenCalled();
  });

  it("validates the network name before opening the USB picker", async () => {
    const el = setupPage();
    await el("btn-send-wifi").click();
    expect(el("status-wifi").textContent).toContain("Enter a WiFi network name");
    expect(mocks.requestPort).not.toHaveBeenCalled();
  });

  it("disables provisioning when Web Serial is unavailable", () => {
    const el = setupPage(false);
    expect(el("btn-send-wifi").disabled).toBe(true);
  });
});

describe("recovery page BIOS flash check", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.role.mockReset().mockReturnValueOnce("loader").mockReturnValue("app");
    mocks.readFlashOta.mockReset().mockResolvedValue(new Uint8Array(1));
    mocks.checkFlashSlots.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("asks for the board IP first", async () => {
    const el = setupPage();
    await el("btn-sysrom-check").click();
    expect(el("status-sysrom-check").textContent).toContain("WiFi IP");
    expect(mocks.checkFlashSlots).not.toHaveBeenCalled();
  });

  it("reads the slots, lists what is missing and restarts the core", async () => {
    const slot = (id, label) => ({ id, label, group: "Amiga (NanoMig)" });
    mocks.checkFlashSlots.mockImplementation(async (read) => {
      await read(0x400000, 16, { bridgeCurrent: false });
      return {
        slots: [
          { slot: slot("ks31", "Kickstart 3.1"), status: "installed", detail: "Kickstart 3.1 (40.63)" },
          { slot: slot("ks13", "Kickstart 1.3"), status: "empty", detail: "Empty" },
        ],
        bytesAt: () => null,
      };
    });
    const el = setupPage();
    el("device-ip-manual").value = "10.0.0.5";
    el("btn-use-manual-ip").click();
    const action = el("btn-sysrom-check").click();
    await vi.advanceTimersByTimeAsync(20000);
    await action;
    expect(el("status-sysrom-check").textContent).toBe("1 of 2 BIOS slots have the right ROM. Missing or wrong: Kickstart 1.3.");
    expect(mocks.readFlashOta).toHaveBeenNthCalledWith(1, "10.0.0.5", 0x400000, 16, { bridgeCurrent: false, reset: false });
    // last call cold-boots the FPGA through the bridge that is still loaded
    expect(mocks.readFlashOta).toHaveBeenLastCalledWith("10.0.0.5", 0x200000, 1, { bridgeCurrent: true });
    const [heading, table] = el("sysrom-check-result").children;
    expect(heading.textContent).toBe("Amiga (NanoMig)");
    expect(table.children.map((tr) => tr.children.map((td) => td.textContent))).toEqual([
      ["Kickstart 3.1", "Installed", "Kickstart 3.1 (40.63)"],
      ["Kickstart 1.3", "Missing", "Empty"],
    ]);
    expect(el("btn-sysrom-check").disabled).toBe(false);
  });
});
