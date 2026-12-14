// QR scanning from the camera or from an image file.
//
// Uses the native BarcodeDetector where it supports QR (Chrome on Android) and falls back
// to jsQR (iOS Safari, Firefox, desktop). jsQR is loaded only when it is actually needed.

let jsQRPromise = null;
const loadJsQR = () => (jsQRPromise ??= import('jsqr').then((m) => m.default));

let nativeDetectorPromise = null;
function getNativeDetector() {
  nativeDetectorPromise ??= (async () => {
    if (!('BarcodeDetector' in window)) return null;
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      return formats.includes('qr_code') ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
    } catch {
      return null;
    }
  })();
  return nativeDetectorPromise;
}

/** Decoder name for the log: 'BarcodeDetector' or 'jsQR'. */
export async function decoderName() {
  return (await getNativeDetector()) ? 'BarcodeDetector' : 'jsQR';
}

const MAX_SIDE = 800; // downscale big frames/photos before jsQR: faster, still accurate

/** Draw a video/image source to a canvas (downscaled) and return its ImageData. */
function toImageData(source, w, h, canvas) {
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** Try to decode one frame/image. Returns the QR text or null. */
async function detect(source, w, h, canvas, thorough) {
  const native = await getNativeDetector();
  if (native) {
    const codes = await native.detect(source);
    return codes[0]?.rawValue ?? null;
  }
  const jsQR = await loadJsQR();
  const img = toImageData(source, w, h, canvas);
  const code = jsQR(img.data, img.width, img.height, {
    inversionAttempts: thorough ? 'attemptBoth' : 'dontInvert',
  });
  return code?.data ?? null;
}

/** Decode a QR from an image File (gallery / screenshot). Returns text or null. */
export async function scanImageFile(file) {
  const bitmap = await createImageBitmap(file);
  try {
    return await detect(bitmap, bitmap.width, bitmap.height, document.createElement('canvas'), true);
  } finally {
    bitmap.close?.();
  }
}

/**
 * Open a full-screen camera scanner. Resolves with the QR text, or null if cancelled.
 * Rejects if the camera can't be opened (no permission, no camera, insecure context).
 */
export function scanWithCamera() {
  return new Promise(async (resolve, reject) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      reject(new Error('Camera API unavailable (needs HTTPS or localhost).'));
      return;
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (err) {
      const msg =
        err.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow it in site settings, or use "From image".'
          : err.name === 'NotFoundError'
            ? 'No camera found. Use "From image" instead.'
            : `Could not open camera: ${err.message}`;
      reject(new Error(msg));
      return;
    }

    const overlay = document.createElement('div');
    overlay.className = 'scanner';
    overlay.innerHTML = `
      <video playsinline muted autoplay></video>
      <div class="scanner-frame"></div>
      <p class="scanner-hint">Point the camera at a UPI / Bharat QR code</p>
      <button type="button" class="scanner-close">Cancel</button>`;
    document.body.append(overlay);
    const video = overlay.querySelector('video');
    video.srcObject = stream;

    let done = false;
    const canvas = document.createElement('canvas');
    const finish = (result) => {
      if (done) return;
      done = true;
      stream.getTracks().forEach((t) => t.stop());
      overlay.remove();
      document.removeEventListener('visibilitychange', onHidden);
      resolve(result);
    };
    const onHidden = () => document.visibilityState === 'hidden' && finish(null);
    document.addEventListener('visibilitychange', onHidden); // release the camera if the app is backgrounded
    overlay.querySelector('.scanner-close').addEventListener('click', () => finish(null));

    let last = 0;
    const tick = async (now) => {
      if (done) return;
      // ~6 decodes/sec is plenty and keeps phones cool.
      if (now - last > 160 && video.readyState >= video.HAVE_ENOUGH_DATA) {
        last = now;
        try {
          const text = await detect(video, video.videoWidth, video.videoHeight, canvas, false);
          if (text) {
            navigator.vibrate?.(60);
            finish(text);
            return;
          }
        } catch {
          /* transient decode errors: keep scanning */
        }
      }
      requestAnimationFrame(tick);
    };
    video.play().catch(() => {}).finally(() => requestAnimationFrame(tick));
  });
}
