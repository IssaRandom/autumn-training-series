---
name: coaching-recap
description: Turn coaching summary notes (pasted text, .txt or .md, voice-note summaries, a photo of an old recap) into Beyond the Shift coaching recaps, and add them (with that day's photos) to the password-locked Camp Reports section on the camp's own page (/camps/<camp>/#camp-reports), one entry per date. Also makes a standalone share PNG. Use whenever James asks for a camp/day recap, key learning sheet, session summary, "add today's notes/photos to the camp page", "Camp Reports", "Camp Reports", or "do this like the Day 1 one", even if he only pastes notes or drops a zip of photos. Cheap by design: write one small .md, run one script.
---

# Coaching recap (token-cheap)

Never hand-write HTML. The job is: **notes → `recaps/<camp-slug>/YYYY-MM-DD.md` (+ photos in `YYYY-MM-DD/`) → one script**.

## Add a date to a camp's Camp Reports (the usual job)
1. Camp slug = folder name under `autumn-training-series/camps/` (e.g. `christmas-camp-2026`).
2. Entries are by DATE, not day number (James, 20 Dec). A date can have a written report, photos, or both:
   - `recaps/<slug>/2026-12-20.md` (optional), format:
     ```
     # Camp Report
     ## Card title            (numbered automatically)
     > Small subtitle          (optional)
     - Bullet. **Bold lead:** allowed.
     ```
     Keep the coaches' wording; tidy grammar only. 6–12 cards reads best. Never call it "Key learning" or "Daily".
   - `recaps/<slug>/2026-12-20/` photos (optional): unzip into a scratch folder first, copy images in. Filename order = fan/story order. Name the day's best wide shot `hero.jpg` (or hero-anything): it sits big behind the photo fan and is the card cover and highlight circle, and is left out of the fan. No hero file → the first photo is used. The script resizes them and strips EXIF. One contact sheet at most. WhatsApp file names carry the date they were SENT, which may be the day after they were taken: ask if unsure.
3. Run `python tools/recap/camp_notes.py <slug>` → `camps/<slug>/report/` (data.json + sealed photos) and `camps/report.css`. The page itself doesn't change; cards are labelled by date ("Sat 19 Dec").
4. Refresh the link-preview card: `python tools/og-cards.py <slug>` (latest two report cards in holo foil over the camp photo, public counts only, never camp photos).
5. Check once on the preview: camp page → password → the date card opens.

**New camp:** create `recaps/<slug>/password.txt` (one line), run camp_notes.py, then add the blocks to the camp page: `tools/camp-pages.py` adds them when `report/data.json` exists, but running it rewrites every camp page and drops the SEO blocks (re-run tools/seo-head.py after), and it skips camps that have ended; for one page, copy REPORT_HEAD/REPORT_CTA/REPORT_SEC/REPORT_JS from camp-pages.py into it by hand. Put the same password in the Camps tab `notes_password` column so booked parents who are signed in skip the password.

**How it works:** `camps/report.js` (hand-written, shared) shows a white "Camp Reports" button first in the hero and the section under the at-a-glance strip: Instagram-style highlight circles per date (tap-through story viewer), holographic-foil 3D tilt date cards that sway on their own and zoom open (photo card fan + report cards), a simple password box with a padlock button (click or Enter; shake on error; padlock opens green and the blurred cards clear), and "Who's on the camp (under What to expect, faces with spring-out tooltip cards in the booking page's style, mystery sailors keep the gold foil and rotating "Could be…" names)" (whoIsGoing, signed-in parents only). It unlocks by password (remembered on that device) or Apps Script `campNotes` for a signed-in parent with a booking on that camp, or a coach listed in Settings `notify_emails`. On localhost the booking system is the mock (any sign-in there has no real booking).

`recaps/` is gitignored (notes, photos, password stay on this PC). Only `camps/<slug>/report/` is committed, and it is AES-GCM encrypted: the repo is public, so never put notes, photos or the password anywhere else. Pushing a branch deploys it (Cloudflare), so ask before pushing.

## Standalone share image
`python tools/recap/recap.py recaps/<slug>/YYYY-MM-DD.md` → `.html` + `.png` (1080 wide, for WhatsApp). `--nopng` skips the image.

## Pictures: only when James describes one
Text only by default. If asked, add ONE line inside that card:
- `[steps focus=1-2 label=Current focus low=Lower pressure high=Higher pressure] Test | Learn | Develop | Automatic`
- `[tiles] Kinetics | Main sheet | Rudder | Controls | Timing`
- `[split] Wide rabbit: Other boats 30, Technique 70 ; Narrow rabbit: Other boats 65, Technique 35` (names show in one colour key under the bars, never inside them)
- `[img alt=...] 2026-12-20/sketch-modes.png` James's own drawing, embedded in the sealed report. When he sends a sketch, crop it (keep his headings) rather than redrawing (20 Dec); typed additions in his style: Segoe Print Bold, red (205,32,38).
- `[modes]` James's moding-angles sketch (High blue / VMG dashed / Low red); `[course]` his race-course mode guide (mark, chop/flat, gate, start); `[load]` flick vs press deck-pressure graphs. Fixed drawings, no arguments (20 Dec).
A new kind of picture: add it to `FIGS` in `recap.py` + CSS in `recap.css` once, then list it here.

Files: `tools/recap/recap.py` (parser, cards, PNG), `camp_notes.py` (sealed report data), `recap.css` (cards; scoped under `.rc` on the site), `report.css` (Camp Reports styles source; both are built into `camps/report.css`), `autumn-training-series/camps/report.js` (behaviour).
Worked example: `recaps/christmas-camp-2026/2026-12-19.md` (uses all three pictures).

Rules from James (20 Dec): no description line under the heading; no white gap under the hero (the at-a-glance row turns navy); nothing may widen the page (the photo fan is clipped by `.dr-fanwrap`); photos stay under the opened day's sticky header; day cards idle-sway and shimmer; no logo on recaps; the photo fan slides with the mouse (slideFan in report.js) so the end photos can be reached, and springs back to the centre when the mouse leaves the photo band. On phones it is laid out wide and takes sideways swipes (with fling). Locked: cards stay clear with a padlock chip; tapping a card or circle pops up the password box (plain text field, 17px); unlocking ripples rings out from the padlock and washes the reports in from there. Stories zoom out of the circle or photo tapped and back into it. Close buttons are liquid glass. Highlight circles: turning holographic ring + foil. Camp hero pill hidden (camps.css). (James, 20 Dec)
Until branch `daily-report-1220` is merged, build in the worktree `C:/Users/James/Documents/BTS Website/bts-daily-report` (its `recaps/` is a link to the main checkout's private `recaps/`), preview with launch config `daily-report` (port 8771).
