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

function cardCrop(bytes) {
  const img = decodeJpeg(bytes);
  if (!img) return null;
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
  const cw = right - left + 1;
  const ch = bot - top + 1;
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const src = ((top + y) * width + left) * 4;
    out.set(data.subarray(src, src + cw * 4), y * cw * 4);
  }
  return encodeJpeg(cw, ch, out);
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
    return crop ? recognize(crop, 6) : "";
  }
  const parts = [];
  parts.push(await recognize(bytes, 6));
  parts.push(await recognize(bytes, 3));
  const crop = cardCrop(bytes);
  if (crop) parts.push(await recognize(crop, 6));
  return parts.join("\n");
}
