import { useState } from "react";
import { IPlay, IRefresh } from "../icons";
import type { Judged } from "../judge";
import type { CodeTask } from "../types";
import { Button } from "../ui";

const LIMIT_MS = 3000;

/** Runs the code in a fresh worker; an infinite loop just hits the time limit. */
function runCode(src: string, task: CodeTask): Promise<Judged> {
  return new Promise((done) => {
    const w = new Worker(new URL("../runner.worker.ts", import.meta.url), { type: "module" });
    const end = (r: Judged) => { clearTimeout(timer); w.terminate(); done(r); };
    const timer = setTimeout(() => end({ results: [], error: `Time limit exceeded (${LIMIT_MS / 1000} s). Look for an infinite loop.` }), LIMIT_MS);
    w.onmessage = (e) => end(e.data);
    w.onerror = (e) => { e.preventDefault(); end({ results: [], error: e.message || "The code runner failed to start." }); };
    w.postMessage({ src, task });
  });
}

/** LeetCode-style editor for coding cards: write the function, run the tests (Ctrl+Enter). */
export function CodePad({ task }: { task: CodeTask }) {
  const starter = String(task.starter ?? "");
  const [src, setSrc] = useState(starter);
  const [out, setOut] = useState<Judged | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setOut(await runCode(src, task));
    setBusy(false);
  };
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const t = e.currentTarget;
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); run(); }
    else if (e.key === "Escape") t.blur();
    else if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      t.setRangeText("  ", t.selectionStart, t.selectionEnd, "end");
      setSrc(t.value);
    }
  };
  const passed = out?.results.filter((r) => r.pass).length ?? 0;
  return (
    <div className="codepad">
      <div className="codepad-bar">
        <span className="muted small">JavaScript</span>
        <span className="grow" />
        <Button variant="ghost" className="small" icon={<IRefresh size={15} />} onClick={() => { setSrc(starter); setOut(null); }}>Reset</Button>
        <Button variant="primary" className="small" icon={<IPlay size={15} />} disabled={busy} onClick={run}>
          {busy ? "Running..." : "Run tests"} <kbd>Ctrl+Enter</kbd>
        </Button>
      </div>
      <textarea className="code-input" aria-label="Your code" spellCheck={false} autoCapitalize="off" autoCorrect="off"
        rows={Math.min(22, Math.max(8, src.split("\n").length + 1))} value={src} onChange={(e) => setSrc(e.target.value)} onKeyDown={onKey} />
      {out && (
        <div className="code-results" role="status">
          {out.error ? (
            <p className="code-error">{out.error}</p>
          ) : (
            <p className={passed === out.results.length ? "code-pass" : "code-fail"}>
              {passed === out.results.length ? "Accepted" : "Wrong answer"}: {passed} / {out.results.length} tests passed
            </p>
          )}
          {out.results.map((r, i) => (
            <details key={i} className={`code-case ${r.pass ? "pass" : "fail"}`} open={!r.pass && out.results.findIndex((x) => !x.pass) === i}>
              <summary>{r.pass ? "Passed" : "Failed"} - case {i + 1}</summary>
              <dl>
                <dt>Input</dt><dd><code>{r.input}</code></dd>
                <dt>Expected</dt><dd><code>{r.expected}</code></dd>
                <dt>Output</dt><dd><code>{r.error ?? r.got}</code></dd>
                {r.logs.length > 0 && <><dt>Console</dt><dd><pre>{r.logs.join("\n")}</pre></dd></>}
              </dl>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
