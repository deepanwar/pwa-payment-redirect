// Building UPI deep links. Spec: NPCI "UPI Linking Specs" (upi://pay?pa=...&pn=...).

export const VPA_RE = /^[\w.\-]{2,256}@[a-zA-Z][a-zA-Z0-9.\-]{1,64}$/;

export function validate({ pa, pn, am }) {
  const errors = [];
  if (!VPA_RE.test(pa)) errors.push('Payee VPA looks invalid (expected name@bank).');
  if (!pn.trim()) errors.push('Payee name is required.');
  if (am && !(Number(am) > 0)) errors.push('Amount must be a positive number.');
  return errors;
}

/**
 * The query string shared by every link form. Empty fields are omitted.
 * `extras` carries merchant parameters from a scanned QR (mc, mode, orgid, sign, ...)
 * that the form doesn't show; they are passed through unchanged.
 */
export function upiQuery({ pa, pn, am, tn, tr }, extras = {}) {
  const p = new URLSearchParams();
  p.set('pa', pa.trim());
  p.set('pn', pn.trim());
  if (am) p.set('am', Number(am).toFixed(2));
  p.set('cu', 'INR');
  if (tn) p.set('tn', tn.trim());
  if (tr) p.set('tr', tr.trim());
  for (const [k, v] of Object.entries(extras)) if (!p.has(k) && v) p.set(k, v);
  // URLSearchParams encodes spaces as "+" (some UPI apps show it literally) and "@" as "%40"
  // (some apps fail to decode it in the VPA). Use %20 and a literal "@" instead.
  return p.toString().replace(/\+/g, '%20').replace(/%40/g, '@');
}

/** Plain scheme link. Android shows a chooser of all installed UPI apps. */
export const upiLink = (q) => `upi://pay?${q}`;

/**
 * Android intent:// link. With a package it opens only that app.
 * fallbackUrl is where Chrome navigates if no app can handle the intent.
 */
export function intentLink(q, { pkg, fallbackUrl } = {}) {
  let s = `intent://pay?${q}#Intent;scheme=upi;`;
  if (pkg) s += `package=${pkg};`;
  if (fallbackUrl) s += `S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};`;
  return s + 'end';
}

/** iOS per-app scheme link. */
export const iosLink = (scheme, q) => `${scheme}?${q}`;
