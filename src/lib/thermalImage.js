// Turns a set photo into crisp 1-bit black and white for a thermal label printer, so it doesn't depend on the printer
// driver's (often dim, muddy) grey-to-dots conversion.

// Tuned by eye on real set photos: sharpening keeps panel lines and faces, which a plain threshold of a mostly-white
// photo (white ships, light grey bricks) would otherwise lose.
export const PHOTO_LOOK = { sharpen: 1.8, blurSigma: 2, contrast: 1.3, gamma: 1.3 };

/** Gaussian blur of a width × height float image (separable, edges repeated). */
function gaussianBlur(src, width, height, sigma) {
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const kernel = new Float32Array(radius * 2 + 1);
  let total = 0;
  for (let k = -radius; k <= radius; k++) total += kernel[k + radius] = Math.exp(-(k * k) / (2 * sigma * sigma));
  for (let k = 0; k < kernel.length; k++) kernel[k] /= total;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += src[y * width + Math.min(width - 1, Math.max(0, x + k))] * kernel[k + radius];
      tmp[y * width + x] = sum;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += tmp[Math.min(height - 1, Math.max(0, y + k)) * width + x] * kernel[k + radius];
      out[y * width + x] = sum;
    }
  }
  return out;
}

/**
 * gray: width × height luminance values 0-255. Sharpens (unsharp mask), stretches the levels so the photo uses the full
 * black-to-white range, adds contrast and darkens the mid-tones, then error-diffuses (Floyd–Steinberg) to pure 0 or 255.
 */
export function ditherGray(gray, width, height, look = PHOTO_LOOK) {
  const { sharpen, blurSigma, contrast, gamma } = { ...PHOTO_LOOK, ...look };
  const sharp = new Float32Array(gray.length);
  if (sharpen > 0) {
    const blurred = gaussianBlur(Float32Array.from(gray), width, height, blurSigma);
    for (let i = 0; i < gray.length; i++) sharp[i] = Math.min(255, Math.max(0, gray[i] + sharpen * (gray[i] - blurred[i])));
  } else {
    sharp.set(gray);
  }

  const hist = new Uint32Array(256);
  for (const v of sharp) hist[Math.round(v)]++;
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
    const level = Math.min(1, Math.max(0, (sharp[i] - lo) / (hi - lo)));
    const punched = Math.min(1, Math.max(0, (level - 0.5) * contrast + 0.5));
    px[i] = 255 * Math.pow(punched, gamma);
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
 * The box (with a small margin) that holds everything darker than near-white, so a photo's empty border can be trimmed.
 * Falls back to the whole image when it's blank.
 */
export function contentBounds(gray, width, height, { threshold = 245, margin = 0.03 } = {}) {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (gray[y * width + x] < threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { x: 0, y: 0, width, height };
  const pad = Math.round(Math.max(width, height) * margin);
  const x = Math.max(0, minX - pad);
  const y = Math.max(0, minY - pad);
  return { x, y, width: Math.min(width, maxX + pad + 1) - x, height: Math.min(height, maxY + pad + 1) - y };
}

/**
 * Loads an image and returns a black-and-white PNG data URL no bigger than `size` pixels either way (8 pixels per mm is
 * what a 203 dpi label printer prints). Rejects when the image can't be read, e.g. its server doesn't allow it.
 */
export function thermalPhoto(src, { size = 360 } = {}) {
  const key = `${src}|${size}`;
  if (!cache.has(key)) {
    const pending = new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onerror = () => reject(new Error("Couldn't load the photo."));
      img.onload = () => {
        try {
          // Trim the empty margin around the set first so the model fills the photo box.
          const probeScale = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
          const probeW = Math.max(1, Math.round(img.naturalWidth * probeScale));
          const probeH = Math.max(1, Math.round(img.naturalHeight * probeScale));
          const probe = document.createElement("canvas");
          probe.width = probeW;
          probe.height = probeH;
          const pctx = probe.getContext("2d", { willReadFrequently: true });
          pctx.fillStyle = "white";
          pctx.fillRect(0, 0, probeW, probeH);
          pctx.drawImage(img, 0, 0, probeW, probeH);
          const probeData = pctx.getImageData(0, 0, probeW, probeH).data;
          const probeGray = new Uint8Array(probeW * probeH);
          for (let i = 0; i < probeGray.length; i++) {
            probeGray[i] = Math.round(0.299 * probeData[i * 4] + 0.587 * probeData[i * 4 + 1] + 0.114 * probeData[i * 4 + 2]);
          }
          const box = contentBounds(probeGray, probeW, probeH);
          const sx = box.x / probeScale;
          const sy = box.y / probeScale;
          const sw = box.width / probeScale;
          const sh = box.height / probeScale;

          const scale = Math.min(size / sw, size / sh);
          const width = Math.max(1, Math.round(sw * scale));
          const height = Math.max(1, Math.round(sh * scale));
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.fillStyle = "white";
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
          const { data } = ctx.getImageData(0, 0, width, height);
          const gray = new Uint8Array(width * height);
          for (let i = 0; i < gray.length; i++) {
            gray[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
          }
          const bits = ditherGray(gray, width, height);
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
