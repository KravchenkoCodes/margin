// Desktop shell: serves the built app and makes cards through the local Claude Code CLI,
// so generation runs on your Claude plan login instead of an API key.
const { app, BrowserWindow, ipcMain, protocol, net, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { claudeArgs } = require("./claude-args.cjs");
const { readApkg } = require("./anki.cjs");

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const DIST = path.join(__dirname, "..", "dist");
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self' https://api.anthropic.com";

function claudeBin() {
  const local = path.join(os.homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
  return fs.existsSync(local) ? local : "claude";
}

function run(args, { input = "", cwd, timeoutMs = 15 * 60 * 1000 } = {}) {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY; // never bill an API key by accident: Claude Code then uses the plan login
  return new Promise((resolve, reject) => {
    const p = spawn(claudeBin(), args, { cwd, env, windowsHide: true });
    let stdout = "", stderr = "";
    const timer = setTimeout(() => p.kill(), timeoutMs);
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    p.stdin.end(input);
  });
}

const notInstalled = "Claude Code is not installed. Install it from claude.com/code, run `claude` once and log in with your Claude account.";

ipcMain.handle("claude:status", async () => {
  try {
    const r = await run(["--version"], { timeoutMs: 20000 });
    return r.code === 0 ? { ok: true, version: r.stdout.replace("(Claude Code)", "").trim() } : { ok: false, error: r.stderr.trim() || notInstalled };
  } catch {
    return { ok: false, error: notInstalled };
  }
});

const failed = (out, fallback) => {
  const msg = String(out.result || out.subtype || fallback);
  return { ok: false, error: /log ?in|auth|credential/i.test(msg) ? `${msg} Run \`claude\` in a terminal and log in.` : msg.slice(0, 400) };
};

// One headless Claude Code call in a throwaway folder holding only what Claude may read.
async function runClaude(req, extraArgs, pick) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recall-"));
  try {
    const system = path.join(dir, "system.txt");
    fs.writeFileSync(system, String(req.system));
    if (req.pdfBase64) fs.writeFileSync(path.join(dir, "lecture.pdf"), Buffer.from(req.pdfBase64, "base64"));
    if (req.imageBase64) fs.writeFileSync(path.join(dir, "selection.png"), Buffer.from(req.imageBase64, "base64"));
    const r = await run([...claudeArgs(req, system), ...extraArgs], { input: String(req.prompt), cwd: dir });
    let out;
    try { out = JSON.parse(r.stdout); } catch { return { ok: false, error: (r.stderr || r.stdout).trim().slice(0, 400) || "Claude Code exited without a reply." }; }
    const data = pick(out);
    return out.is_error || !data ? failed(out, "Claude Code did not return a reply.") : { ok: true, data };
  } catch (e) {
    return { ok: false, error: e && e.code === "ENOENT" ? notInstalled : String(e && e.message || e) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

ipcMain.handle("claude:generate", (_e, req) => runClaude(req, ["--json-schema", String(req.schema)], (o) => o.structured_output));
ipcMain.handle("claude:ask", (_e, req) => runClaude(req, [], (o) => o.result));

ipcMain.handle("anki:read", (_e, bytes) => {
  try { return { ok: true, data: readApkg(bytes) }; }
  catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});

// Screenshot of the boxed area of this window only. The box arrives in CSS pixels.
ipcMain.handle("app:capture", async (e, box) => {
  const z = e.sender.getZoomFactor();
  const [x, y, width, height] = [box.x, box.y, box.width, box.height].map((n) => Math.round(Number(n) * z));
  const shot = await e.sender.capturePage({ x, y, width, height });
  if (shot.isEmpty()) throw new Error("Nothing was captured.");
  return (shot.getSize().width > 1600 ? shot.resize({ width: 1600 }) : shot).toPNG().toString("base64");
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1200, height: 840, minWidth: 380, minHeight: 500,
    backgroundColor: "#0b0c10", autoHideMenuBar: true, title: "Recall",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.loadURL("app://recall/");
}

app.whenReady().then(() => {
  protocol.handle("app", async (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname);
    const file = path.normalize(path.join(DIST, rel === "/" ? "index.html" : rel));
    if (!file.startsWith(DIST + path.sep)) return new Response("Not found", { status: 404 });
    const res = await net.fetch(pathToFileURL(file).toString());
    // Coding cards run user code here: allow eval, block network and everything else.
    if (/^runner\.worker-[\w-]+\.js$/.test(path.basename(file)))
      return new Response(res.body, { headers: { "content-type": "text/javascript", "content-security-policy": "default-src 'none'; script-src 'self' 'unsafe-eval'" } });
    if (!file.endsWith(".html")) return res;
    return new Response(res.body, { headers: { "content-type": "text/html", "content-security-policy": CSP } });
  });
  createWindow();
  app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on("window-all-closed", () => process.platform !== "darwin" && app.quit());
