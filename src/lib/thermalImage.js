// Turns a set photo into crisp 1-bit black and white for a thermal label printer, so it doesn't depend on the printer
// driver's (often dim, muddy) grey-to-dots conversion.

// 1 would leave the mid-tones alone; higher prints them darker.
const MIDTONE_GAMMA = 1.6;

/**
 * gray: width × height luminance values 0-255. Stretches the levels so the photo uses the full black-to-white range,
 * adds `contrast` (1 = none) around the middle, then error-diffuses (Floyd–Steinberg) to pure 0 or 255.
 */
export function ditherGray(gray, width, height, contrast = 1.6) {
  const hist = new Uint32Array(256);
  for (const v of gray) hist[v]++;
  const percentile = (share) => {
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += hist[v];
      if (seen >= gray.length * share) return v;
    }
    return 255;
  };
  let lo = percentile(0.01);
  let hi = percentile(0.99);
  if (hi - lo < 32) {
    lo = 0;
    hi = 255;
  }

  const px = new Float32Array(gray.length);
  for (let i = 0; i < gray.length; i++) {
    const level = Math.min(1, Math.max(0, (gray[i] - lo) / (hi - lo)));
    const punched = Math.min(1, Math.max(0, (level - 0.5) * contrast + 0.5));
    // Light parts of a photo (white, red, light grey bricks) would all vanish; darkening the mid-tones keeps their shapes.
    px[i] = 255 * Math.pow(punched, MIDTONE_GAMMA);
  }

  const out = new Uint8Array(gray.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const old = px[i];
      const next = old < 128 ? 0 : 255;
      out[i] = next;
      const error = old - next;
      if (x + 1 < width) px[i + 1] += (error * 7) / 16;
      if (y + 1 < height) {
        if (x > 0) px[i + width - 1] += (error * 3) / 16;
        px[i + width] += (error * 5) / 16;
        if (x + 1 < width) px[i + width + 1] += (error * 1) / 16;
      }
    }
  }
  return out;
}

const cache = new Map();

/**
 * Loads an image and returns a black-and-white PNG data URL no bigger than `size` pixels either way (8 pixels per mm is
 * what a 203 dpi label printer prints). Rejects when the image can't be read, e.g. its server doesn't allow it.
 */
export function thermalPhoto(src, { contrast = 1.6, size = 360 } = {}) {
  const key = `${src}|${contrast}|${size}`;
  if (!cache.has(key)) {
    const pending = new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onerror = () => reject(new Error("Couldn't load the photo."));
      img.onload = () => {
        try {
          const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
          const width = Math.max(1, Math.round(img.naturalWidth * scale));
          const height = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.fillStyle = "white";
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const { data } = ctx.getImageData(0, 0, width, height);
          const gray = new Uint8Array(width * height);
          for (let i = 0; i < gray.length; i++) {
            gray[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
          }
          const bits = ditherGray(gray, width, height, contrast);
          for (let i = 0; i < bits.length; i++) {
            data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = bits[i];
            data[i * 4 + 3] = 255;
          }
          ctx.putImageData(new ImageData(data, width, height), 0, 0);
          resolve(canvas.toDataURL("image/png"));
        } catch (e) {
          reject(e);
        }
      };
      img.src = src;
    });
    pending.catch(() => cache.delete(key));
    cache.set(key, pending);
  }
  return cache.get(key);
}

/** Brightness of an RGBA pixel as it would look on white paper. */
const lumaOverWhite = (r, g, b, a) => (0.299 * r + 0.587 * g + 0.114 * b) * (a / 255) + 255 * (1 - a / 255);

/**
 * Pure black or white for each pixel: anything darker than `threshold` becomes black. A threshold above the middle (128)
 * turns the grey edge pixels of thin bars and small text black too, which is what makes barcodes print solid.
 */
export function hardenGray(gray, threshold = 180) {
  return Uint8Array.from(gray, (v) => (v < threshold ? 0 : 255));
}

/** Rewrites a canvas in place as pure black and white (see hardenGray). */
export function hardenCanvas(canvas, threshold = 180) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  const gray = new Uint8Array(data.length / 4);
  for (let i = 0; i < gray.length; i++) gray[i] = lumaOverWhite(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]);
  const bits = hardenGray(gray, threshold);
  for (let i = 0; i < bits.length; i++) {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = bits[i];
    data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

/** Resolves true if the browser can show the image at all (no cross-origin permission needed). */
export const canShow = (src) =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = src;
  });
