# PROGRESS - Recall
Last updated: 2026-12-11

## Done
- Template engine (random values, constraints, variants/"twists", LaTeX output) + tests.
- FSRS-6 scheduling (ts-fsrs), daily new-card limit, learn-ahead.
- UI: Review (keyboard 1-4, Space, R), Cards library + editor with live preview, Create, Settings. Custom icons, motion transitions.
- 18 starter cards: Eng Maths, Physics & Circuits, Materials, CS.
- Card generation: Claude API (PDF/text), copy-prompt flow (removed 8 Dec), or **desktop app via Claude Code CLI = Claude plan, no API key**.
- Lecture folder watching (Chromium/Electron): lists PDFs, manual "Make cards", optional auto mode for new files only.
- Desktop app (Electron 45): `release/Recall Setup 0.1.0.exe` (unsigned). Tested: packaged app loads with CSP and no console errors, real plan generation from text and PDF (Haiku/Sonnet), cards persist across restarts.
- Production build tested against a mock Claude server too.
- Moved to `C:\Users\Andriy\dev\Recall` (copy; the old session folder is stale, don't edit it).
- **Ask Claude (7 Dec)**: Q or the card button; highlight text or drag a box; explanation on Sonnet/Haiku, follow-ups, flashcards approved before saving. Checked end to end in Electron with the plan login; installer rebuilt; 42 tests pass.
- Security fix (7 Dec): `--allowedTools Read` let headless Claude read any file. Removed; PDF and image reading still work.

- **Redesign (7 Dec)**: new "R" logo + installer icon (`build/icon.png`), sharp ruled UI with fewer labels/helper text, 7 rainbow themes x dark/light/system, text size, serif, animations, keyboard hints. Added undo (U), streak, progress bar, 14-day chart.
- Fixed while testing: unsaved card edits lost on Esc; Cancel kept the edited title; bad backup could brick the app; import replaced data without asking; "new per day" box typed as "05"; blank deck name allowed; starter decks duplicated.
- Tested 7 Dec: ~100 browser checks (mock API), real plan ask (box) + generate in Electron with a throwaway profile; 47 unit tests; installer rebuilt.

- **8 Dec, Anki features + Mochi-style UI** (branch `claude/peaceful-kepler-790a04`, uncommitted): sidebar with deck tree; Anki deck list (New/Learn/Due) and subdecks (`A::B`); deck overview with rename/delete, per-deck limits + retention, custom study (raise limits, forgotten, ahead, new, cram by search). Review: bury `-`, suspend `@`, flags Ctrl+1-7, mark `*`, edit `E`, info `I`, set due Ctrl+Shift+D, forget Ctrl+Alt+N, delete Ctrl+Del, timer, Ctrl+Z undo for everything. Browse: Anki search syntax, filters sidebar, sortable table, bulk actions, tags. Stats: today, retention, counts, forecast, reviews, intervals, difficulty, year heatmap. Settings: reviews/day, learning/relearning steps, leeches, display order, max interval, fuzz, FSRS params, day start hour, learn-ahead.
- Checked 8 Dec: 55 tests, tsc clean; phone width (375 px) fixed and checked on every page; in browser: deck list, overview, study + rate + bury + undo, browse search, stats, settings, light/dark. No console errors.

- **8 Dec, desktop only** (branch `claude/kind-austin-e58016`): web version removed (dev server, browser fallbacks, copy-prompt flow, `.claude/launch.json`). 53 tests, tsc + build clean; installer rebuilt; packaged app opened all pages with no console errors.

- **8 Dec, Anki import** (Settings > Data): decks, subdecks, templates, cloze, tags, flags, suspended, scheduling, history; re-import adds only new cards. 58 tests; checked in Electron with a hand-made file in Anki's current format. Not tried with a real Anki export. Images/audio show as `[image]`/`[audio]`.
- Roadmap + publishing notes: `docs/roadmap.md`.

- **8 Dec, cloze reveal** (branch `claude/cranky-shamir-d8dcca`): Review fills the answer into the `[...]` blank instead of repeating the sentence below. 59 tests, build clean, checked in Electron. Installer rebuilt in this worktree's `release/`.

- **8 Dec, themes + coding + speed** (branch `claude/fervent-bhabha-8562a0`): card switch is a 90 ms fade (no exit animation), flat Obsidian-style UI (no shadows, flat nav). Full-app themes: 8 presets, make/edit/export your own, import `.json`, Anki card CSS (paste or `.css`) or an `.apkg`'s note styling. Coding deck: 7 LeetCode-style JS problems run against tests in a sandboxed worker (no network, 3 s limit). 81 tests; checked in Electron (themes, editor, Anki CSS paste, run/accept/timeout/sandbox).

- **11 Dec, Tauri + Rust FSRS** (branch `t3/rebuild-in-rust`, merged into `main` 11 Dec): Electron removed. Rust shell (Tauri 2) runs Claude CLI, Anki reading, screen capture, and all scheduling via the `fsrs` crate (matches ts-fsrs on 504 recorded steps). New Settings > FSRS > Optimize (trains params from your history). Installer 4.4 MB (was ~100 MB). Checked: 9 cargo + 78 vitest tests, build; in the app: every page, no console errors, rate/undo, Optimize, coding sandbox, Anki read, real Claude ask (box capture) + generate, release exe.

## In progress
- Nothing. Tauri rebuild committed and merged into `main` (11 Dec).

## Next steps
- Moving to the Tauri app: export a backup from the old Electron app (Settings > Data) and import it in the new one (storage location changed).
- Not yet checked in Tauri: links in cards opening in the browser, the lecture folder picker's native dialog, installing the NSIS installer.
- Existing users: the Coding deck appears via Settings' restore-starter-decks button.
- Coding: Python (Pyodide), Claude-made coding cards. Theme import not tried with a real Anki deck's CSS.
- Import a real Anki deck.
- Before publishing: see `docs/roadmap.md` section 1 (Claude plan login terms, licence notices, name).
- After 18 Dec: voice questions (offline Whisper; vet the package), then handwritten notes. Spec: `docs/next-features.md`.
- Ask Claude is only on the Review screen, not the Cards library.
- Make cards from a real lecture PDF with Opus.
- Folder picker in the desktop app: `showDirectoryPicker` exists but the native dialog + permission after restart are untested.
- Optional: auto-update, code signing (SmartScreen warning), numeric answer checking, code-split bundle.

## Open questions / decisions
- Data lives in the app's local IndexedDB . Use Settings > Export/Import to back it up. Cards made in the old browser version stay in that browser; recover them by running commit `f790f43` with `npm run dev` and exporting.
- Git set up 7 Dec (branch `main`, local only, no remote).
- Handwritten notes need a pen or touchscreen on the PC; confirm which app "Notes+" means.
