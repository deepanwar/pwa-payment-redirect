# PWA → UPI payment app redirect (POC)

An installable Vite PWA that tests whether an **installed PWA** on a phone can open
**installed UPI payment apps** (Google Pay, PhonePe, Paytm, …) and notice when the user comes back.

> ⚠️ Links open the real payment apps. Use your own VPA and ₹1.

## What it tests

| Button | URL form | Expected behaviour |
|---|---|---|
| Android: Any UPI app (`upi://`) | `upi://pay?pa=…` | Android shows a chooser of all installed UPI apps |
| Android: Any UPI app (`intent://`) | `intent://pay?…#Intent;scheme=upi;S.browser_fallback_url=…;end` | Chooser, or the fallback URL if no UPI app is installed |
| Android: specific app | `intent://…;package=com.phonepe.app;…` | Opens only that app, or the fallback URL if it isn't installed |
| iOS: specific app | `gpay://upi/pay?…`, `phonepe://pay?…`, … | Opens the app; does nothing if it isn't installed |

The page also:
- **Fallback timer.** If the page is still visible 2.5 s after the tap, it assumes the app didn't open.
- **Return detection.** It watches `visibilitychange`, `pageshow` and page load (in case the OS killed
  the PWA while you were away) and shows how long you were gone and the transaction ref.
  The payment app does **not** send a result back to the page; a real integration has to
  check the status on its server.
- **On-device event log.** The log is saved in `localStorage`, so you can debug on the phone without DevTools.
- **Environment chips.** They show the platform, standalone vs. browser tab, and whether the page is a secure context.
- **QR code** of the `upi://` link, so you can test from a desktop by scanning it with a phone.

### Merchant QR scanner

**Scan QR** opens the rear camera; **From image** decodes a photo or screenshot. Either one fills the form.

- **Formats:** plain `upi://pay?...` links and **Bharat QR** (EMVCo, starts with `000201`). For Bharat QR,
  the VPA comes from the merchant account templates (tags 26–51), along with the name (59), amount (54),
  reference (62/05), purpose (62/08) and merchant category code (52).
- **Scanned `upi://pay` QRs are sent exactly as read.** The QR text goes to the payment app byte for byte:
  same field order, same encoding, no `cu` added. A signed merchant QR therefore keeps a valid signature.
  The form is locked and only shows what the QR contains. **Edit details** unlocks it, and the link is
  then rebuilt from the form. Other `upi://` actions (e.g. `upi://mandate`) are rejected.
- **Bharat QR is converted.** It isn't a link, so it can't be sent as-is: its fields become a `upi://pay` link.
  Merchant parameters the form doesn't show (`mc`, `mode`, `orgid`, `sign`, `mid`, …) are kept and
  passed through, and a transaction ref from the QR is kept between attempts.
- **Amount:** static QRs carry no amount. When the QR is sent as-is, the payer enters it in the payment app;
  otherwise the cursor jumps to the amount field.
- **Decoder:** uses the native `BarcodeDetector` where it supports QR (Chrome on Android); otherwise `jsQR`,
  which is loaded only when needed (iOS Safari, Firefox, desktop).
- **Camera access:** needs HTTPS (GitHub Pages is fine). The camera is released when you cancel, after a
  successful scan, or when the app goes to the background.

App packages and iOS schemes are all in [src/apps.js](src/apps.js); edit that file to add or fix apps.
The iOS schemes are the commonly used ones, not officially documented. Check each one on a device.

## Run

```bash
npm install
npm run dev        # http://localhost:5173 (service worker enabled in dev too)
# or, closer to production:
npm run build && npm run preview   # http://localhost:4173
```

## Testing on a phone (requires HTTPS)

A service worker, and therefore installing the app, only works in a **secure context**: HTTPS, or `localhost`.
Opening `http://192.168.x.x:5173` from your phone loads the page, but you can't install it.

**Android, via USB (simplest, no HTTPS needed):**
1. Turn on USB debugging on the phone and plug it in.
2. In desktop Chrome, open `chrome://inspect/#devices`, then *Port forwarding…*, and map `5173` → `localhost:5173`.
3. On the phone's Chrome, open `http://localhost:5173`. Install it with the *Install app* button or the ⋮ menu → *Install app*.
4. Open the app from the home screen (the chip should say **Installed (standalone)**) and test.
   You also get full remote DevTools through `chrome://inspect`.

**Android or iOS, via an HTTPS tunnel:**
```bash
npm run dev
npx cloudflared tunnel --url http://localhost:5173   # or: ngrok http 5173
```
Open the `https://…trycloudflare.com` URL on the phone.
- Android: install from the Chrome menu.
- iOS (Safari): Share → *Add to Home Screen*, then open it from the home screen.

`allowedHosts: true` is already set in [vite.config.js](vite.config.js), so Vite accepts the tunnel hostname.

## What to look for

1. In the installed app (standalone), does each button leave the PWA and open the payment app with the
   payee, amount and note filled in?
2. After you return, does the blue "Back from …" banner appear? Check the log for `Page hidden` → `Returned`.
3. For an app that isn't installed: Android should hit the fallback URL (yellow banner). On iOS, the 2.5 s timer should fire.
4. Payments to a **personal** VPA may be blocked or flagged by some apps (Google Pay especially).
   That is a UPI risk policy, not a PWA limitation. Production flows use a verified merchant VPA
   through a payment gateway, which also gives you a webhook for the real payment status.

## Files

- [src/upi.js](src/upi.js): building and validating UPI links (`upi://`, `intent://`, iOS schemes)
- [src/qrparse.js](src/qrparse.js): parses UPI and Bharat QR text into form fields and extras
- [src/scanner.js](src/scanner.js): camera overlay and image decoding (BarcodeDetector / jsQR)
- [src/apps.js](src/apps.js): catalogue of payment apps (Android packages, iOS schemes)
- [src/main.js](src/main.js): UI, launching, fallback timer, return detection, install prompt, log
- [vite.config.js](vite.config.js): `vite-plugin-pwa` manifest and service worker
- [scripts/gen-icons.py](scripts/gen-icons.py): regenerates the placeholder icons (`npm run icons`, needs Pillow)
