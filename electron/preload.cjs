const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  claudeStatus: () => ipcRenderer.invoke("claude:status"),
  generate: (req) => ipcRenderer.invoke("claude:generate", req),
  ask: (req) => ipcRenderer.invoke("claude:ask", req),
  capture: (box) => ipcRenderer.invoke("app:capture", box),
  readApkg: (bytes) => ipcRenderer.invoke("anki:read", bytes),
});
