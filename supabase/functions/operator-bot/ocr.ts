/** Чтение текста с фото. Ключи и токены сюда не попадают. */
import { createWorker, PSM, type Worker } from "npm:tesseract.js@5.1.1";
import jpeg from "npm:jpeg-js@0.4.4";

let workerPromise: Promise<Worker> | null = null;

async function worker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const w = await createWorker("rus+eng");
      return w;
    })();
  }
  return workerPromise;
}

function decodeJpeg(bytes: Uint8Array): { width: number; height: number; data: Uint8Array } | null {
  try {
    const decoded = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
    if (!decoded?.width || !decoded?.height || !decoded.data) return null;
    return { width: decoded.width, height: decoded.height, data: decoded.data };
  } catch {
    return null;
  }
}

function cardCrop(bytes: Uint8Array): Uint8Array | null {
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
  const padX = Math.round((right - left) * 0.03);
  const padY = Math.round((bot - top) * 0.03);
  left = Math.max(0, left - padX);
  top = Math.max(0, top - padY);
  right = Math.min(width - 1, right + padX);
  bot = Math.min(height - 1, bot + padY);
  const cw = right - left + 1;
  const ch = bot - top + 1;
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const src = ((top + y) * width + left) * 4;
    out.set(data.subarray(src, src + cw * 4), y * cw * 4);
  }
  const encoded = jpeg.encode({ data: out, width: cw, height: ch }, 90);
  return encoded.data;
}

async function recognize(bytes: Uint8Array, psm: PSM): Promise<string> {
  const w = await worker();
  await w.setParameters({ tessedit_pageseg_mode: psm });
  const result = await w.recognize(bytes);
  return String(result?.data?.text || "");
}

export async function readImageText(bytes: Uint8Array): Promise<string> {
  const parts: string[] = [];
  try {
    parts.push(await recognize(bytes, PSM.SINGLE_BLOCK));
    parts.push(await recognize(bytes, PSM.SINGLE_COLUMN));
    parts.push(await recognize(bytes, PSM.AUTO));
    const crop = cardCrop(bytes);
    if (crop) parts.push(await recognize(crop, PSM.SINGLE_BLOCK));
  } catch (e) {
    console.error("ocr:", e instanceof Error ? e.message : "error");
  }
  return parts.join("\n");
}
