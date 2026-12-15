// Turn the text inside a payment QR into form fields.
//
// Two formats are common on Indian merchant stickers:
//  1. UPI URI:  upi://pay?pa=shop@bank&pn=Shop&mc=5411&tr=...&am=...
//  2. Bharat QR / EMVCo: a TLV string starting "000201", with the UPI VPA nested in one of
//     the merchant-account templates (tags 26-51).
import { VPA_RE } from './upi.js';

// Fields the form shows; everything else in a UPI URI is kept as an "extra".
const FORM_KEYS = ['pa', 'pn', 'am', 'tn', 'tr'];
// Never pass through: the currency is always set by us.
const DROP_KEYS = ['cu'];

/**
 * @returns {{ format: 'upi'|'emv', raw?: string, fields: Record<string,string>, extras: Record<string,string> }}
 *   `raw` (UPI URIs only) is the QR text exactly as read, so it can be sent on untouched.
 * @throws Error with a user-facing message if the QR isn't a UPI payment QR.
 */
export function parsePaymentQr(text) {
  const raw = text.trim();
  if (/^upi:\/\/pay\?/i.test(raw)) return parseUpiUri(raw);
  if (/^upi:\/\//i.test(raw)) {
    // e.g. upi://mandate (recurring). Sending it as a one-off payment would change its meaning.
    throw new Error(`Only upi://pay QRs are supported, not "${raw.split('?')[0]}".`);
  }
  if (raw.startsWith('000201')) return parseEmv(raw);
  throw new Error(`Not a UPI payment QR: "${raw.slice(0, 60)}${raw.length > 60 ? '…' : ''}"`);
}

function parseUpiUri(raw) {
  const qIndex = raw.indexOf('?');
  if (qIndex < 0) throw new Error('UPI QR has no parameters.');
  const params = new URLSearchParams(raw.slice(qIndex + 1));
  const fields = {};
  const extras = {};
  for (const [key, value] of params) {
    const k = key.toLowerCase(); // some generators emit uppercase keys
    if (FORM_KEYS.includes(k)) fields[k] = value.trim();
    else if (!DROP_KEYS.includes(k)) extras[k] = value;
  }
  if (!fields.pa || !VPA_RE.test(fields.pa)) throw new Error('UPI QR has no valid payee VPA (pa).');
  return { format: 'upi', raw, fields, extras };
}

/** Parse EMVCo TLV: 2-digit tag, 2-digit length, value. */
function tlv(s) {
  const out = {};
  let i = 0;
  while (i + 4 <= s.length) {
    const tag = s.slice(i, i + 2);
    const len = Number.parseInt(s.slice(i + 2, i + 4), 10);
    if (!Number.isFinite(len)) break;
    out[tag] = s.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}

function parseEmv(raw) {
  const top = tlv(raw);
  let pa = '';
  // Merchant account information templates are tags 26..51; find the one holding a VPA.
  for (let t = 26; t <= 51 && !pa; t++) {
    const tpl = top[String(t)];
    if (!tpl) continue;
    pa = Object.values(tlv(tpl)).find((v) => VPA_RE.test(v)) || '';
  }
  if (!pa) throw new Error('Bharat QR found, but it has no UPI VPA (card-only QR?).');

  const additional = top['62'] ? tlv(top['62']) : {};
  const fields = { pa };
  if (top['59']) fields.pn = top['59'].trim(); // merchant name
  if (top['54']) fields.am = top['54']; // transaction amount (dynamic QR)
  if (additional['08']) fields.tn = additional['08']; // purpose of transaction
  if (additional['05']) fields.tr = additional['05']; // reference label

  const extras = {};
  if (top['52'] && top['52'] !== '0000') extras.mc = top['52']; // merchant category code
  return { format: 'emv', fields, extras };
}
