# Recall

Spaced repetition for STEM: each card is a question *generator* (random values + several "twists"), scheduled with FSRS-6.

## Run / build / test
- Desktop app only (Tauri 2: Rust shell + WebView2, React UI). There is no web version; check every change in the app.
- Needs Rust (stable, MSVC). `npm ci`, then `npm run desktop` (`tauri dev`: vite build + debug app).
- `npm test` (vitest + `cargo test`), `npm run build` (tsc + vite).
- Installer: `npm run dist:win` -> `src-tauri/target/release/bundle/nsis/Recall_x.y.z_x64-setup.exe` (~4 MB).
- Drive the running app for checks: start the exe with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`, then use CDP on `http://127.0.0.1:9333/json`.

## Structure
- `src-tauri/src/lib.rs` - window, CSP for the code worker, link handling (only app URLs load; https opens in the browser), commands: `claude_status/generate/ask`, `read_apkg` (raw bytes), `srs_repeat`, `srs_optimize`, `capture` (WebView2 screenshot; `ai.ts` crops it).
- `src-tauri/src/srs.rs` - FSRS-6 via the `fsrs` crate, with ts-fsrs's learning steps, fuzz and clipping ported. `tests/golden.json` holds ts-fsrs results it must match (`scripts/fsrs-golden.mjs`). Optimizer = Settings > FSRS > Optimize.
- `src-tauri/src/claude.rs` - runs `claude -p` (Claude Code CLI, user's plan login, Read tool only, temp dir). Never add `--allowedTools Read`: it lets Claude read any file on the PC.
- `src-tauri/src/anki.rs` reads `.apkg`/`.colpkg` (zip + zstd + SQLite); `src/anki.ts` turns it into cards. Anki's code is AGPL: never copy it.
- `src-tauri/tauri.conf.json` - app CSP (keep `ipc:` in connect-src), NSIS bundle.
- `src/engine.ts` - template engine: math.js vars, constraints, `{{expr}}` interpolation, LaTeX formatting. `checkTemplate` validates over many seeds.
- `src/seed.ts` - starter decks. Every seed card is tested (instantiates + KaTeX parses) in `engine.test.ts`.
- `src/srs.ts` - calls Rust for scheduling (`native`, swapped for a stand-in in unit tests), Anki-style daily queue (per-deck limits, day start hour, bury, leeches, set due). `rate`/`preview` are async.
- `src/search.ts` - Anki search syntax for Browse and custom study. `src/stats.ts` - Stats screen numbers.
- All card edits go through `change()` in `App.tsx` so Ctrl+Z can undo them.
- `src/ai.ts` - Claude card generation with an API key (beta stream, zod structured output, refusal fallback); `generateViaPlan` uses the CLI. `desktop` = the Rust bridge (`invoke`).
- `src/ask.ts` + `src/views/Ask.tsx` - Ask Claude (Q in Review): highlight or box -> explain, follow-ups, flashcards.
- `src/lectures.ts` - File System Access API folder watching.
- `src/db.ts` - IndexedDB key-value store. All data is local to the app (WebView2 profile of `app.recall.desktop`).
- `src/themes.ts` - full-app themes (presets, custom, JSON + Anki CSS import, contrast fixing); UI in `views/Themes.tsx`. A theme writes every colour token onto `<html>`; `look: "recall"` keeps the built-in accent + mode.
- Coding cards: `template.code` (fn, starter, JSON tests). `judge.ts` runs them, inside `runner.worker.ts` (no network/storage, 3 s limit) started by `views/CodePad.tsx`. `lib.rs` gives only the worker file a CSP with `unsafe-eval`; keep it that narrow.
- `src/views/*` - Decks, Review, Browse (+ CardDetail editor), Create, Stats, Settings.

Roadmap and publishing/legal notes: `docs/roadmap.md`.

## Conventions
- No CSS framework; tokens in `src/styles.css`. Icons are hand-drawn in `src/icons.tsx`.
- Design: quiet sidebar, rounded study surfaces, subtle borders, one theme accent.
- Themes: the app and Settings swatches share the `[data-theme]` accents in `styles.css`. Keep text at 4.5:1 in dark and light.
- Logo path lives in `icons.tsx`, `index.html` (favicon) and `build/icon.svg` (source of `icon.png`; app icons: `npx tauri icon build/icon.png -o src-tauri/icons`, then delete the android/ios folders).
- Overlays must portal to `document.body` (the animated page wrapper traps `position: fixed`).
- Seed strings are plain JSON-style strings with `\\` for LaTeX backslashes; don't use template literals (`${{` breaks).
