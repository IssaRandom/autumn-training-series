---
name: coaching-recap
description: Turn coaching summary notes (pasted text, .txt or .md, voice-note summaries, a photo of an old recap) into Beyond the Shift coaching recaps, and add them (with that day's photos) to the password-locked Camp Reports section on the camp's own page (/camps/<camp>/#camp-reports), one entry per date. Also makes a standalone share PNG. Use whenever James asks for a camp/day recap, key learning sheet, session summary, "add today's notes/photos to the camp page", "Camp Reports", "Camp Reports", or "do this like the Day 1 one", even if he only pastes notes or drops a zip of photos. Cheap by design: write one small .md, run one script.
---

# Coaching recap (token-cheap)

Never hand-write HTML. The job is: **notes → `recaps/<camp-slug>/YYYY-MM-DD.md` (+ photos in `YYYY-MM-DD/`) → one script**.

**Starting from a transcript or an AI summary?** Use the **camp-report-writer** skill first (glossary repair, de-AI, summary for James, then the `.md` with tables and style boxes). This skill publishes the result.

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
     Also: `cond:` header line (conditions | venue | tide), `## Title {wide}` cards, tables, `1.` steps, `+`/`x` do/don't lines, `### ` subheadings and `::: tip|why|watch|try|kit|quote|qa` boxes (21 Dec; syntax in recap.py's docstring, when to use which in camp-report-writer).
   - `recaps/<slug>/2026-12-20/` photos (optional): unzip into a scratch folder first, copy images in. Filename order = fan/story order. Name the day's best wide shot `hero.jpg` (or hero-anything): it sits big behind the photo fan and is the card cover and highlight circle, and is left out of the fan. No hero file → the first photo is used. The script resizes them and strips EXIF. One contact sheet at most. WhatsApp file names carry the date they were SENT, which may be the day after they were taken: ask if unsure.
3. Run `python tools/recap/camp_notes.py <slug>` → `camps/<slug>/report/` (data.json + sealed photos) and `camps/report.css`. The page itself doesn't change; cards are labelled by date ("Sat 19 Dec").
4. The link-preview card refreshes AUTOMATICALLY at the end of every camp_notes.py run (James, 21 Dec: every update must update the card), as do share PNGs older than their notes. By hand: `python tools/og-cards.py <slug>` (latest two report cards in holo foil over the camp photo, public counts only, never camp photos).
5. Check once on the preview: camp page → password → the date card opens.

**Who's on the camp is on EVERY camp page** (James, 21 Dec: he liked it on the Christmas page and wants it on all camps, and on every future one). `tools/camp-pages.py` always adds REPORT_WHO (with `data-camp`), report.css, config.js, api.js and report.js; `report.js` fills the faces even when the page has no Camp Reports section. A camp missing from the Camps tab shows "No one has booked online yet." The hand-built Volos package page doesn't have it.

**Regenerating camp pages** (new camp, or after editing camp-pages.py) always runs as a set, or the menu and cache stamps go backwards: `python tools/camp-pages.py` → `python tools/seo-head.py` → `python tools/nav.py` → `python tools/beta-bust.py`. Then check `git diff` shows only the intended blocks plus `?v=` stamps. camp-pages.py skips camps that have ended.

**New camp with reports:** create `recaps/<slug>/password.txt` (one line), run camp_notes.py, then the regeneration set above (camp-pages.py adds the Camp Reports button and section once `report/data.json` exists). For one page by hand, copy REPORT_HEAD/REPORT_CTA/REPORT_SEC/REPORT_JS from camp-pages.py. Put the same password in the Camps tab `notes_password` column so booked parents who are signed in skip the password.

**How it works:** `camps/report.js` (hand-written, shared) shows a white "Camp Reports" button first in the hero and the section under the at-a-glance strip: Instagram-style highlight circles per date (tap-through story viewer), holographic-foil 3D tilt date cards that sway on their own and zoom open (photo card fan + report cards), a simple password box with a padlock button (click or Enter; shake on error; padlock opens green and the blurred cards clear), and "Who's on the camp (under What to expect, faces with spring-out tooltip cards in the booking page's style, mystery sailors keep the gold foil and rotating "Could be…" names)" (whoIsGoing, signed-in parents only). It unlocks by password (remembered on that device) or Apps Script `campNotes` for a signed-in parent with a booking on that camp, or a coach listed in Settings `notify_emails`. On localhost the booking system is the mock (any sign-in there has no real booking).

`recaps/` is gitignored (notes, photos, password stay on this PC). Only `camps/<slug>/report/` is committed, and it is AES-GCM encrypted: the repo is public, so never put notes, photos or the password anywhere else. Pushing a branch deploys it (Cloudflare), so ask before pushing.

## Public photos and the gallery (James, 24 Dec 2026)
- `recaps/<slug>/public.txt` present = that camp's PHOTOS are public: plain `p/<id>.jpg` files listed in data.json, on /gallery/, the homepage and camp-page photo wall, and the camp page without a password. Written reports stay sealed. No file = photos sealed as before.
- Before creating public.txt for a camp, ask James whether every family on it gave image consent on the medical form (the site promises it; the sheet's image_consent column is mostly blank).
- `recaps/<slug>/picks.txt`: about 20 best photos for the wall (`YYYY-MM-DD/<file>`; blank line = second row). They are also the double-size tiles in the gallery.
- camp_notes.py runs `tools/gallery.py` itself. Then the full set: camp-pages, seo-head, nav, beta-bust.
- Take a photo down: delete it from recaps/<slug>/<date>/ (and picks.txt), run the same set. It stays in the public repo's git history, so say so.
- Drive folders shared by link: embeddedfolderview?id=<folder> lists the files, drive.usercontent.google.com/download?id=<file> fetches originals.

## Save as PDF (James, 30 Dec 2026)
Every Camp Report and private sailor report has a "Save as PDF" button (small PDF circle beside Aa, named button at the end) with three versions: printer friendly, dyslexia mode, as on the website.
- Made on this PC by `tools/recap/report_pdfs.py <slug>`, look in `tools/recap/report-pdf.css`. `camp_notes.py` and `sailor_reports.py` run it themselves, so nothing extra to do; only changed reports are made again (`--all` forces every one).
- Commit `camps/<slug>/report/pdf/` and `camps/<slug>/sailors/pdf/` with their data.json: the ids inside must match. The files are sealed; each sailor's has its own random key (`recaps/<slug>/sailors/pdf-keys.json`, private, keep it).
- Readable copies to send by hand: `recaps/<slug>/pdf/` (never commit).
- Browser side: `camps/pdf.js`. iPhone opens the share sheet, everything else downloads. Changing buttons doesn't remake PDFs; changing `.rc` card styles does.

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

**Cache gotcha:** beta-bust stamps by date (`v=20261221`), so a second change the same day keeps the same stamp and your own browser shows the old report.css/js. Live is fine if the stamp changed since the last push; when testing locally, reload with the stylesheet swapped (`?nc=`) or bump the stamp by hand with a letter (`20261221b`).

**How we put it on the website (the manner James liked, 19–21 Dec):** the report lives ON the camp page, not a separate page; the hero's first button is Camp Reports with a mini fanned card stack; one date card per day; photos and reports are sealed (AES-GCM) because the repo is public; parents unlock with the camp password or by signing in on the page itself (never sent to /account/); coaches unlock by sign-in; build and preview in the worktree, show James, commit when he's happy, and **ask before pushing** (a pushed branch goes live). After pushing, **merge it to master the same day** by PR: the daily calendar job pushes master and takes any unmerged branch off the live site (this removed Camp Reports on 22 Dec 2026).

**Spacing (James, 22 Dec):** follow the Layout rules in camp-report-writer for every report, including ones made from pasted notes, and run `python tools/recap/check_layout.py <report>.html` before showing him.

Rules from James (20 Dec): no description line under the heading; no white gap under the hero (the at-a-glance row turns navy); nothing may widen the page (the photo fan is clipped by `.dr-fanwrap`); photos stay under the opened day's sticky header; day cards idle-sway and shimmer; no logo on recaps; the photo fan slides with the mouse (slideFan in report.js) so the end photos can be reached, and springs back to the centre when the mouse leaves the photo band. On phones it is laid out wide and takes sideways swipes (with fling). Locked: cards stay clear with a padlock chip; tapping a card or circle pops up the password box (plain text field, 17px); unlocking ripples rings out from the padlock and washes the reports in from there. Stories zoom out of the circle or photo tapped and back into it. Close buttons are liquid glass. Highlight circles: turning holographic ring + foil. Camp hero pill hidden (camps.css). (James, 20 Dec)
Until branch `daily-report-1220` is merged, build in the worktree `C:/Users/James/Documents/BTS Website/bts-daily-report` (its `recaps/` is a link to the main checkout's private `recaps/`), preview with launch config `daily-report` (port 8771).
