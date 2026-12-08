/**
 * Voyage – Travel Planner sync backend (Google Apps Script)
 *
 * Setup:
 *  1. Create a Google Sheet → Extensions → Apps Script → paste this file → Save.
 *  2. Deploy → New deployment → Web app
 *       Execute as: Me    ·    Who has access: Anyone
 *     Approve the permissions (Sheets + Drive).
 *  3. Copy the /exec URL into Voyage → Settings → "Google Sheets & Drive sync".
 *  4. (Optional) Turn on "Add bookings to Google Calendar" in Voyage.
 *
 *  Sign-in (optional, like a business app):
 *  a. Google Cloud console → APIs & Services → Credentials → Create OAuth client ID
 *     → Web application. Authorised JavaScript origins: your app's address,
 *     e.g. https://<you>.github.io  → copy the Client ID into CLIENT_ID below.
 *  b. Pick "setup" next to ▶ Run, click Run, allow access. Then redeploy (see below). A "Members" tab appears with your email in it.
 *     Add one Google email per row for everyone who may use the planner.
 *     Remove a row to lock that person out.
 *
 *  Updating this file later: Deploy → Manage deployments → ✏️ Edit →
 *  Version: "New version" → Deploy. The URL stays the same.
 *
 * Data:
 *  - Full app state is stored as JSON (chunked) in a hidden "_voyage" sheet.
 *  - Readable tabs (Trips, Itinerary, Expenses, To-do, Packing, Bookings,
 *    Essentials) are rebuilt on every push.
 *  - Booking photos/PDFs are saved to Google Drive → "Voyage" → <trip name>.
 *    Files stay private to your Google account.
 *  - Bookings can go into a "Voyage" calendar in Google Calendar, with
 *    reminders. Only events this script created are changed or removed.
 */

const DATA_SHEET = '_voyage';
const CHUNK = 45000;          // a cell holds max 50,000 chars
const DRIVE_ROOT = 'Voyage';
const CAL_NAME = 'Voyage';
const CAL_PREFIX = 'cal_';    // script properties: booking id → event id + hash
const CLIENT_ID = '224850589575-k22pbfidat5stp29vvv599q22thdrtbr.apps.googleusercontent.com';         // OAuth Web client ID (….apps.googleusercontent.com). Empty = no sign-in
const MEMBERS = 'Members';
const SESSION_DAYS = 365;     // how long a device stays signed in (members are still checked on every sync)

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.cfg) return json_({ clientId: CLIENT_ID });
  if (!who_(p.token)) return json_(NO_AUTH);
  const raw = readData_();
  return json_(raw ? JSON.parse(raw) : {});
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body && body.action === 'login') return json_(login_(body.id_token));
    if (!who_(body && body.token)) return json_(NO_AUTH);
    if (body && body.action === 'upload') return json_(upload_(body));
    if (!body || !body.data || !Array.isArray(body.data.trips)) {
      return json_({ ok: false, error: 'Invalid payload' });
    }
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    let cal, merged;
    try {
      const raw = readData_();
      merged = mergeVoyage_(raw ? JSON.parse(raw) : null, body.data);
      writeData_(JSON.stringify(merged));
      writeTables_(merged);
      if (Array.isArray(body.cal)) {
        try { cal = syncCal_(body.cal); }
        catch (err) { cal = { ok: false, error: String(err && err.message || err) }; }
      }
    } finally {
      lock.releaseLock();
    }
    // data: the merged copy, so the device picks up edits made elsewhere
    return json_({ ok: true, savedAt: new Date().toISOString(), cal: cal, data: merged });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

/* ---------- Sign-in: Google ID token → 1-year signed session, Members tab is the gate ---------- */

const NO_AUTH = { ok: false, auth: false, error: 'Please sign in' };

/** Run once from the editor (▶ Run → setup): grants the "external service" permission and creates the Members tab. */
function setup() {
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', { muteHttpExceptions: true });
  member_('');
  Logger.log('Ready. Add members in the "' + MEMBERS + '" tab, then Deploy → New version.');
}

function login_(idToken) {
  if (!CLIENT_ID) return { ok: false, error: 'Sign-in is not set up on the server' };
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken || ''), { muteHttpExceptions: true });
  const t = r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : {};
  if (t.aud !== CLIENT_ID || String(t.email_verified) !== 'true' || !t.email) return { ok: false, error: 'Google sign-in failed – try again' };
  const email = String(t.email).toLowerCase();
  if (!member_(email)) return { ok: false, error: email + ' is not on the Members list. Ask the owner to add you.' };
  const head = (Date.now() + SESSION_DAYS * 864e5) + '|' + email;
  return { ok: true, email: email, token: sign_(head) + '|' + head };
}

/** Email of a valid session that is still on the Members list, else ''. Sign-in off → always allowed. */
function who_(token) {
  if (!CLIENT_ID) return 'open';
  const s = String(token || ''), i = s.indexOf('|'), head = s.slice(i + 1), j = head.indexOf('|');
  if (i < 1 || j < 1 || +head.slice(0, j) < Date.now() || sign_(head) !== s.slice(0, i)) return '';
  const email = head.slice(j + 1);
  return member_(email) ? email : '';
}

function sign_(s) {
  const P = PropertiesService.getScriptProperties();
  let k = P.getProperty('auth_key');
  if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); P.setProperty('auth_key', k); }
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(s, k));
}

function member_(email) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(MEMBERS);
  if (!sh) {
    sh = ss.insertSheet(MEMBERS);
    sh.appendRow(['Email']);
    const me = Session.getEffectiveUser().getEmail();
    if (me) sh.appendRow([me]);
    sh.setFrozenRows(1);
  }
  return sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 1).getValues()
    .some(r => String(r[0]).trim().toLowerCase() === email);
}

/* ---------- Drive attachments ---------- */

function upload_(b) {
  if (!b.data || !b.name) return { ok: false, error: 'Missing file' };
  const root = folder_(DriveApp.getRootFolder(), DRIVE_ROOT);
  const dir = folder_(root, clean_(b.folder || 'Unsorted'));
  const blob = Utilities.newBlob(Utilities.base64Decode(b.data), b.mime || 'application/octet-stream', clean_(b.name));
  const file = dir.createFile(blob);
  return { ok: true, id: file.getId(), url: file.getUrl() };
}

function folder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function clean_(s) {
  return String(s).replace(/[\\/:*?"<>|]/g, '-').slice(0, 120) || 'file';
}

/* ---------- Google Calendar ---------- */

function syncCal_(evs) {
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  const map = {};
  Object.keys(all).forEach(k => { if (k.indexOf(CAL_PREFIX) === 0) map[k.slice(CAL_PREFIX.length)] = JSON.parse(all[k]); });
  if (!evs.length && !Object.keys(map).length) return { ok: true, n: 0 };   // never used: don't touch Calendar
  const cal = CalendarApp.getCalendarsByName(CAL_NAME)[0] || CalendarApp.createCalendar(CAL_NAME);
  const keep = {};
  let n = 0;
  evs.slice(0, 300).forEach(e => {
    const key = String(e.key || '').replace(/[^\w-]/g, '').slice(0, 40);
    if (!key) return;
    keep[key] = 1;
    const h = hash_(JSON.stringify(e)), m = map[key];
    if (m && m.h === h && eventOf_(cal, m.id)) return;          // unchanged
    if (m) drop_(cal, m.id);
    const title = String(e.title || 'Booking') + (e.trip ? ' · ' + e.trip : '');
    const opt = { description: String(e.desc || ''), location: String(e.loc || '') };
    const ev = e.allDay
      ? cal.createAllDayEvent(title, day_(e.date), opt)
      : cal.createEvent(title, new Date(e.start), new Date(e.end), opt);
    ev.removeAllReminders();
    (e.rem || []).slice(0, 5).forEach(x => { x = Number(x); if (x > 0 && x <= 40320) ev.addPopupReminder(x); });
    props.setProperty(CAL_PREFIX + key, JSON.stringify({ id: ev.getId(), h: h }));
    n++;
  });
  Object.keys(map).forEach(k => { if (!keep[k]) { drop_(cal, map[k].id); props.deleteProperty(CAL_PREFIX + k); } });
  return { ok: true, n: n };
}

function eventOf_(cal, id) { try { return cal.getEventById(id); } catch (e) { return null; } }
function drop_(cal, id) { const ev = eventOf_(cal, id); if (ev) try { ev.deleteEvent(); } catch (e) {} }
function day_(s) { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
function hash_(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

/* ---------- Sheet storage ---------- */

function readData_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(DATA_SHEET);
  if (!sh || sh.getLastRow() === 0) return '';
  return sh.getRange(1, 1, sh.getLastRow(), 1).getValues().map(r => r[0]).join('');
}

function writeData_(str) {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(DATA_SHEET) || ss.insertSheet(DATA_SHEET);
  sh.clear();
  const rows = [];
  for (let i = 0; i < str.length; i += CHUNK) rows.push([str.slice(i, i + CHUNK)]);
  if (rows.length) {
    sh.getRange(1, 1, rows.length, 1).setNumberFormat('@').setValues(rows);
  }
  sh.hideSheet();
}

function writeTables_(S) {
  const trips = S.trips || [];
  const each = (key, fn) => trips.flatMap(t => (t[key] || []).map(x => fn(t, x)));
  const toHome = (t, e) => (e.cur && e.cur !== t.ccy && e.cur === t.lcy && t.fx > 0) ? e.amt / t.fx : Number(e.amt) || 0;

  table_('Trips', ['Trip', 'Destination', 'Start', 'End', 'Budget', 'Home currency', 'Local currency', 'Rate (1 home = x local)', 'People', 'Notes'],
    trips.map(t => [t.name, t.dest, t.start, t.end, t.budget, t.ccy, t.lcy || '', t.fx || '', (t.people || []).join(', '), t.notes || '']));
  table_('Itinerary', ['Trip', 'Date', 'Time', 'What', 'Where', 'Notes'],
    each('itin', (t, i) => [t.name, i.date, i.time, i.what, i.where, i.note || '']));
  const split = t => (t.people || []).length > 1;
  table_('Expenses', ['Trip', 'Date', 'Category', 'Description', 'Amount', 'Currency', 'Amount (home)', 'Home currency', 'Paid by', 'Split between'],
    each('exp', (t, e) => [t.name, e.date, e.cat, e.desc, Number(e.amt) || 0, e.cur || t.ccy, Math.round(toHome(t, e) * 100) / 100, t.ccy,
      split(t) ? (t.people.indexOf(e.paid) >= 0 ? e.paid : t.people[0]) : '', split(t) ? ((e.split || []).length ? e.split.join(', ') : 'Everyone') : '']));
  table_('Payments', ['Trip', 'Date', 'From', 'To', 'Amount', 'Currency'],
    each('pay', (t, p) => [t.name, p.date || '', p.from, p.to, Number(p.amt) || 0, t.ccy]));
  table_('To-do', ['Trip', 'Task', 'Due', 'Done'],
    each('todo', (t, x) => [t.name, x.t, x.due || '', !!x.ok]));
  table_('Packing', ['Trip', 'Section', 'Item', 'Packed'],
    each('pack', (t, p) => [t.name, p.sec || '', p.t, !!p.ok]));
  table_('Bookings', ['Trip', 'Type', 'Date', 'Time', 'Ref', 'Details', 'Link', 'Files in Drive'],
    each('book', (t, b) => [t.name, b.type, b.date || '', b.time || '', b.ref, b.detail, b.link,
      (b.files || []).map(f => f.drive ? f.name + ': ' + f.drive : f.name + ' (device only)').join('\n')]));
  table_('Essentials', ['Trip', 'Hotel', 'Address', 'Local address', 'Phone', 'Emergency', 'Embassy', 'Time zone', 'Plug', 'Language'],
    trips.map(t => { const e = t.ess || {}; return [t.name, e.hotel, e.addr, e.addrLocal, e.phone, e.emerg, e.embassy, e.tz, e.plug, e.lang]; }));
}

function table_(name, head, rows) {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clear();
  const all = [head].concat(rows.map(r => r.map(v => (v == null ? '' : v))));
  // '@' keeps dates/times as plain text so they round-trip unchanged
  sh.getRange(1, 1, all.length, head.length).setNumberFormat('@').setValues(all);
  sh.getRange(1, 1, 1, head.length).setFontWeight('bold');
  sh.setFrozenRows(1);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Per-record merge (same as mergeVoyage in index.html): for each trip and each
 * itinerary/expense/packing/booking/to-do item, the newest edit (u) wins, and ids in
 * `del` (deleted, with when) are dropped unless edited after that. Ties go to the
 * copy with the newer `updated`, which is how older app versions behaved.
 */
function mergeVoyage_(a, b) {
  const ARR = ['itin', 'exp', 'pack', 'book', 'todo'];
  if (!a || !Array.isArray(a.trips)) return b;
  if (!b || !Array.isArray(b.trips)) return a;
  const bNew = (+b.updated || 0) >= (+a.updated || 0), del = Object.assign({}, a.del || {}), cut = Date.now() - 400 * 864e5;
  Object.keys(b.del || {}).forEach(k => { del[k] = Math.max(+del[k] || 0, +b.del[k] || 0); });
  Object.keys(del).forEach(k => { if (del[k] < cut) delete del[k]; });
  const pick = (x, y) => { const ux = +x.u || 0, uy = +y.u || 0; return ux === uy ? (bNew ? y : x) : (uy > ux ? y : x); };
  const alive = r => !(del[r.id] >= (+r.u || 0));
  const list = (xa, xb, fn) => {
    const ma = new Map(xa.map(r => [r.id, r])), mb = new Map(xb.map(r => [r.id, r])), seen = new Set(), out = [];
    (bNew ? xb.concat(xa) : xa.concat(xb)).forEach(r => {
      if (seen.has(r.id)) return; seen.add(r.id);
      const x = ma.get(r.id), y = mb.get(r.id), m = x && y ? fn(x, y) : (x || y);
      if (alive(m)) out.push(m);
    });
    return out;
  };
  const trip = (x, y) => { const m = Object.assign({}, pick(x, y)); ARR.forEach(k => { m[k] = list(x[k] || [], y[k] || [], pick); }); return m; };
  return Object.assign({}, bNew ? b : a, { trips: list(a.trips, b.trips, trip), del: del, updated: Math.max(+a.updated || 0, +b.updated || 0) });
}
