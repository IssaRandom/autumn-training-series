# Scroll usability audit — long pages

_3 Dec 2026. Audited the working copy on localhost (branch og-cards-1201, including uncommitted work), not the live site._

**Pages:** New to ILCAs, Guide to Volos, Road to Volos, Commonwealth Youth Games, Weymouth venue guide and the Volos package page.

**Sizes:** a phone (390 × 844, touch) and a desktop (1280 × 800).

**Scripts** (in `tools/scroll-audit/`; run them against `python -m http.server 8765 --directory autumn-training-series`):

| Script | What it does |
|---|---|
| `scrollprobe.py` + `analyse.py` | Scrolls each page down and back up in 150px steps. At each step it checks every line of text: is it on screen, faded, or covered by something painted on top? It also records how much of the screen the bars and pinned panels cover, page-height jumps, scroll hijacking, sideways overflow and long stretches where no new text appears. |
| `barprobe.py` | Simulates the iPhone address bar shrinking (the page scripts see a shorter screen and get a `resize` event; the CSS screen units stay fixed, as on a real iPhone). Safari has no scroll anchoring, so anchoring is switched off for this test. |
| `pins.py` | Measures the two sideways scroll-pins: how far you scroll per card, and how often a whole card is on screen. |

**Screenshots:** `tools/scroll-audit/shots-1203/phone-worst-spots.png`.

## Fixed 3 Dec (same evening, not committed; assets `?v=20261203s`)

| # | What changed | Result |
|---|---|---|
| 1 | `article.js` gained `stableVh()` (a hidden `100svh` box, shared as `window.btsStableVh`). The boatwork pin and the Volos entry road size themselves from it instead of `innerHeight`. | iPhone address-bar test: text moves **0px** at every depth on all six pages (was 368 / 320px). |
| 2 | `volos-guide.css` line 7: `p:not([class=""])` → `p` (the rest of the rule is unchanged), so a paragraph keeps the 16px/24px it first shows in every state. | The openness section no longer grows when you read it (was +518px). |
| 3 | Boatwork: cards dwell in the centre (smootherstep, as on the Volos road), and phone cards are 80% of the screen width (was 84%). | A whole card is on a phone screen **54%** of the time (was 18%). Desktop is unchanged (100%). |
| 4 | **Not done.** Another session is redesigning the heat scene (its padding changed while I worked). | Leave it to that session. |
| 5, 6 | **Not done.** Weymouth map and Road to Volos chart. They need the slim-strip design change, which needs your OK. | |

**Re-run after the fixes:** the phone probes of New to ILCAs and the Volos guide show no height jumps, no scroll hijacking and nothing unreadable. Desktop New to ILCAs is unchanged. The desktop Volos guide run hit the 10-minute time limit, so it was not re-checked. Nothing has been tested on a real iPhone yet.

## The short version

With a slow, steady scroll, every line on every page can be read at some point. Nothing is permanently hidden.

What makes reading "impossible" is how the pages behave **on a phone while you scroll**:

1. **The text jumps hundreds of pixels on its own.** On iPhone this happens whenever the address bar hides or comes back. On the Volos guide it also happens when the openness paragraphs light up.
2. **On New to ILCAs, the sideways "boatwork" cards are almost never fully on screen.**
3. **Some pinned panels cover half the screen or more** (the heat scene covers all of it), so the text is squeezed into a small strip or scrolls behind them.

Desktop is largely fine. The problems are almost all on the phone.

| Page (phone) | Length | Text jumps (iPhone bar) | Worst pinned cover | Verdict |
|---|---|---|---|---|
| Guide to Volos | 55 screens | **320px**, everywhere below the entry road | 93% (heat scene), 89% (road) | Worst |
| New to ILCAs | 46 screens | **368px**, everywhere below the boatwork timeline | 92% (boatwork) | Bad |
| Weymouth | 19 screens | none | **54%** (Beds/food map) | Poor in one section |
| Road to Volos | 19 screens | none | **38%** (year chart) | Tight in one section |
| Volos package | 24 screens | none | 20% (header, contents bar, Book bar) | OK |
| Commonwealth Youth Games | 18 screens | none | 13% | Good (use as the model) |

## P0: fix first (these make the page unreadable)

### 1. iPhone address bar makes the article jump 320–370px (New to ILCAs, Guide to Volos)

**What happens:** on an iPhone, the address bar shrinks as soon as you scroll down and comes back when you scroll up or reach the end. Each time, the screen height changes by about 80px and the browser fires `resize`.

**Why the page jumps:** two pins set their own height from `innerHeight`:

- the boatwork timeline in `advice/article.js` `layoutHz` (`--hz-h = vh + (n-1)·vh·0.6`);
- the Volos entry road in `volos-guide.js` `layout` (`height = vh + (N-1)·vh·0.5`).

When the screen height changes by 80px, each pin's height changes by roughly five times that. Safari has no scroll anchoring, so everything after the pin moves:

- **New to ILCAs:** 368px at every depth from "Boats, Equipment" to the end (6 of 9 test depths).
- **Guide to Volos:** 320px at every depth from Qualification to the end (8 of 9 test depths).

The other four pages: 0px.

**Fix:** work out these heights once from a stable screen height, such as a hidden `100svh` element measured at load, the same unit the sticky pins already use. On `resize`, re-lay out only when the **width** changes (a turn to landscape), not when only the height changes. Small change in two functions.

### 2. Volos guide: the openness paragraphs grow ~250px each while you read them

**Where:** "Event Support", the openness dial (`.vg-spec__text`).

**What happens:** the probe saw the page grow +284px and then +234px mid-scroll; `.vg-spec__text` goes from 2040px to 2558px.

**Root cause:** a selector bug in `volos-guide.css` line 7:

- `.vg-page .g-sec [class^="vg-"] p:not([class=""])` is meant to shrink small labels.
- It also matches the openness paragraphs, which have no class attribute, so they start at **16px / 24px**.
- When the JS lights a paragraph and then unlights it, the paragraph is left with an empty `class=""`. The rule stops matching, and the paragraph switches to the line-8 body style, **17px / 1.7**.
- Each paragraph reflows about 250px taller under the reader's eyes.

**Fix:** a one-word change: `p[class]:not([class=""])`, or exclude `.vg-spec__text p`. Afterwards, check the other JS-lit lists on the page (eligibility, checklist) for the same thing.

### 3. New to ILCAs boatwork timeline on phones: a whole card is on screen only 18% of the time

**How it works now:**

- The cards are 84% of the screen wide.
- They slide sideways in direct proportion to your vertical scroll (no pause at each card), and each card takes 506px of scroll.
- A card is fully on screen only when it is within about 30px of the centre.
- For the other 82% of that stretch, the card you're reading is part-way off the edge (the probe counted 419 line-readings cut off at the side).
- One ordinary flick on an iPhone travels 2,000–4,000px, so it skips 4–8 of the 7 cards.

**For comparison:** the Volos entry road pauses each date in the centre (`smooth()`), so a whole card is on screen 61% of the time. On desktop, both pins are fine (100%).

**Fix options (smallest first):**

- (a) Give the boatwork pin the same pause at each card as the road, and narrow the cards to about 78% so there's margin.
- (b) Also cut the scroll per card to about 0.45 of a screen.
- (c) On phones, drop the pin and show a plain vertical list of cards with the blueprint above it (the reduced-motion version already exists).

## P1: next

### 4. Volos heat scene: about 2 screens of scroll with nothing to read (phone), and the card slides under the contents bar

`.vg-heat__body` has 80svh of padding above the text and 120svh below it on phones (96 and 128 on desktop). The probe found 1.2–1.3 screens where no new text appears (`Travel Logistics`). The pinned sky covers 91–93% of the screen. When the card leaves, its last lines scroll behind the contents bar (screenshot).

**Fix:** cut the padding to about 30svh above and 50svh below, so the scene still plays but costs about half a screen.

### 5. Weymouth "Beds, food and the best seat in the house": the pinned map covers 54% of the phone screen

The contents bar, the Stay/Eat/Coffee/Watch/Work chips and the map are all stuck. The text you're reading gets the lower 40% of the screen. The line just above slides behind the chips (screenshot). The launch plan (`figure.pw-stage`) does the same, to a lesser degree, in "Launching and ashore".

**Fix:** use the pattern you approved for the training chart. Show the full map once in the page; while reading, pin only a slim strip (the chips plus a small map of about 20svh), or don't pin the map on phones at all.

### 6. Road to Volos "The programme": the pinned year chart covers 38% of the phone screen, plus the header on scroll-up

`div.rv-stage` (the Feb→Aug chart) stays stuck while the stop cards scroll under it. The probe found 490 covered line-readings in this one section.

**Fix:** the same pattern as New to ILCAs. Show the full chart once; pin only a one-row strip that rolls to the current stop.

## P2: watch / polish

- **Long pinned stretches on phones:**
  - boatwork: 3.6 screens;
  - Volos entry road: 3.0 screens;
  - Volos hero: 145svh;
  - heat scene: about 2 screens.

  The Volos guide spends about 9 of its 55 screens pinned. Each pin is fine on its own, but together they make the page feel like it is fighting the thumb. Consider shortening the road (0.4 screens per date) and the hero hold.
- **Volos package page:** header + contents bar + bottom Book bar = 20% of the screen on scroll-up. Acceptable. Don't add more.
- **Rig walk (New to ILCAs):** the stage covers the top ~22% and the text below reads well. Leave as it is (as you asked).
- **Season strip (New to ILCAs):** the 43px strip works as designed. No problems found.
- **No sideways overflow on any page** at either size.

## What the probe can't tell you

- **The test browser:** it is headless Chromium pretending to be a phone, not real Safari. Item 1 copies Safari's behaviour (no scroll anchoring, `svh` fixed, `innerHeight` + `resize` changing) but should be confirmed on a real iPhone.
- **Momentum:** the probe scrolls in even steps, so it underestimates how far a real flick overshoots the pinned stages (item 3).
- **Feel:** judder, animation smoothness and tap targets during scroll weren't measured.

## Suggested order

1 → 2 → 3 (all small code changes, and they remove the "page jumps / can't read the card" problems), then 4, 5 and 6 (design changes reusing the strip pattern you approved). After each fix, re-run `scrollprobe.py`, `barprobe.py` and `pins.py`, then check on a real iPhone.
