# Margin

Handwritten notes Claude can explain (pen, PDF import, select part of a page -> Explain / Hint / Solution / Quiz / Check), merged with Recall's spaced repetition (each card a question *generator*, scheduled with FSRS-6).
Started 2026-12-16 from the Rust (Tauri) version of Recall (`~/dev/Recall`, branch `tauri-rust`) plus the notes web app from Dynamic Island (`~/dev/Dynamic-Island/web`). Both originals are left as they are.

## Run / build / test
- Two builds of one React UI: the Windows app (Tauri 2: Rust shell + WebView2) and the web version (iPad, phone, browser). Every change must work in both.
- Needs Rust (stable, MSVC: Visual Studio Build Tools with C++). `npm ci`.
- Windows app: `npm run desktop` (`tauri dev`: vite build + debug app). Installer: `npm run dist:win` -> `src-tauri/target/release/bundle/nsis/Margin_x.y.z_x64-setup.exe`.
- Web version: `npm run dev` (http://localhost:5180). `npm run lan` serves the built app on the local network (plain http: no offline mode).
- `npm test` (vitest + `cargo test`), `npm run build` (tsc + vite). `.claude/verify` runs `npm test`. A shell started before Rust was installed lacks `%USERPROFILE%\.cargo\bin` on PATH.
- Browser checks: `.claude/launch.json` entry `margin`, open `/?demo` (Demo mode: canned AI answers, no key; stays on via localStorage `margin.demo`). `window.__notes` exposes the notes state and actions.
- App checks: start the exe with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`, then evaluate JS over CDP on `http://127.0.0.1:9333/json`.

## Structure
- `src/notes/` - the Notes page.
  - `engine.ts` - canvas + DOM engine (pen, eraser, text boxes, undo, PDF/image import, selection, AI card, answer pad). Plain DOM for speed; `Notes.tsx` renders the markup once and starts it. Always mounted (hidden when another page shows).
  - `layout.ts` - where pages sit for the three scroll modes (vertical, horizontal, paged) + paging maths. Tested in `notes.test.ts`.
  - `store.ts` - notebooks (with page order) and pages in the shared IndexedDB (`notes:books`, `notes:page:<id>`); backup JSON.
  - `prompts.ts` - prompts (same wording as Dynamic Island's `web/js/ai.js` and `Study.cs`) and Demo answers.
  - `study.ts` - quiz/marking parsers and the 1, 3, 7, 16, 35, 80-day ladder used when quizzes are "Keep separate".
  - `cards.ts` - a quiz as a review card in deck "From notes" (rated by how it went), then made a template in the background.
- `src-tauri/src/lib.rs` - window, CSP for the code worker, link handling (only app URLs load; https opens in the browser), commands: `claude_status/generate/ask`, `read_apkg` (raw bytes), `srs_repeat`, `srs_optimize`, `capture` (WebView2 screenshot; `ai.ts` crops it).
- `src-tauri/src/claude.rs` - runs `claude -p` (Claude Code CLI, user's plan login, temp dir holding only `selection.png` / `lecture.pdf`). Never add `--allowedTools Read`: it lets Claude read any file on the PC.
- `src-tauri/src/srs.rs` - FSRS-6 via the `fsrs` crate. `src/srs-web.ts` - the same with ts-fsrs, for the web version. Both must match `src-tauri/tests/golden.json` (ts-fsrs results, `scripts/fsrs-golden.mjs`; `srs-web.test.ts` and `cargo test`). Optimize (Settings > FSRS) is Windows-only.
- `src-tauri/src/anki.rs` reads `.apkg`/`.colpkg`; `src/anki.ts` converts. Anki's code is AGPL: never copy it.
- `src-tauri/tauri.conf.json` - app CSP (keep `ipc:` in connect-src), NSIS bundle. App data: WebView2 profile of `app.margin.desktop`.
- `src/ai.ts` - card generation (API key, or the Claude plan through Rust). `desktop` is the Rust bridge, `undefined` outside Tauri: the web version uses an API key only; Anki import, Optimize and Review's box screenshot are Windows-only. `src/ask.ts` - `claude()`: one question with one PNG; `ask()` for Review's Ask Claude.
- `src/srs.ts` - scheduling through `native` (Rust or srs-web; a stand-in in unit tests), Anki-style daily queue. `rate`/`preview` are async.
- `src/engine.ts` - template engine: math.js vars, constraints, `{{expr}}` interpolation, LaTeX. `checkTemplate` validates over many seeds.
- `src/seed.ts` - starter decks (tested in `engine.test.ts`). `src/search.ts` - Anki search syntax. `src/stats.ts` - Stats numbers.
- All card edits go through `change()` in `App.tsx` so Ctrl+Z can undo them (not on the Notes page: it has its own undo).
- `src/themes.ts` + `views/Themes.tsx` - full-app themes (`look: "recall"` is the built-in look; the id stays for old backups). Coding cards: `judge.ts` in `runner.worker.ts`; `lib.rs` gives only that file `unsafe-eval`.
- `public/` - PWA manifest, `sw.js` (web only; network first; bump `CACHE` when files change), icons (`scripts/icons.ps1`), `vendor/` PDF.js 6.5.438 legacy build (vendored on purpose: older iPad Safari, no eval under the app CSP).
- `docs/` - Recall's roadmap and feature specs (history).

## Conventions
- No CSS framework; tokens in `src/styles.css`, notes styles in `src/notes/notes.css` (paper stays white in every theme). Icons hand-drawn in `src/icons.tsx`. No emoji anywhere.
- Minimal, short UI words.
- Logo path: `LOGO_PATH` in `icons.tsx`, `index.html` favicon, `build/icon.svg`, `scripts/icons.ps1` (draws `build/icon.png` and the web icons). App icons: `npx tauri icon build/icon.png -o src-tauri/icons`, then delete the android/ios folders.
- Overlays portal to `document.body` (the animated page wrapper traps `position: fixed`).
- Seed strings: plain JSON-style strings with `\\` for LaTeX; no template literals.
- No `crypto.randomUUID()` (needs https; phones on the LAN don't have it: use `uid()`). No `window.prompt`: use the notes' own name dialog.
- Never log what the user wrote, selected or typed.
