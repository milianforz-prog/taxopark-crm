/** OCR одного фото. Вызывается воркером, не Edge-функцией бота. */
import { createRequire } from "node:module";
import { gunzipSync } from "node:zlib";
import jpeg from "jpeg-js";

const require = createRequire(import.meta.url);

const LANG_URL = {
  rus: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/rus/4.0.0_best_int/rus.traineddata.gz",
  eng: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
};

let enginePromise = null;

async function loadLang(name) {
  const { readFile } = await import("node:fs/promises");
  const candidates = [
    new URL(`./tessdata/${name}.traineddata`, import.meta.url),
    new URL(`../tessdata/${name}.traineddata`, import.meta.url),
    `/var/task/tessdata/${name}.traineddata`,
    `${process.cwd()}/tessdata/${name}.traineddata`,
  ];
  for (const candidate of candidates) {
    try {
      return await readFile(candidate);
    } catch {
      // следующий путь
    }
  }
  const res = await fetch(LANG_URL[name]);
  if (!res.ok) throw new Error(`lang ${name} HTTP ${res.status}`);
  const gz = Buffer.from(await res.arrayBuffer());
  return gunzipSync(gz);
}

async function engine() {
  if (!enginePromise) {
    enginePromise = (async () => {
      const imported = require("tesseract.js-core/tesseract-core-lstm.js");
      const factory = imported.default || imported;
      const mod = await factory();
      mod.FS.writeFile("rus.traineddata", await loadLang("rus"));
      mod.FS.writeFile("eng.traineddata", await loadLang("eng"));
      const api = new mod.TessBaseAPI();
      const rc = api.Init(null, "rus+eng");
      if (rc !== 0) throw new Error("tesseract init");
      return { mod, api };
    })();
  }
  return enginePromise;
}

function decodeJpeg(bytes) {
  try {
    const decoded = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
    if (!decoded?.width || !decoded?.height || !decoded.data) return null;
    return decoded;
  } catch {
    return null;
  }
}

function encodeJpeg(width, height, data) {
  return jpeg.encode({ data, width, height }, 90).data;
}

function cardBounds(img) {
  const { width, height, data } = img;
  const row = new Float32Array(height);
  const col = new Float32Array(width);
  for (let y = 0; y < height; y++) {
    let hit = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i] > 150 && data[i + 1] > 150 && data[i + 2] > 140) {
        hit++;
        col[x]++;
      }
    }
    row[y] = hit / width;
  }
  for (let x = 0; x < width; x++) col[x] /= height;
  let top = 0, bot = height - 1, left = 0, right = width - 1;
  while (top < height && row[top] < 0.18) top++;
  while (bot > top && row[bot] < 0.18) bot--;
  while (left < width && col[left] < 0.12) left++;
  while (right > left && col[right] < 0.12) right--;
  if (right - left < width * 0.25 || bot - top < height * 0.2) return null;
  return { left, top, right, bottom: bot };
}

function cropImage(img, box) {
  const cw = box.right - box.left + 1;
  const ch = box.bottom - box.top + 1;
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const src = ((box.top + y) * img.width + box.left) * 4;
    out.set(img.data.subarray(src, src + cw * 4), y * cw * 4);
  }
  return { width: cw, height: ch, data: out };
}

function contrastGray(img) {
  const gray = new Uint8Array(img.width * img.height);
  let min = 255;
  let max = 0;
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    const y = Math.round(0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]);
    gray[p] = y;
    if (y < min) min = y;
    if (y > max) max = y;
  }
  const span = Math.max(1, max - min);
  const out = new Uint8Array(img.width * img.height * 4);
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    const y = Math.round(((gray[p] - min) * 255) / span);
    out[i] = y;
    out[i + 1] = y;
    out[i + 2] = y;
    out[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}

function upscale(img, factor) {
  const width = img.width * factor;
  const height = img.height * factor;
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(img.height - 1, y / factor);
    const y0 = Math.floor(sy);
    const y1 = Math.min(img.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = Math.min(img.width - 1, x / factor);
      const x0 = Math.floor(sx);
      const x1 = Math.min(img.width - 1, x0 + 1);
      const fx = sx - x0;
      const di = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const p00 = img.data[(y0 * img.width + x0) * 4 + c];
        const p10 = img.data[(y0 * img.width + x1) * 4 + c];
        const p01 = img.data[(y1 * img.width + x0) * 4 + c];
        const p11 = img.data[(y1 * img.width + x1) * 4 + c];
        const top = p00 + (p10 - p00) * fx;
        const bot = p01 + (p11 - p01) * fx;
        out[di + c] = Math.round(top + (bot - top) * fy);
      }
      out[di + 3] = 255;
    }
  }
  return { width, height, data: out };
}

function cardCrop(bytes) {
  const img = decodeJpeg(bytes);
  if (!img) return null;
  const box = cardBounds(img);
  const card = box ? cropImage(img, box) : img;
  // Слабое фото прав: контраст и увеличение, иначе номер DL0163484 читается как DLO63484.
  const prepared = upscale(contrastGray(card), 3);
  return encodeJpeg(prepared.width, prepared.height, prepared.data);
}

async function recognize(bytes, psm) {
  const { mod, api } = await engine();
  api.SetPageSegMode(psm);
  const ptr = mod._malloc(bytes.length);
  mod.HEAPU8.set(bytes, ptr);
  const pix = mod._pixReadMem(ptr, bytes.length);
  mod._free(ptr);
  if (!pix) return "";
  api.SetImage(pix);
  return String(api.GetUTF8Text() || "");
}

export async function warmEngine() {
  await engine();
}

export async function readImageText(bytes, mode = "full") {
  if (mode === "warm") {
    await engine();
    return "";
  }
  if (mode === "psm6") return recognize(bytes, 6);
  if (mode === "psm3") return recognize(bytes, 3);
  if (mode === "crop") {
    const crop = cardCrop(bytes);
    // psm 3 на увеличенной карточке укладывается в 30 секунд и читает фамилию целиком.
    return crop ? recognize(crop, 3) : "";
  }
  const parts = [];
  parts.push(await recognize(bytes, 6));
  parts.push(await recognize(bytes, 3));
  const crop = cardCrop(bytes);
  if (crop) parts.push(await recognize(crop, 6));
  return parts.join("\n");
}
