# PROGRESS - Margin
Last updated: 2026-12-16

## Done
- New project: Recall (decks, FSRS review, card maker, Anki import, themes, coding cards) + the notes app from Dynamic Island, in one app. Recall and Dynamic Island are untouched.
- Built on the Rust (Tauri 2) version of Recall, moved over on 16 Dec. That version had only survived in an orphaned worktree (`~/dev/_worktrees/recall/t3-...`, git link to a missing `C:\Users\Andriy\recall`); it is now saved as branch `tauri-rust` in `~/dev/Recall` (local, not pushed).
- Notes page (first in the sidebar): pen with pressure, eraser, text boxes with maths, undo/redo, PDF/image import, notebooks, backup/restore.
- Select part of a page (Box, Line, Page) -> Explain / Ask, Hint (3 levels), Solution, Quiz (same method, new numbers), Check a typed or handwritten answer.
- Answers show as a Card, On page, or Panel (Settings > Notes, or the notes menu).
- Scrolling (Settings > Notes, or the notes menu): Vertical, Horizontal, Page by page (swipe, wheel/trackpad, arrows, PageUp/PageDown; snaps one page at a time).
- Quizzes (Settings > Notes): Add to review (each quiz becomes a card in "From notes", rated by how it went, then Claude makes it a template with new numbers), Ask each time (Save card button), Keep separate (notes' own 1-3-7-16-35-80 day review).
- Windows app (Claude plan, no key; scheduling in Rust) and web app for iPad/phone (API key; scheduling with ts-fsrs, same results; installable PWA over https).
- Checked 16 Dec on the Electron base: browser (Demo mode) every notes feature, phone + desktop layouts; Electron: PDF import, real Claude-plan Explain, quiz, marking and card template.
- Checked 16 Dec on the Rust base: tsc + build clean; `npm test` = 88 vitest (incl. the web scheduler matching all 504 recorded ts-fsrs steps) + 9 cargo tests. Browser: notes, quiz -> card, Review rating, no console errors. App (debug exe over CDP): drawing, PDF import under the CSP, real Claude-plan Explain (4 s), quiz, marking, card rated in Rust and made a template, Review rating, Optimize shown, no console errors. Installer: `src-tauri/target/release/bundle/nsis/Margin_0.1.0_x64-setup.exe` (4.9 MB), built, not installed.
- This PC now has Rust (rustup, stable MSVC) and Visual Studio Build Tools 2026 (C++). The Build Tools installer asked for a restart to finish; building already works.

## In progress
- Nothing. Committed on `main` and pushed to https://github.com/KravchenkoCodes/margin (private). `git stash list` keeps the pre-move Electron version as a backup.

## Next steps
- Try it on a real iPad with an Apple Pencil (needs https hosting, see below).
- Hosting for the iPad (https) and notes synced across devices. Options: Vercel with a passcode, or GitHub Pages (needs the repo public or a paid plan).
- Dynamic Island: open Margin's notes in an island pane (WebView2).
- Install the built installer and use it day to day.

## Open questions / decisions
- Data is local per device (IndexedDB). Cards made in Recall are not here: export from Recall (Settings > Data) and import in Margin.
- In "Add to review" mode the notes' Review chip counts "From notes" cards due and opens that deck.
- Recall's `main` (and GitHub) still hold the Electron version; the Rust version is only on the local `tauri-rust` branch. Merge/push it in Recall when wanted.
