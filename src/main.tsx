import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "motion/react";
import "katex/dist/katex.min.css";
import "./styles.css";
import { isTauri } from "@tauri-apps/api/core";
import App from "./App";

// The web version (not the Windows app) works offline once installed from https.
if (import.meta.env.PROD && !isTauri() && isSecureContext && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>,
);
