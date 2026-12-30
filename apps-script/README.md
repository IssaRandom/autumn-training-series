# BTS bookings: Google Sheet setup (about 15 minutes)

**Which spreadsheet:** `BOOKINGS_SHEET_ID` at the top of `Code.gs` points at Kai's **Autumn Training Series** sheet. `setup` adds its own tabs there (*Online bookings, Online camps, Parents, Sailors, Booking settings*, plus two hidden sign-in tabs) and never changes or deletes Kai's existing tabs. James's Google account must have **edit** access to that sheet. To use a different sheet, change the ID (or blank it to create a new one).

All the data lives in **one private Google Sheet**. The script works either opened from that sheet (Extensions ▸ Apps Script) or as a standalone project at script.google.com: there, `setup` creates a sheet called **BTS Bookings** in your Drive and prints its link in the Execution log. `Code.gs` is the only thing that reads or writes it. Emails are sent from the Google account that owns the sheet.

## 1. Create the sheet and paste in the script
1. In Google Drive: **New ▸ Google Sheets**. Name it `BTS Bookings`.
2. In the sheet: **Extensions ▸ Apps Script**. Name the project `BTS Bookings API`.
3. Delete what's in `Code.gs` and paste in the whole of `apps-script/Code.gs` from this repo. Save (Ctrl+S).
4. Project Settings (⚙): set **Time zone = (GMT+00:00) London**.

## 2. Run the setup
1. In the function dropdown at the top, pick **setup**, then press **Run**.
2. Google asks for permission ("Review permissions" ▸ your account ▸ Advanced ▸ Go to BTS Bookings API). This is your own script asking to use your own sheet and send email as you.
3. Back in the sheet you'll now have these tabs: **Bookings, Camps, Parents, Sailors, Settings**. The sign-in tabs Codes and Sessions are there too, but hidden.

## 3. Fill in Settings (the `Settings` tab)
| key | what to put |
|---|---|
| `bank_account_name`, `bank_sort_code`, `bank_account_number` | Your bank details. They are only shown to signed-in parents and in booking emails. |
| `reply_to` | One of the beyondtheshift.co.uk addresses, so replies come to you. |
| `notify_emails` | Who gets a copy of each booking, e.g. your Gmail and Kai's, separated by commas. |
| `medical_form_id` | The medical & image release form's **editor** URL (`…/forms/d/<id>/edit`, not the `/d/e/…/viewform` link). See step 4. |
| `medical_q_sailor` | The exact question title for the sailor's name. Already set to `Sailors full name`. |
| `medical_prefill_url` | Leave blank: the site already prefills the sailor's full name (entry.1504912846). |

Then run **testEmail** from the editor to check the sender name and Reply-To look right.

## 4. Connect the medical & image release form
The form stays exactly as it is (your questions, your format). The script only records **when** a sailor's form came in and whether the "Please confirm the following" box (which includes photo & video consent) was ticked.
1. Open the form in the editor and copy its URL (`https://docs.google.com/forms/d/<id>/edit`). Paste it into `medical_form_id` in **Booking settings**. The script owner needs edit access to the form.
2. In Apps Script, run **setup** again. It asks for one new permission (Google Forms) and puts a submit trigger on the form itself, so you don't need to change where the form saves its responses.
3. Run **syncMedical** once. It reads every response since `season_start` and marks matching sailors as done, with a receipt email (picks up forms filled in before the trigger existed).

From then on each submission: marks the sailor done on My bookings, sets `image_consent`, emails the parent a receipt ("Medical & image release form received") and copies `notify_emails`. Matching is by the sailor's **full name**; it must match exactly one sailor. If it doesn't, `notify_emails` gets a "not matched" email and you can type the date into `Sailors ▸ medical_date` yourself.

(Alternative: link the form to this spreadsheet via Responses ▸ Link to Sheets and name the new tab `Medical responses`. The same code handles both.)

## 5. Publish the web app
1. **Deploy ▸ New deployment ▸ ⚙ Select type ▸ Web app** (not *Library* or *API executable*).
2. Execute as: **Me**. Who has access: **Anyone**.
3. Copy the **Web app URL** (it ends in `/exec`) and send it to Claude. The website pages need it.
4. **After any later change to `Code.gs`:** Deploy ▸ Manage deployments ▸ ✏ ▸ Version: *New version*. This keeps the same URL.

"Anyone" only means the website can reach the script. The sheet itself stays private, and the script only ever gives a signed-in parent their own rows.

## 5b. Security update (17 Nov 2026) — how to install it
`Code.gs` now blocks spreadsheet formulas in anything parents type, pauses sign-in for an email after 10 wrong
codes in 6 hours, and caches the camp list and sign-ins so a flood of requests barely touches the sheet.
1. Paste the new `Code.gs` over the old one in the Apps Script editor and save.
2. Run **setup** once from the editor. Google asks for one new permission ("connect to an external service"),
   needed by the optional bot check below. **Do this before step 3**, or the live web app can fail.
3. Deploy ▸ Manage deployments ▸ ✏ ▸ Version: *New version* ▸ Deploy (same URL).

## 5c. Manual bookings (1 Dec 2026)
For bookings that arrive by WhatsApp, phone or the old Google Form.
**Install:** paste the new `Code.gs`, save, run **setup** once (it adds the **Manual bookings** tab and a
**BTS bookings** menu; Google may ask for one new permission), then Deploy ▸ Manage deployments ▸ New version.
**Use:** on **Manual bookings**, type one row per sailor: parent name, parent email, phone, sailor first name,
surname, rig, and pick the camp from the `camp_id` dropdown. Then **BTS bookings ▸ Send emails for new manual
bookings** (reload the sheet if the menu is missing). It shows who will be emailed and asks Yes/No. Siblings on the
same camp get one email. Each sailor goes into **Online bookings** with a reference and due date, and the row
is marked `Sent`, so it is never sent twice.
If that sailor is already counted in the camp's `signups_offline`, lower that number by one so they aren't counted twice.

## 5d. Website questions by email (4 Dec 2026)
The "Ask a question" forms (Contact page, Guide to Volos, Volos coaching page) now send to this script instead of
opening WhatsApp. Each question is saved on a new **Website contacts** tab with the page and section it came from
and the page the person was on before, and James and Kai (`notify_emails`) get an email. Press **Reply** in that
email to answer the person (Reply-To is their address). Nothing is emailed to the address typed into the form.
**Install:** paste the new `Code.gs`, save, run **setup** once (adds the tab), then Deploy ▸ Manage deployments ▸
✏ ▸ New version (same URL). Until then the forms fall back to offering WhatsApp with the message written out.
Use the `status` column (New / Replied / Call booked) to keep track.

## 5e. Deadline reminder emails (14 Dec 2026)
**Remind me** on a calendar deadline (or on a Worlds/Euros event) now puts the person's email on a list: that event's
deadlines, plus any others they tick (all ILCA 4 / 6 / 7 deadlines, other events). They're saved on a new
**Deadline reminders** tab (one row per email, `lists` like `ev:senior-euros,rig:6`). They get a "you're on the list"
email straight away, then an email at **9am UK time the day before** each deadline. Every email links to
`/reminders/?t=…`, where they change lists or unsubscribe (`status` becomes Unsubscribed).
Deadlines are read from the live site's `data/events.js` each morning, so fixing a date on the site fixes the email.
New lists appear by themselves when deadline rows (type "deadline" with `of: "<event id>"`) are added to events.js.
**Install:** paste the new `Code.gs`, save, run **setup** once (adds the tab and the daily 9am trigger
`sendDeadlineReminders`), then Deploy ▸ Manage deployments ▸ ✏ ▸ New version (same URL). Google will ask to allow
**external requests** (it reads events.js): allow it. Check with **testDeadlineReminder** (emails a sample to you only).
If the site can't be read one morning, James and Kai get an email and nothing is sent that day.

**Design (25 Dec 2026):** the emails use the camps page look and show the next three camps with places (from **Online camps**)
and two guides. Pictures are in `img/email/` on the site, so publish the site before deploying the script.
`testDeadlineReminder` sends you both emails. A new camp photo needs a copy in `img/email/` and its name in `M_PHOTOS`. Camps not in `data/camps.js` (Volos) are in `M_CAMPS`.

### Optional: bot check on sign-in (Cloudflare Turnstile, free)
Stops scripts from requesting sign-in codes in bulk (which would use up the 100-a-day email limit and lock
parents out). Most parents never see it; occasionally Cloudflare shows a single tick box.
1. Cloudflare dashboard ▸ **Turnstile** ▸ Add widget. Hostnames: `beyondtheshift.co.uk` (add `localhost` if you
   want to test locally). Mode: **Managed**. You get a **site key** and a **secret key**.
2. Send Claude the **site key** only (it goes in `booking/config.js`, which is public; that's fine). Wait until the
   site with the key is live.
3. Then in Apps Script: Project Settings (⚙) ▸ Script properties ▸ Add `TURNSTILE_SECRET` = the **secret key**.
   Never paste the secret into `Code.gs` or the website: the repo is public.
To switch it off, delete the `TURNSTILE_SECRET` property.

## 5f. Coach view: see any family's My bookings page (30 Dec 2026)
1. Open the booking sheet ▸ **Extensions ▸ Apps Script** (the project whose `Code.gs` starts "Beyond the Shift: online booking backend"). Replace all of `Code.gs` with this repo's copy and save.
2. **Deploy ▸ Manage deployments ▸ pencil ▸ Version: New version ▸ Deploy.** The web address stays the same. No need to run `setup`.
3. In the **Booking settings** tab, add a row: `master_emails` in the key column and the email you sign in with in the value column. Add Kai's after a comma if he should have it too. No redeploy needed after changing it.
4. Sign in at /account/: a **Families** tab appears. It is read only: nothing can be booked, saved or removed for a family from there.

Anyone on that list can see every family's contact details, so keep it to the two coaches. Take an email out of the cell and it stops at once.

## 5g. Both medical forms, and the email before each camp (30 Dec 2026)
The script now reads **two** medical forms: the original (`medical_form_id`) and **Medical and Image Release Form #2**,
with the same questions (`medical_form_id_2`; worded for over 18s until 30 Dec 2026). Every morning about 7:30 it also ticks off sailors whose form came in before
they had an account (no emails go to parents for that).

**7 days before a camp and again the day before**, `camp_email` (blank = `master_emails`) gets an email with:
- the sailors on it, from **Online bookings** and Kai's **Bookings** tab. Kai's heading needs the camp's dates, e.g. `Poole YC 15-19 Feb (£450)`;
- **Needs your attention**: any medical or "anything else" answer that isn't a plain "none", and anyone who didn't answer "Yes I confirm";
- **Forms to sort**: no form this season, a name that only nearly matches, no emergency contact, or an under 18 on form #2's old over 18s wording.

The answers go in that email only, never in the sheet, the website or the logs.
**Install:** paste the new `Code.gs`, save, put form #2's editor URL in `medical_form_id_2`, run **setupMedical** once, then
Deploy ▸ Manage deployments ▸ ✏ ▸ New version. Check with **checkMedical** (changes nothing) and **testCampEmail** (sends the next camp's email now).

## 6. Share with Kai
Use the **Share** button on the sheet and give Kai **Editor** access. Don't share it with anyone else.

## Day to day
- **Payment due dates are automatic:** 7 days after booking, or 7 days before the camp if sooner. Booking in the last 7 days adds the camp's `late_fee` (£20). If your Camps tab still has a `payment_due` column from an earlier version, delete it.
- **Camps tab:** set `open` to **Y** to take online bookings. Put a number in `capacity` to cap the camp: once that many sailors are in (`signups_offline` + online bookings), new bookings join the waiting list. Leave it blank for no cap. Count each sailor once: `signups_offline` is only for sailors who are not in **Online bookings**. You can change any date or price per camp.
- **Bookings tab:** when money arrives, set `status` to **Paid**. After you've been in touch personally, set it to **Confirmed**. You can edit `amount` by hand, for example to add a late fee.
- If a camp is full, new bookings go in as **Waitlist** and those parents are told not to pay yet.
- Sending limit: a free Gmail account can send 100 emails a day. Each booking uses 2 (the parent's email and your copy), and each sign-in code uses 1.
