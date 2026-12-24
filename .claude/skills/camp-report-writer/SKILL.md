---
name: camp-report-writer
description: Write a Beyond the Shift Camp Report from a coaching debrief transcript (raw speech-to-text, full of misheard sailing words) or an AI summary of one (which must be de-AI'd). Two stages, each shown to James — first a clean summary in the house style, then the report in the coaching-recap .md format with tables, numbered steps, do/don't lists and style boxes (tip, why, watch out, try this, kit check, quote, Q&A). Uses a sailing glossary to repair terms like "by the lead" → by the lee, "main cheese" → mainsheet, "mask" → mast. Use whenever James pastes a debrief transcript, a Plaud/Otter/Meet/ChatGPT summary of a session, or asks to "write today's camp report", "turn this transcript into the report", "write up the debrief", even if he only pastes the text with a date. Publishing on the camp page is the coaching-recap skill's job.
---

# Camp report writer

**Input:** a raw transcript, or an AI summary of one, plus the date and camp. **Output, in two stages:**
1. `recaps/<camp-slug>/YYYY-MM-DD.summary.md`: a clean summary in our style. Show it to James. Stop for his corrections unless he said to go straight through.
2. `recaps/<camp-slug>/YYYY-MM-DD.md`: the Camp Report in the coaching-recap format. Then publish it with the **coaching-recap** skill (`camp_notes.py`, preview, og card).

`recaps/` is gitignored and stays on this PC. Only `YYYY-MM-DD.md` (exact name) gets published, sealed. `.summary.md` and `.transcript.txt` files sit next to it and are never published.

## Stage 0: read it all first
- Read the whole transcript before you write anything. Work out its parts: the group debrief, video review, pair work ("tell your partner…"), one-to-one chat, logistics, and noise after the debrief.
- Repair terms with [glossary.md](glossary.md). Predict the sailing word from the sentence, never find-and-replace. If a repair changes the coaching meaning and you're unsure, write `[unclear: maybe X]` in the summary and list it for James at the end. Add confirmed new mishearings to the glossary.
- Coaches use questions ("Are you coming in fast or slow?" → "Slow."). The answer the coach confirms is the teaching point. A sailor's wrong answer that gets corrected is a good **watch out** or **Q&A**.
- Keep the cause → effect → what to do. That reasoning is the value ("easier to bear away fast, because speed isn't the same as load").
- Don't add advice that wasn't said. Don't fix numbers you think are wrong: flag them.

## Who's speaking
Debriefs have several coaches (James, Kai, sometimes a guest). Transcripts don't label speakers, and a name said aloud is often someone being talked about. **Don't attribute points to a named coach** unless James confirms. Write "we" or "the coaches".

## Privacy: no sailors' names
The sailors are minors and the repo is public (the report is encrypted, but parents share screens). **No sailor names in the summary's report-ready parts or in the report.** "One sailor's boom got stuck…" is fine. Funny stories go in without the name, or not at all if they'd embarrass someone.

## De-AI an AI summary
AI summaries (Plaud, Otter, ChatGPT, Gemini) come with tells. Strip them before anything else:
- No "Key takeaways", "In summary", "Overall, the session…", "This session focused on…", "It's important to note", "Additionally", "Furthermore", "delve", "crucial", "robust", "leverage", "enhance", "dynamic", "navigate the challenges".
- No groups of three padded to sound complete. No empty words (comprehensive, valuable, insightful).
- No "Speaker 1 / Speaker 2". No headings that only repeat the next sentence.
- Don't turn a coach's plain sentence into corporate English. Our version is shorter and sounds like a coach on the slipway.
- Check every technical claim against what was said. AI summaries invent confident details: if it isn't in the transcript, it goes or gets flagged.

## House style (from the Advice articles and James's reports)
- British English, no serial comma, "gybe" not "jibe", "ILCA 6" not "ILCA6", knots as "kn" in tables and "knots" in sentences.
- Talk to the sailor: "you", "your boat". Short sentences. Plain words a 14-year-old and their parent both follow.
- Lead with the action, then the reason: "Hold the mainsheet, not the tiller. The extension rips out of the UJ."
- Bold the term being taught at the start of a line: **By the lee** = ….
- Keep coach phrases that stick ("point and shoot", "commit to it") in their words.
- Card subtitles are short phrases, not sentences. No eyebrows, no hype, no emoji.

## Stage 1: the summary (`YYYY-MM-DD.summary.md`)
Plain markdown, for James to read and correct:
```
# Summary: <camp>, <Day N>, <Day d Mon>
Conditions: <wind, sea, tide, venue> (only what was said)
Format: <debrief / video / pair work>

## <Topic> 
- points, in order taught, cause → effect → do this
...
## Not for the report
- logistics, one-to-ones, jokes, names
## Check with James
- [unclear] items, speaker questions, numbers to confirm
```

## Stage 2: the report (`YYYY-MM-DD.md`)
Header lines:
```
# Camp Report
sub: Christmas Training Camp | 19–23 December 2026
cond: Strong, gusty breeze | Poole Harbour | Tide dropping     (optional, one line, from what was said)
```
Then cards (`## Title`, `> subtitle`). **6–12 cards.** One topic per card. Order: what happened on the course, then technique, then safety/kit, then one closing message.

**Pick the block that fits the content** (full syntax in `tools/recap/recap.py`'s docstring):

| Content | Block |
|---|---|
| A comparison (angle A vs B, light vs strong wind, option 1 vs 2) | table: `\| Head \| Head \|`, `\|---\|---\|`, rows. Put the card on `## Title {wide}` if the table has 3+ columns. |
| A sequence (what to do when you capsize, how to free a stuck mast) | numbered steps `1. ` |
| Right vs wrong habits | `+ do this` / `x don't do this` |
| Several cards that belong together (e.g. capsize, righting, stuck in the mud) | group band: `== Survival \| When it goes wrong` before the first card, `==` alone after the last (James, 21 Dec). See Layout rules. |
| The one tip that matters most in a card | `::: tip` box |
| The reason behind it (physics, forces, apparent wind) | `::: why` box |
| The common mistake / danger | `::: watch` box |
| A drill or thing to try next session | `::: try` box |
| Kit that must be on the boat | `::: kit` box with `- ` lines (drawn as tick boxes) |
| A line worth quoting (no sailor names) | `::: quote` box, last line `-- The coaches` |
| A coach's question that taught the point | `::: qa` box with `Q:` / `A:` lines |
| A small heading inside a long card | `### Heading` |

Every box closes with a line of `:::`. Use **at most two boxes per card**, and not in every card: plain bullets are still the backbone. Mix the blocks across the report so it doesn't look like one template repeated.

**Pictures: almost never.** Only add a figure (`[split]`, `[steps]`, `[tiles]`, `[img]`) when the transcript makes it obvious what it would show (James drew it on the board, or the coaches described a clear diagram), and say what you added. Otherwise write it as a table or list. If a picture would really help but you'd be guessing, put a line in **Check with James** describing it, so he can draw it (his sketches get cropped into `[img]`, never redrawn).

## Layout rules (James, 22 Dec: spacing must be uniform on every report)
The script does the spacing. You choose the grouping and keep neighbouring cards close in length.
- **One gap everywhere.** Rows, columns, stacks and group frames all use `--gap` in `recap.css` (18px, 14px on phones). Never add a margin to a card, and never fix a gap for one report by hand: fix `recap.py` or `recap.css` so every report gets it.
- **No holes.** `rows()` in `recap.py` puts cards in two columns in reading order (1 | 2, or 1 | 2 over 3) with the closest heights, and lines up their bottoms. Don't go back to CSS `columns`: that caused the big gap under card 1 and the missing gap between 2 and 3.
- **Related cards share a frame** (proximity). If a card only makes sense after the one before it ("When to use it" after "Windward heel"), put them in a group: `== Title | subtitle` … `==`. Groups of 2 to 4 cards, at most two groups per report, or nothing stands out.
- **Wide cards need a partner above.** `{wide}` is only for tables with 3+ columns. Put an even number of similar-length cards before it, in the same group if related.
- **Balance side-by-side cards by editing, not padding.** If one is much longer, move a box to the card it fits best, turn a box into a bullet or split the card. Never add filler words.
- **Reading order is the number order**, left then right, and the same order on a phone.
- **Check it by measuring:** `python tools/recap/check_layout.py recaps/<slug>/YYYY-MM-DD.md` after `camp_notes.py` (it measures the share page and the camp page, desktop and phone; `--shots` saves pictures). It must say OK: one gap size, nothing off the side, no card with more than 120px empty at the bottom. Then look at the picture once.

## Checks before showing James
- Every sailing term spelled right (glossary), "gybe", "by the lee", "mainsheet", "daggerboard", "layline" as one word.
- No sailor names, no named coach attributions unless confirmed.
- Nothing in the report that wasn't said. Every flagged item is listed for James.
- Blocks vary; no card is a wall of boxes; tables have short cells.
- Run `python tools/recap/recap.py recaps/<slug>/YYYY-MM-DD.md --nopng` and then `check_layout.py` (Layout rules above), and look at the `.html` once (desktop and 375px) before publishing.

Worked example: `recaps/christmas-camp-2026/2026-12-21.summary.md` → `2026-12-21.md` (windy day: by the lee, capsize recovery, stuck mast, kit check).
