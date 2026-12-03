# Spot the Human

A p5.js exhibit game in 3 stages:

1. **Spot**: the visitor and an AI (COCO-SSD) judge 10 photos: is there a human?
2. **Become**: a webcam game where the visitor tries to stay in frame without the AI seeing them.
3. **Contribute**: captured photos go into an archive (IndexedDB).

## Run it

In the project folder:

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765 in Chrome (the webcam needs a real browser).

## Keys

| Key | What it does |
|---|---|
| Any key | Start |
| H / N | Human / No human (Spot) |
| `` ` `` (under Esc) | Designer mode: page menu |
| B (twice within 10 s) | Admin: save the empty-zone shot for Become |

---

# Change log (2026-12-02)

A PDF version is in [Spot-the-Human-changes-en.pdf](Spot-the-Human-changes-en.pdf).

## 1. Scoring (same rules for visitor and AI)

| | Before | After |
|---|---|---|
| Visitor | +100 / −50, plus a speed bonus | Right: +100 + speed bonus (up to +100). Wrong: −50 |
| AI | Different rule, so the two scores didn't line up | Same as the visitor: both use `scoreAnswer(right, ms)` |

- Speed bonus = `100 × max(0, 1 − time / 5 s)`: the faster, the higher.
- When both players are right, the only difference in points is speed. Equal answers no longer give unexplained different scores.

### The AI sees the same blurred photo

- Before, the AI looked at the sharp original. Now, like the visitor, it sees the photo go from blurred to clear over 5 seconds.
- The AI looks every 0.5 s (`AI_STEP_MS = 500`). It answers HUMAN at the first look with confidence ≥ 0.5. If it never gets there by the time the photo is clear, it answers NO HUMAN.
- AI time = the moment of the look it answered at + its real detection time, so its speed is a fair comparison.
- Screen and AI share one blur function (`drawBlurred` / `blurredCopy`). Results are cached and the model is warmed up on start.

## 2. Second game: Become (fool the AI)

- **Leaving the frame no longer counts as fooling the AI.** It's only "Fooled" when you're in the frame and the AI doesn't see you.
- **Better presence check** (covering your face with a tissue box used to count as "out of frame"):
  - Pose: 2 keypoints at confidence 0.3 are enough to count as someone there.
  - Empty-room check: the camera image is compared with a saved shot of the empty zone. If more than 12% of it changed, someone is there.
  - Admin key **B** (press twice within 10 s) saves the empty-zone shot.
- With nobody there, it shows "Nobody in frame" in grey.
- **Linked to Spot:** the result screen says "Next: be the human the AI misses." and leads to a Become intro screen.

## 3. New transition screens / countdowns

| Screen | Length | Content |
|---|---|---|
| Start → first photo | 5 s | Title "Is there a human in the photo?"; line "Photos start blurred. Can you spot the human faster than AI?"; countdown number in the centre; H / N keys below |
| Result → Become | 10 s | Title "Now be the human the AI misses."; 3 rules; colour legend; countdown; "You have 60 seconds." |

## 4. One colour system

| Colour | Meaning | Where |
|---|---|---|
| Green `rgb(47,227,140)` | Right / good | The player who answered right; "Fooled" in Become |
| Red `rgb(255,59,59)` | Wrong / bad | The player who answered wrong; "AI sees you" in Become; timer at ≤ 10 s |
| Amber `rgb(255,176,32)` | Unsure | "Unsure" in Become (confidence 0.3–0.7) |
| Grey | Nobody / loading | "Nobody in frame"; model loading |

The old blue was removed.

## 5. Visual hierarchy

**Start screen**
- Removed: labels that pulled attention (LOCKED IN, YOUR TURN), the all-visitors totals line, the scan line.
- Order: tagline "Spot the Human · You vs AI" → headline "Can you spot a human better than AI?" → subtitle → definition "Before you start: a human counts as a real body, or part of one, even hidden." → PRESS ANY KEY TO START (definition and start prompt swapped places).

**Question screen**
- The AI's status stays hidden until the visitor answers (the old "LOCKED IN" gave the answer away). While waiting it only says "Thinking...".
- H / N keys are hidden after answering.
- The reveal shows "Correct answer: …" and "AI confidence when it answered: …".

**Reveal list (one column per player)**
- Small labels removed; only the content stays: choice, time, points, speed bonus.
- The whole column is coloured by result: green if right, red if wrong.
- Even spacing on every line (3.4u), the same for right and wrong lists.

**Result screen**
- "You X : AI Y", with correct count and average time below.
- Photos grouped as Only you right / Only AI right / Same result.

**Become screen**
- Status heading at the top; timer "Time N" moved to the top-right corner (fixes the overlap with the title).
- Removed: the instruction line, the HUMANS DETECTED count, the scan line.
- Side panel: Human confidence (large %) and "AI thinks you are" (first row medium, the rest small).

## 6. Typography

- **Figtree** everywhere (replacing the old heading and mono fonts).
- Only **3 sizes × 2 weights**:

  | Size | Value | Used for |
  |---|---|---|
  | L | 4.4u | Titles, scores, countdown numbers |
  | M | 2.4u | Body text, keys, lists |
  | S | 1.6u | Notes, labels |

  Weights: Regular 400, Bold 600. Text colour in 3 opacity levels (100% / 75% / 55%). `u = min(width, height × 16/9) / 100`.
- Only PRESS ANY KEY TO START is all caps with letter spacing; everything else is sentence case ("1/3 Spot", "Photo 1/10", "Space", "Enter", "sec").
- Key boxes always use size M; Become key hints wrap instead of shrinking.

## 7. Designer mode (new)

| Key | What it does |
|---|---|
| `` ` `` (the key under Esc) | Open / close the page menu (17 pages) |
| ↑ ↓ + Enter in the menu | Jump to the chosen page (filled with mock data) |
| ← → | Previous / next page |
| Esc | Keep playing normally from the current page (doesn't go back to the start) |

- Timers are frozen in designer mode, so each page can be looked at slowly.
- Become can be forced into its 4 states: AI sees you, Unsure, Fooled, Nobody in frame (no camera needed).
- Mock data never goes into the totals or the photo archive.
- Small tag in the bottom-right: ``Designer n/17 · ` menu · Esc play from here``.

## 8. Other fixes

- **Browser cache:** `index.html` loads `sketch.js?v=<timestamp>` each time, so the latest version always runs.

## Known limits

- **Mannequins:** COCO-SSD is a fixed "person" detector with no prompt to change. It sees realistic mannequins as people. That's a limit of the model, not a bug in the code.
- **Webcam:** Become was only checked through designer mode's forced states. The real webcam needs a test in Chrome.
