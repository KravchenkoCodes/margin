// Sandbox for coding cards: a worker has no DOM; the app also serves this file with a CSP that blocks network.
import { judge } from "./judge";

const post = self.postMessage.bind(self);
for (const k of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "indexedDB", "caches", "importScripts", "postMessage"])
  try { Object.defineProperty(self, k, { value: undefined }); } catch { /* not present */ }
self.onmessage = (e: MessageEvent) => post(judge(e.data.src, e.data.task));
