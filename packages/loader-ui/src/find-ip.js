// find-ip.js — "Find my IP" for pages that need the board's IP address.
// Same approach as the Board Recovery page's Find My IP: open the board's USB
// serial port, listen while the owner presses RESET, and take the IP from the
// "WiFi connected - IP: …" line FPGA-Companion prints when it joins WiFi.
// A reset re-enumerates the ESP32-S3's native USB, so the port drops and comes
// back as a new SerialPort object; the "connect" event hands that one over.
import { SerialLineReader, watchProvisioningLine } from "@papilio-loader/flasher-core";

/** Key the Cores page reads its saved board IP from; other pages save there too. */
export const BOARD_IP_KEY = "papilio.cores.ip";

export function saveBoardIp(ip) {
  try { localStorage.setItem(BOARD_IP_KEY, ip); } catch { /* private mode or no storage */ }
}

/** True when this browser can open a USB serial port (Chrome and Edge on a computer). */
export function canFindIpOverUsb(serial = globalThis.navigator?.serial) {
  return Boolean(serial?.requestPort);
}

/**
 * Ask for the board's USB port, then wait for it to print its IP.
 * Call it from a click handler: requestPort() needs a user gesture.
 * Resolves with the IP; rejects on a cancelled picker, a timeout or a port that won't open.
 * @param {object} options
 * @param {object} [options.serial] navigator.serial
 * @param {(line: string) => void} [options.log]
 * @param {() => void} [options.onListening] called once the port is open
 * @param {number} [options.timeoutMs]
 * @param {typeof SerialLineReader} [options.Reader]
 */
export async function findBoardIpOverUsb({
  serial = globalThis.navigator?.serial,
  log = () => {},
  onListening = () => {},
  timeoutMs = 90000,
  Reader = SerialLineReader,
} = {}) {
  if (!canFindIpOverUsb(serial)) throw new Error("This browser can't open USB ports. Use Chrome or Edge on a computer.");
  const firstPort = await serial.requestPort();

  let port = null;
  let reader = null;
  let finished = false;
  let awaitingReconnect = false;
  let resolveIp;
  let rejectIp;
  const result = new Promise((resolve, reject) => { resolveIp = resolve; rejectIp = reject; });

  async function closePort() {
    const r = reader;
    const p = port;
    reader = null;
    if (r?.isRunning) await r.stop().catch(() => {});
    if (p?.close && (p.readable || p.writable)) await p.close().catch(() => {});
  }

  function finish(err, ip) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    serial.removeEventListener?.("connect", onConnect);
    closePort().finally(() => (err ? rejectIp(err) : resolveIp(ip)));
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
    listen(event.target).catch((err) => log(`Could not reopen the USB port: ${err.message}`));
  }

  serial.addEventListener?.("connect", onConnect);
  const timer = setTimeout(
    () => finish(new Error("The board didn't report an IP. Check that it has WiFi set up (2.4 GHz only), then try again.")),
    timeoutMs,
  );

  try {
    await listen(firstPort);
    onListening();
  } catch (err) {
    finish(err);
  }
  return result;
}
