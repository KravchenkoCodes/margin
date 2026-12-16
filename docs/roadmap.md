# Recall roadmap (2026-12-08)

Goal: the student tool for notes and good flashcards, synced across Windows, macOS, Linux, Android and iOS.
Free or very cheap: users can bring their own sync server and AI key. A hosted API may come later.

## 1. Publishable desktop app
- Images and audio on cards (Anki import currently shows `[image]` / `[audio]`).
- Pick a licence (MIT: anyone may reuse, even closed. AGPL: copies must stay open).
- Third-party licence notices inside the app (MIT, Apache-2.0, BSD-3 dependencies).
- Check the name "Recall" (Microsoft and others already use it).
- Claude plan login: ask Anthropic, or ship public builds with API key only (see below).
- macOS and Linux builds. Code signing.

## 1b. Computer science cards
- Done: JavaScript coding cards with tests (LeetCode-style statement, example, constraints, starter code).
- Next: Python via Pyodide (vet it), Claude generates coding cards, custom test input, a code editor with highlighting.

## 2. Notes
Typed notes linked to cards first, then handwriting (`next-features.md`).

## 3. Sync
- Change the data model first: per-card "updated" time and deletion records, so two devices can merge.
- Then one backend the user owns (a synced folder or WebDAV) before any hosted service.

## 4. Mobile
- Wrap the same React app (Tauri 2 or Capacitor; decide with a small trial).
- `window.desktop` is assumed to exist since the web version was removed: mobile needs its own bridge.
- Store costs: Apple Developer is yearly and builds need a Mac; Google Play is a one-off fee.

## Legal notes (checked 2026-12-08, not legal advice)
- FSRS comes from the Open Spaced Repetition project, not Anki. The `fsrs` Rust crate is BSD-3-Clause (keep its notice in the licence file); the old `ts-fsrs` was MIT. No patent found.
- Anki's code is AGPL: never copy it. "Anki" is a trademark: fine to say "imports Anki decks", not in the app name.
- No AnkiWeb sync: its terms bar third-party clients.
- Anthropic restricts third-party apps from using Claude subscription logins:
  https://code.claude.com/docs/en/legal-and-compliance
