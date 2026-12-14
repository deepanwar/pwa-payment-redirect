// Payment app catalogue. Edit freely: this is the only place app-specific details live.
//
// android.package → used to build an intent:// URL that targets exactly that app.
// ios.scheme      → iOS has no shared `upi://` chooser; each app registers its own scheme.
//                   The query string (pa, pn, am, ...) is appended as-is.
//
// iOS schemes are the commonly used ones and are not officially documented by every app.
// Verify on a real device before relying on any of them.
export const APPS = [
  {
    id: 'gpay',
    name: 'Google Pay',
    android: { package: 'com.google.android.apps.nbu.paisa.user' },
    ios: { scheme: 'gpay://upi/pay' },
  },
  {
    id: 'phonepe',
    name: 'PhonePe',
    android: { package: 'com.phonepe.app' },
    ios: { scheme: 'phonepe://pay' },
  },
  {
    id: 'paytm',
    name: 'Paytm',
    android: { package: 'net.one97.paytm' },
    ios: { scheme: 'paytmmp://pay' },
  },
  {
    id: 'bhim',
    name: 'BHIM',
    android: { package: 'in.org.npci.upiapp' },
    ios: null, // no widely known iOS scheme
  },
  {
    id: 'cred',
    name: 'CRED',
    android: { package: 'com.dreamplug.androidapp' },
    ios: { scheme: 'credpay://upi/pay' },
  },
  {
    id: 'amazonpay',
    name: 'Amazon Pay',
    android: { package: 'in.amazon.mShop.android.shopping' },
    ios: null,
  },
];
