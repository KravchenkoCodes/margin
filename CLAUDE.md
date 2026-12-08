# Recall

Spaced repetition for STEM: each card is a question *generator* (random values + several "twists"), scheduled with FSRS-6.

## Run / build / test
- Desktop app only: there is no web version, so build and check every change in Electron.
- `npm ci`, then `npm run desktop` (build + Electron).
- `npm test` (vitest), `npm run build` (tsc + vite)
- Installer: `npm run dist:win` -> `release/Recall Setup x.y.z.exe`.
  - After `npm ci`, run `node node_modules/electron/install.js` (npm's allow-scripts blocks Electron's binary download).
  - NSIS fails on paths over 260 chars: if the project path is long, `subst R: <project>` and build from `R:\`.

## Structure
- `src/engine.ts` - template engine: math.js vars, constraints, `{{expr}}` interpolation, LaTeX formatting. `checkTemplate` validates over many seeds.
- `src/seed.ts` - starter decks. Every seed card is tested (instantiates + KaTeX parses) in `engine.test.ts`.
- `src/srs.ts` - ts-fsrs wrapper, Anki-style daily queue (per-deck limits, day start hour, bury, leeches, set due).
- `src/search.ts` - Anki search syntax for Browse and custom study. `src/stats.ts` - Stats screen numbers.
- All card edits go through `change()` in `App.tsx` so Ctrl+Z can undo them.
- `src/ai.ts` - Claude card generation (beta stream, structured output via zod, refusal fallback) with an API key; the plan route is `generateViaPlan`.
- `src/ask.ts` + `src/views/Ask.tsx` - Ask Claude (Q in Review): highlight or box -> explain, follow-ups, flashcards. Box capture is `app:capture`.
- `electron/claude-args.cjs` - CLI flags. Never add `--allowedTools Read`: it lets Claude read any file on the PC.
- `src/lectures.ts` - File System Access API folder watching.
- `electron/anki.cjs` reads `.apkg`/`.colpkg` (zip + SQLite, no dependencies); `src/anki.ts` turns it into cards. Anki's code is AGPL: never copy it.
- `src/db.ts` - IndexedDB key-value store. All data is local to the app.
- `electron/main.cjs` - desktop shell: serves `dist` on `app://recall/` (with CSP), and runs `claude -p` (Claude Code CLI, user's plan login, Read tool only, temp dir) for card generation. `preload.cjs` exposes `window.desktop`. Renderer side: `generateViaPlan`/`makeCards` in `ai.ts` (API key wins if set).
- `src/themes.ts` - full-app themes (presets, custom, JSON + Anki CSS import, contrast fixing); UI in `views/Themes.tsx`. A theme writes every colour token onto `<html>`; `look: "recall"` keeps the built-in accent + mode.
- Coding cards: `template.code` (fn, starter, JSON tests). `judge.ts` runs them, inside `runner.worker.ts` (no network/storage, 3 s limit) started by `views/CodePad.tsx`. `main.cjs` gives only the worker file a CSP with `unsafe-eval`; keep it that narrow.
- `src/views/*` - Decks, Review, Browse (+ CardDetail editor), Create, Stats, Settings.

Roadmap and publishing/legal notes: `docs/roadmap.md`.

## Conventions
- No CSS framework; tokens in `src/styles.css`. Icons are hand-drawn in `src/icons.tsx`.
- Design: quiet sidebar, rounded study surfaces, subtle borders, one theme accent.
- Themes: the app and Settings swatches share the `[data-theme]` accents in `styles.css`. Keep text at 4.5:1 in dark and light.
- Logo path lives in `icons.tsx`, `index.html` (favicon) and `build/icon.svg` (source of `icon.png`).
- Overlays must portal to `document.body` (the animated page wrapper traps `position: fixed`).
- Seed strings are plain JSON-style strings with `\\` for LaTeX backslashes; don't use template literals (`${{` breaks).
