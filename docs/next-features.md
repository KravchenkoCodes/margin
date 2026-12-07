# Recall: next features (spec, 2026-12-07)

Recall = Electron + React/TS desktop app; it already makes cards through Claude Code on the Pro plan.
Code: `C:\Users\Andriy\dev\Recall`. Feature 1 built 2026-12-07; 2 and 3 not started.

## 1. Ask Claude (like Dynamic Island's Alt+Q, then Alt+D)
- Highlight text on a card or note, or drag a box over it.
- Actions: **Explain**, **Ask** (follow-up question), **Make flashcards**.
- Text selection is sent as text. A box is captured with Electron `capturePage(rect)` to a temporary PNG that Claude reads, then deleted.
- Reuses the existing Claude Code runner (read-only).
- New cards are shown for review before they are saved.
- Check: a box over an equation card gives a correct explanation; "Make flashcards" adds only the accepted cards.

## 2. Voice questions
- Hold a key or mic button, speak, release. The text appears in the Ask box and can be edited before sending.
- Speech-to-text runs offline with Whisper, as in Dynamic Island. Electron's built-in browser speech recognition is not reliable.
- Needs one new package; vet it before installing.
- Check: a spoken question appears as text with Wi-Fi off.

## 3. Handwritten notes
Modelled on what Notes Plus advertises. Its internal architecture is not public.

- Data: Notebook > Page > Stroke (tool, colour, width, points with x, y, pressure).
- Strokes are stored as vectors, so zoom stays sharp. Autosave after each stroke.
- Input: Pointer Events on a canvas. Once a pen is detected, touch only scrolls (palm rejection).
- Ink: smoothed curves, width follows pressure.
- Version 1: pen, highlighter, stroke eraser, undo/redo, lined/grid/blank pages.
- The selection box from feature 1 also works on a page (explain my working, make cards from it).
- Later: zoomed close-up writing box, PDF annotation, shape snapping, handwriting search.
- Check: write, close, reopen, strokes are identical.

## Order
1, then 2, then 3.
