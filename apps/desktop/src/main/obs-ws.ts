// A small OBS WebSocket (protocol v5) client: one connection per request, no dependencies. It uses the global
// WebSocket that Electron and current Node provide.

import { createHash } from "node:crypto";

export interface ObsSettings {
  url: string;
  password?: string;
}

export type ObsRequest = (settings: ObsSettings, requestType: string, requestData?: Record<string, unknown>) => Promise<Record<string, unknown>>;

interface WebSocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  send(data: string): void;
  close(): void;
}

function sha256Base64(text: string): string {
  return createHash("sha256").update(text).digest("base64");
}

export class ObsError extends Error {
  constructor(message: string, readonly kind: "unreachable" | "auth" | "request") {
    super(message);
  }
}

export const obsRequest: ObsRequest = (settings, requestType, requestData = {}) =>
  new Promise((resolve, reject) => {
    const Ctor = (globalThis as unknown as { WebSocket?: new (url: string) => WebSocketLike }).WebSocket;
    if (!Ctor) {
      reject(new ObsError("This runtime has no WebSocket support, so OBS cannot be reached.", "unreachable"));
      return;
    }
    let socket: WebSocketLike;
    try {
      socket = new Ctor(settings.url);
    } catch {
      reject(new ObsError(`The OBS WebSocket address "${settings.url}" is not valid (expected ws://host:4455).`, "unreachable"));
      return;
    }
    let settled = false;
    const finish = (error: Error | null, value?: Record<string, unknown>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.close(); } catch { /* already closed */ }
      if (error) reject(error);
      else resolve(value ?? {});
    };
    const timer = setTimeout(() => finish(new ObsError("OBS did not answer within 10 seconds. Is OBS running with its WebSocket server enabled?", "unreachable")), 10000);
    const requestId = `papilio-${Date.now()}`;
    socket.onerror = () => finish(new ObsError(`OBS or its WebSocket server is not reachable at ${settings.url}. Start OBS and enable Tools > WebSocket Server Settings.`, "unreachable"));
    socket.onclose = (event) => {
      if (event.code === 4009) finish(new ObsError("OBS rejected the WebSocket password.", "auth"));
      else finish(new ObsError(`OBS closed the connection${event.reason ? `: ${event.reason}` : ""}.`, "unreachable"));
    };
    socket.onmessage = (event) => {
      let message: { op: number; d: Record<string, any> };
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (message.op === 0) {
        const identify: Record<string, unknown> = { rpcVersion: 1 };
        const auth = message.d.authentication as { challenge: string; salt: string } | undefined;
        if (auth) {
          if (!settings.password) {
            finish(new ObsError("OBS needs a WebSocket password. Set it with set_capture_source (obs_password).", "auth"));
            return;
          }
          identify.authentication = sha256Base64(sha256Base64(settings.password + auth.salt) + auth.challenge);
        }
        socket.send(JSON.stringify({ op: 1, d: identify }));
      } else if (message.op === 2) {
        socket.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
      } else if (message.op === 7 && message.d.requestId === requestId) {
        const status = message.d.requestStatus as { result: boolean; code: number; comment?: string };
        if (status.result) finish(null, (message.d.responseData as Record<string, unknown>) ?? {});
        else finish(new ObsError(`OBS refused ${requestType}: ${status.comment ?? `code ${status.code}`}`, "request"));
      }
    };
  });
