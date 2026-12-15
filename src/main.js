import './style.css';
import QRCode from 'qrcode';
import { APPS } from './apps.js';
import { validate, upiQuery, upiLink, intentLink, iosLink } from './upi.js';
import { parsePaymentQr } from './qrparse.js';
import { scanWithCamera, scanImageFile, decoderName } from './scanner.js';

// ---------- environment ----------
const ua = navigator.userAgent;
const isAndroid = /android/i.test(ua);
const isIOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const $ = (sel) => document.querySelector(sel);
const form = $('#form');
const FALLBACK_MS = 2500;
const PENDING_KEY = 'pendingPayment';
const LOG_KEY = 'eventLog';
const FORM_KEY = 'formValues';
const SCAN_KEY = 'scannedQr';

// Details of the last scanned merchant QR: { format, raw, exact, fields, extras }.
// exact: a upi:// QR is sent to the payment app exactly as read (raw), with the form locked.
//   Rebuilding the link (reordering, re-encoding, adding cu) can break a signed QR.
// Otherwise (Bharat QR, or after "Edit details") the link is built from the form, and extras
// (mc, mode, orgid, sign, ...) that the form doesn't show are passed through.
let scanned = JSON.parse(localStorage.getItem(SCAN_KEY) || 'null');
const extras = () => scanned?.extras ?? {};
const isExact = () => Boolean(scanned?.exact && scanned.raw);
const saveScan = () => localStorage.setItem(SCAN_KEY, JSON.stringify(scanned));

/** The raw QR's query string, untouched. */
const exactQuery = () => scanned.raw.slice(scanned.raw.indexOf('?') + 1);
/**
 * The raw QR as a link. Used as-is when it starts with "upi://pay?"; otherwise only the
 * scheme/host prefix is normalised (e.g. "UPI://PAY?"), because Android matches schemes
 * case-sensitively. The query string is never changed.
 */
const exactUpiLink = () => (/^upi:\/\/pay\?/.test(scanned.raw) ? scanned.raw : `upi://pay?${exactQuery()}`);

const currentErrors = () => (isExact() ? [] : validate(values()));
const currentQuery = () => (isExact() ? exactQuery() : upiQuery(values(), extras()));

// ---------- event log (persisted: the OS may kill the PWA while the payment app is open) ----------
function log(msg) {
  const entries = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
  entries.unshift({ t: new Date().toLocaleTimeString(), msg });
  localStorage.setItem(LOG_KEY, JSON.stringify(entries.slice(0, 100)));
  renderLog();
}
function renderLog() {
  const list = $('#log');
  list.replaceChildren(
    ...JSON.parse(localStorage.getItem(LOG_KEY) || '[]').map(({ t, msg }) => {
      const li = document.createElement('li');
      li.textContent = `${t}  ${msg}`;
      return li;
    }),
  );
}
$('#clear-log').addEventListener('click', () => {
  localStorage.removeItem(LOG_KEY);
  renderLog();
});

function banner(text, kind = 'info') {
  const el = $('#banner');
  el.textContent = text;
  el.className = `banner ${kind}`;
  el.hidden = !text;
}

// ---------- form state ----------
const newRef = () => `POC${Date.now().toString(36).toUpperCase()}`;
const values = () => Object.fromEntries(new FormData(form));

function restoreForm() {
  const saved = JSON.parse(localStorage.getItem(FORM_KEY) || '{}');
  for (const [k, v] of Object.entries(saved)) if (form.elements[k]) form.elements[k].value = v;
  if (!form.elements.am.value) form.elements.am.value = '1.00';
  if (!form.elements.tn.value) form.elements.tn.value = 'POC test';
  form.elements.tr.value = newRef();
}

async function refreshPreview() {
  const v = values();
  const { tr, ...persist } = v;
  localStorage.setItem(FORM_KEY, JSON.stringify(persist));
  const errors = currentErrors();
  $('#errors').replaceChildren(
    ...errors.map((e) => Object.assign(document.createElement('li'), { textContent: e })),
  );
  document.querySelectorAll('button[data-kind]').forEach((b) => (b.disabled = errors.length > 0));
  const link = errors.length ? '' : isExact() ? exactUpiLink() : upiLink(upiQuery(v, extras()));
  $('#link').textContent = link || '(fill in valid details)';
  const canvas = $('#qr');
  if (link) await QRCode.toCanvas(canvas, link, { width: 220, margin: 1 });
  else canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}
form.addEventListener('input', refreshPreview);

// ---------- launching ----------
let fallbackTimer = null;

function buildUrl(kind, appId) {
  const q = currentQuery();
  const app = APPS.find((a) => a.id === appId);
  // Chrome navigates here if no app can handle the intent (app not installed).
  const fallbackUrl = `${location.origin}${location.pathname}?missing=${appId || 'any'}`;
  switch (kind) {
    case 'upi':
      return isExact() ? exactUpiLink() : upiLink(q);
    case 'intent-any':
      return intentLink(q, { fallbackUrl });
    case 'intent-app':
      return intentLink(q, { pkg: app.android.package, fallbackUrl });
    case 'ios-app':
      return iosLink(app.ios.scheme, q);
  }
}

function launch(kind, appId) {
  const v = values();
  if (currentErrors().length) return;
  const url = buildUrl(kind, appId);
  const label = appId ? APPS.find((a) => a.id === appId).name : 'any UPI app';

  localStorage.setItem(
    PENDING_KEY,
    JSON.stringify({ tr: v.tr, am: v.am, app: label, kind, startedAt: Date.now() }),
  );
  log(`Launching ${label} via ${kind}: ${url}`);
  banner('');

  // If we're still visible after a short delay, the app most likely didn't open.
  clearTimeout(fallbackTimer);
  fallbackTimer = setTimeout(() => {
    if (document.visibilityState === 'visible') {
      log(`Still visible after ${FALLBACK_MS}ms → ${label} probably not installed / blocked`);
      banner(`${label} didn't seem to open. Is it installed? Try another app or scan the QR.`, 'warn');
    }
  }, FALLBACK_MS);

  // Must run synchronously inside the click handler (user gesture), or iOS/Chrome may block it.
  window.location.href = url;
}

// ---------- coming back from the payment app ----------
function checkReturn(source) {
  const pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
  if (!pending) return;
  const secs = ((Date.now() - pending.startedAt) / 1000).toFixed(1);
  log(`Returned (${source}) after ${secs}s from ${pending.app}, ref ${pending.tr}`);
  banner(
    `Back from ${pending.app} after ${secs}s (ref ${pending.tr}). The app does not report a result ` +
      `to the PWA; in production, verify this ref on your server (gateway webhook or status API).`,
    'info',
  );
  localStorage.removeItem(PENDING_KEY);
  // Fresh ref for the next attempt, unless the QR decides it (theirs to keep, or sent as-is).
  if (!isExact() && !scanned?.fields.tr) form.elements.tr.value = newRef();
  refreshPreview();
}

// ---------- QR scanning ----------
function applyScan(text, source) {
  log(`QR read (${source}): ${text}`);
  let result;
  try {
    result = parsePaymentQr(text);
  } catch (err) {
    log(`QR rejected: ${err.message}`);
    banner(err.message, 'warn');
    return;
  }
  const { fields } = result;
  scanned = { ...result, exact: result.format === 'upi' };
  saveScan();
  fillForm(fields);
  setLocked(isExact());
  renderScanned();
  refreshPreview();
  if (isExact()) {
    log('Exact mode: the QR text will be sent unchanged');
    banner(
      `UPI QR will be sent to the payment app exactly as scanned.` +
        (fields.am ? '' : ' It has no amount, so the payer enters it in the payment app.'),
      'info',
    );
  } else {
    banner(`Filled from Bharat QR (converted to a upi:// link)${fields.am ? '' : '. Enter the amount.'}`, 'info');
    if (!fields.am) form.elements.am.focus();
  }
}

/** Put scanned fields in the form. In exact mode the form mirrors the QR, gaps included. */
function fillForm(fields) {
  const el = form.elements;
  const exact = isExact();
  el.pa.value = fields.pa;
  el.pn.value = fields.pn ?? '';
  el.am.value = fields.am ?? ''; // static QRs have no amount
  if (exact || fields.tn) el.tn.value = fields.tn ?? '';
  el.tr.value = fields.tr ?? (exact ? '' : newRef());
}

function setLocked(locked) {
  for (const input of form.elements) input.readOnly = locked;
  form.classList.toggle('locked', locked);
  form.elements.am.placeholder = locked ? 'Entered in the payment app' : '1.00';
}

function renderScanned() {
  const box = $('#scanned');
  box.hidden = !scanned;
  if (!scanned) return box.replaceChildren();

  const head = document.createElement('div');
  head.className = 'scanned-head';
  const title = document.createElement('span');
  title.textContent = `Scanned ${scanned.format === 'emv' ? 'Bharat QR' : 'UPI QR'}`;
  const clear = Object.assign(document.createElement('button'), {
    type: 'button',
    className: 'secondary small',
    textContent: 'Clear',
  });
  clear.addEventListener('click', () => {
    scanned = null;
    localStorage.removeItem(SCAN_KEY);
    setLocked(false);
    form.elements.tr.value = newRef();
    renderScanned();
    refreshPreview();
    log('Scanned QR cleared');
  });
  const actions = document.createElement('span');
  if (isExact()) {
    const editBtn = Object.assign(document.createElement('button'), {
      type: 'button',
      className: 'secondary small',
      textContent: 'Edit details',
    });
    editBtn.addEventListener('click', () => {
      scanned.exact = false;
      saveScan();
      setLocked(false);
      if (!form.elements.tr.value) form.elements.tr.value = newRef();
      renderScanned();
      refreshPreview();
      log('Exact mode off: the link is now built from the form');
      form.elements.am.focus();
    });
    actions.append(editBtn, ' ');
  }
  actions.append(clear);
  head.append(title, actions);
  box.replaceChildren(head);

  const entries = Object.entries(scanned.extras);
  if (entries.length) {
    const dl = document.createElement('dl');
    for (const [k, v] of entries) {
      dl.append(
        Object.assign(document.createElement('dt'), { textContent: k }),
        Object.assign(document.createElement('dd'), { textContent: v }),
      );
    }
    box.append(dl);
  }
  const notes = [];
  if (isExact()) {
    notes.push(
      'Sent exactly as scanned; the fields are locked. "Edit details" rebuilds the link from the form, ' +
        'which may break a signed QR.',
    );
  } else if (scanned.format === 'emv') {
    notes.push("Bharat QR isn't a link, so it can't be sent as-is: it is converted to a upi:// link.");
  } else {
    notes.push('Edited: the link is rebuilt from the form, not sent as scanned.');
  }
  if (scanned.extras.mc) notes.push('Has a merchant code (mc), so apps treat this as a merchant payment.');
  if (scanned.extras.sign) notes.push('Signed QR: changing the VPA or amount may make the app reject it.');
  if (scanned.fields.tr) notes.push("Transaction ref comes from the merchant's QR and is kept between attempts.");
  for (const n of notes) box.append(Object.assign(document.createElement('p'), { className: 'hint', textContent: n }));
}

$('#scan-camera').addEventListener('click', async () => {
  log(`Opening camera scanner (decoder: ${await decoderName()})`);
  try {
    const text = await scanWithCamera();
    if (text) applyScan(text, 'camera');
    else log('Scan cancelled');
  } catch (err) {
    log(`Camera error: ${err.message}`);
    banner(err.message, 'warn');
  }
});

$('#scan-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = ''; // allow picking the same file again
  if (!file) return;
  try {
    const text = await scanImageFile(file);
    if (text) applyScan(text, `image ${file.name}`);
    else {
      log(`No QR found in ${file.name}`);
      banner('No QR code found in that image. Try a sharper or closer photo.', 'warn');
    }
  } catch (err) {
    log(`Image scan error: ${err.message}`);
    banner(`Could not read image: ${err.message}`, 'warn');
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    clearTimeout(fallbackTimer); // the payment app came to the foreground
    if (localStorage.getItem(PENDING_KEY)) log('Page hidden → payment app opened');
  } else {
    checkReturn('visibilitychange');
  }
});
window.addEventListener('pageshow', (e) => e.persisted && checkReturn('bfcache pageshow'));

// ---------- build buttons ----------
function makeButton(text, kind, appId) {
  const b = document.createElement('button');
  b.textContent = text;
  b.dataset.kind = kind;
  if (appId) b.dataset.app = appId;
  return b;
}
$('#android-apps').append(...APPS.filter((a) => a.android).map((a) => makeButton(a.name, 'intent-app', a.id)));
$('#ios-apps').append(...APPS.filter((a) => a.ios).map((a) => makeButton(a.name, 'ios-app', a.id)));
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-kind]');
  if (b) launch(b.dataset.kind, b.dataset.app);
});

// Put the section for this platform first.
if (isIOS) $('#ios-section').after($('#android-section'));

// ---------- environment chips + install ----------
function renderEnv() {
  const chips = [
    isAndroid ? 'Android' : isIOS ? 'iOS' : 'Desktop/other',
    isStandalone() ? 'Installed (standalone)' : 'Browser tab',
    window.isSecureContext ? 'Secure context' : 'NOT secure: SW/install disabled',
  ];
  $('#env').replaceChildren(
    ...chips.map((c) => Object.assign(document.createElement('span'), { className: 'chip', textContent: c })),
  );
}

let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  $('#install').hidden = false;
});
$('#install').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  log(`Install prompt: ${(await deferredPrompt.userChoice).outcome}`);
  deferredPrompt = null;
  $('#install').hidden = true;
});
window.addEventListener('appinstalled', () => log('App installed'));
if (isIOS && !isStandalone()) $('#ios-install-hint').hidden = false;

// ---------- init ----------
const missing = new URLSearchParams(location.search).get('missing');
if (missing) {
  const name = APPS.find((a) => a.id === missing)?.name ?? 'No UPI app';
  log(`Android fallback URL hit: ${name} is not installed`);
  banner(`${name} is not installed (Android used the intent fallback URL).`, 'warn');
  localStorage.removeItem(PENDING_KEY);
  history.replaceState(null, '', location.pathname);
}

renderEnv();
renderLog();
restoreForm();
if (isExact()) {
  fillForm(scanned.fields);
  setLocked(true);
} else if (scanned?.fields.tr) {
  form.elements.tr.value = scanned.fields.tr;
}
renderScanned();
refreshPreview();
checkReturn('page load'); // covers the case where the OS killed the PWA while away
log(`Loaded: ${isStandalone() ? 'standalone' : 'browser'} mode`);
