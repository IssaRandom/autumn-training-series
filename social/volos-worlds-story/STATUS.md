# Volos Worlds reel — status

_Last updated: 2026-11-30 (round 4: James APPROVED round 3; full 360p preview of the approved version; site dates committed eeef051)_

Skill: `~/.claude/skills/marketing-video/SKILL.md` (workflow, renderer, timing rules, James's preferences).

## Files
- `index.html` — the reel (1080x1920, one seekable timeline). `?t=30` freezes at 30 s, `?scene=4` starts a scene, H shows the clock.
- `tools/render.py` — `preview` (360p 15 fps), `final` (1080p 60 fps), `stills t1,t2`.
- `video/preview-360p-15fps.mp4` — round 2 full preview (before round 3).
- `video/preview-round3-changes-360p-15fps.mp4` — round 3 changed scenes only (road 26.4–37.6, heat 52.6–61, dates 63.6–75.6).
- `video/volos-worlds-story-60fps-1.1x.mp4` — OLD first cut (29 Nov, 1.1x). Superseded; delete when the new final exists.
- `poster.html` — the original still poster.
- `VOICEOVER.md` — James's voiceover script, timecoded to the 83.4 s cut (~230 words). Update the timecodes if scene timings change.

## Scene map (seconds, END = 83.4)
| # | Scene | Start | Notes |
|---|---|---|---|
| 1 | Poster | 0 | drone clip, unchanged |
| 2 | Road to Volos | 7.4 | 10 stops (8 + National Opens + Nationals), a card every 2.3 s; Largs 28.7, Nationals 31.0, Volos 33.3, dive 35.6–37.3 |
| 3 | 12 days in Volos | 36.0 | Training 18–22 (5 tiles), Registration 21–23 bar overlaps, qualifying 24–26, finals 27–29, 12 race dots |
| 4 | Who's racing | 45.8 | 42 dots: 28 boys (4 fleets of 7), 14 girls (2 fleets). Boys course = 3 boys fleets; girls course = 1 boys fleet + 2 girls fleets |
| 5 | Expect heat | 52.8 | windsock + wind streaks (SE sea breeze), +3.5 s hold (E5) |
| 6 | Dates that matter | 63.7 | 22 Feb / 23 Apr / 30 Apr / 22 Jul, +4.5 s hold (E6) |
| 7 | End card | 76.2 | CTA "Read the road to Volos", space for the IG link sticker |

## Round 2 changes (30 Nov, James's notes)
- Cards: 2.3 s each (was 1.35), bigger (470 px tall, 410 px photo, 104 px venue), paragraph removed: kicker, venue, dates, days only. No overlap between cards.
- Road: no full stops (puck eases to ~30% speed at each venue), longer hold on Volos, dive eased in log-zoom.
- 5 days pre-training: 18–22 Aug shown; registration (21–23) as its own bar.
- Courses: boys-only course with 3 boys fleets; girls course with 2 girls fleets + 1 boys fleet; equal boys split.
- Heat and dates screens hold longer; 1.1x speed dropped (render at 1x).

## Round 3 changes (30 Nov, James's notes)
- Compass arrow (misleading) replaced by a striped windsock streaming to the NW plus wind streaks blowing SE → NW across the compass.
- Applications close 27 Apr → **23 Apr** (scene 6 milestone + the "Moving up from the ILCA 4?" note).
- Largs camp **4–7 Aug**, card tagged PRE-NATIONALS (map label "4–7 Aug · Pre-Nats"), then a new **Nationals** stop (square "N" pin, Racing · ILCA UK, 7–13 Aug, Largs SC). D1 9.1 → 11.4, road points respaced.
- Website (branch advice-hub-1123, committed eeef051 on 30 Nov, NOT pushed): data/events.js bts-pre-nats 4–7 Aug (booking page reads it), road-to-volos article dates + registration-day line + 23 Apr, cache bust v=20261130a.
- Nationals card reuses the Largs photo (only Largs photo we have).

## Open questions for James
- 28 boys dots = 280 (true figure 260) so the four boys fleets split equally; legend says "1 dot ≈ 10 sailors". OK?
- Reel is now ~83 s (was 64 s at 1.1x ≈ 58 s). Fine for a reel; for stories it splits into 60 s + 21 s. Trim anything?
- Is Registration as a second bar under the training days clear enough?

## Round 4 (30 Nov)
- James approved round 3 as is and asked for the LOW-RES preview only (not the 1080p final): `video/preview-final-360p-15fps.mp4` (full 83.4 s).
- Open questions above treated as accepted (28 boys dots, ~83 s length, registration bar).

## Round 5 (1 Dec): voiceover
- James recorded the script (D:/reel-studio/inbox/WhatsApp Audio 2026-12-01 at 14.06.18.mp4, 107.7 s). Transcribed with reel-studio's faster-whisper (small, its .venv).
- Mistakes removed: the opening line's first take (stopped at "Youth…"; used take 2 at 6.5–11.1 s) and a false start "Applications on the…" (83.5–84.6 s).
- `tools/vo_align.py` (run in a scratch folder with vo16.wav + `tools/vo_words.json`; needs numpy, use D:/reel-studio/.venv python) puts each line on its scene/card time, caps pauses at 0.35 s, natural speed (tempo 1.0). Every line lands within 0.3 s of its cue; speech ends 83.1 s.
- Mastered: denoise, +2 dB at 3 kHz, light compression, -14 LUFS, peak -3.4 dB. Output: `video/volos-worlds-story-1080p-30fps-voiceover.mp4`.
- v1 sounded "echoy and terrible" to James. **v2** (`...-voiceover-v2.mp4`): raw voice (resampled to 48 kHz) through DeepFilterNet3 (`tools/vo_enhance_df.py`, venv at D:/audio-enhance/.venv, Python 3.10, torch 2.0.1 CPU; newer torchaudio breaks DeepFilterNet), then ffmpeg: highpass 85, -4 dB at 300 Hz, +1.5 at 160, soft agate (threshold 0.006, ratio 2, range 0.2; a harder gate ate "Expect heat"), +3 dB at 3.2 kHz, aexciter 5 kHz, deesser, compressor 3.5:1, then aligned (SRC=studio48.wav) and loudnorm -14 + limiter (-13.2 LUFS, peak -3 dB). Gap noise -66 dB → -70 to -114 dB. Limit: the source is a 16 kHz WhatsApp note, so nothing above 8 kHz is real; for a true studio sound, re-record (phone voice memo, 15 cm from mouth, soft room/wardrobe).
- James: v2 "still sounds terrible". Tried more local models (1 Dec), none usable:
  - ClearerVoice MossFormer2_SE_48K + SR_48K (D:/audio-enhance/.venv-cv): almost no change, and SR only added hiss above 8 kHz.
  - Resemble Enhance (D:/audio-enhance/.venv-re, deepspeed stubbed, PosixPath patch): hallucinates words ("12 days in Volos" → "12,000 loss" / "12 players in the loss") at lambd 0.9 and 0, tau 0.5 and 0.1. Unusable.
  - Remaining routes: Adobe Podcast Enhance (James uploads himself), re-record properly, or a Chatterbox (MIT) voice clone reading the script.
- He said a few things differently from the script ("four days of pre-training", "split across two courses", "Read the full article on Road to Volos"). All are true, so they're kept.

## Next
1. 30 Nov (later): James asked for the full-res final at **30 fps** (`python tools/render.py final --fps 30` -> `video/volos-worlds-story-1080p-30fps.mp4`, 2,503 frames, ~45 min) and a voiceover script (`VOICEOVER.md`, timed to the scenes). DONE: rendered and checked (2,503 frames, 83.4 s, 41 MB, sent to James). Old 1.1x file still in video/, delete when James OKs.
2. Push branch advice-hub-1123 / PR only when James says (pushed branches go live).
