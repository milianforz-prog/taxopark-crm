import { PDFDocument } from "npm:pdf-lib@1.17.1";
import JSZip from "npm:jszip@3.10.1";
import { contractPlainText, contractPreviewLines } from "./text.ts";
import type { ContractFields } from "./employer.ts";

export type GeneratedContract = {
  docx: Uint8Array;
  pdf: Uint8Array;
  png: Uint8Array;
  fileBase: string;
};

function safeFileBase(fullName: string): string {
  const slug = fullName.replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "").slice(0, 40);
  return `Trudovoy_dogovor_${slug || "driver"}`;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Минимальный DOCX (OOXML) с полным текстом договора. */
async function buildDocx(text: string): Promise<Uint8Array> {
  const paragraphs = text.split("\n").map((line) => {
    const t = escapeXml(line || " ");
    return `<w:p><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  }).join("");

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${paragraphs}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1134"/></w:sectPr></w:body>
</w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const zip = new JSZip();
  zip.file("[Content_Types].xml", contentTypes);
  zip.folder("_rels")!.file(".rels", rels);
  zip.folder("word")!.file("document.xml", documentXml);
  return await zip.generateAsync({ type: "uint8array" });
}

/** PDF: страницы-превью (PNG) + вложение contract.txt с полным текстом. */
async function buildPdfFromPngPages(pngs: Uint8Array[], fields: ContractFields, fullText: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const png of pngs) {
    const img = await doc.embedPng(png);
    const page = doc.addPage([img.width, img.height]);
    page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  }
  await doc.attach(new TextEncoder().encode(fullText), "contract.txt", {
    mimeType: "text/plain",
    description: `Трудовой договор — ${fields.full_name}`,
    creationDate: new Date(),
    modificationDate: new Date(),
  });
  return doc.save();
}

const FONT_5X7: Record<string, number[]> = {};

function initFont() {
  if (Object.keys(FONT_5X7).length) return;
  const g = (rows: string[]) => rows.map((r) => parseInt(r.padEnd(5, "0"), 2));
  const add = (ch: string, rows: string[]) => {
    FONT_5X7[ch] = g(rows);
  };
  add(" ", ["00000", "00000", "00000", "00000", "00000", "00000", "00000"]);
  const digitPatterns: Record<string, string[]> = {
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  };
  for (const [k, v] of Object.entries(digitPatterns)) add(k, v);
  const letters: Record<string, string[]> = {
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
    ",": ["00000", "00000", "00000", "00000", "00100", "01000", "10000"],
    ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
    "/": ["00001", "00010", "00100", "01000", "10000", "00000", "00000"],
    "№": ["10101", "10101", "11111", "10101", "11111", "10101", "10101"],
    "₽": ["11111", "10001", "11110", "10000", "11110", "10000", "10000"],
  };
  for (const [k, v] of Object.entries(letters)) {
    add(k, v);
    add(k.toLowerCase(), v);
  }
  const cyr: Record<string, string[]> = {
    А: letters.A, В: letters.B, Е: letters.E,
    К: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    М: ["10001", "11011", "10101", "10001", "10001", "10001", "10001"],
    Н: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    О: letters.O, Р: letters.P, С: letters.C, Т: letters.T,
    У: ["10001", "10001", "10001", "01111", "00001", "10001", "01110"],
    Х: ["10001", "01010", "00100", "00100", "00100", "01010", "10001"],
    И: ["10001", "10001", "10011", "10101", "11001", "10001", "10001"],
    Й: ["10101", "10001", "10011", "10101", "11001", "10001", "10001"],
    Л: ["00111", "00101", "00101", "00101", "00101", "10101", "01001"],
    Д: ["00100", "01010", "10001", "10001", "10001", "11111", "10001"],
    Г: ["11111", "10000", "10000", "10000", "10000", "10000", "10000"],
    З: ["01110", "10001", "00001", "00110", "00001", "10001", "01110"],
    Ж: ["10101", "10101", "01110", "00100", "01110", "10101", "10101"],
    П: ["11111", "10001", "10001", "10001", "10001", "10001", "10001"],
    Ф: ["00100", "01110", "10101", "10101", "01110", "00100", "00100"],
    Ц: ["10010", "10010", "10010", "10010", "10010", "11111", "00001"],
    Ч: ["10001", "10001", "10001", "01111", "00001", "00001", "00001"],
    Ш: ["10101", "10101", "10101", "10101", "10101", "10101", "11111"],
    Щ: ["10101", "10101", "10101", "10101", "10101", "11111", "00001"],
    Ъ: ["11000", "01000", "01110", "01001", "01001", "01001", "01110"],
    Ы: ["10001", "10001", "10001", "11101", "10011", "10001", "10001"],
    Ь: ["10000", "10000", "11110", "10001", "10001", "10001", "11110"],
    Э: ["01110", "10001", "00001", "00111", "00001", "10001", "01110"],
    Ю: ["10010", "10101", "11001", "10001", "11001", "10101", "10010"],
    Я: ["01111", "10001", "10001", "01111", "00101", "01001", "10001"],
    Ё: letters.E,
    Б: ["11111", "10000", "10000", "11110", "10001", "10001", "11110"],
  };
  for (const [k, v] of Object.entries(cyr)) {
    add(k, v);
    add(k.toLowerCase(), v);
  }
}

function glyph(ch: string): number[] {
  initFont();
  return FONT_5X7[ch] || FONT_5X7[ch.toUpperCase()] || FONT_5X7["."];
}

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, data.length);
  const body = new Uint8Array(4 + data.length);
  body.set(typeBytes, 0);
  body.set(data, 4);
  const crcBytes = new Uint8Array(4);
  new DataView(crcBytes.buffer).setUint32(0, crc32(body));
  const out = new Uint8Array(4 + body.length + 4);
  out.set(len, 0);
  out.set(body, 4);
  out.set(crcBytes, 4 + body.length);
  return out;
}

function adler32(data: Uint8Array): number {
  let a = 1, b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** Несжатый zlib (store) — достаточно для превью. */
function zlibStore(data: Uint8Array): Uint8Array {
  const blocks: Uint8Array[] = [];
  const max = 65535;
  for (let i = 0; i < data.length; i += max) {
    const chunk = data.subarray(i, Math.min(i + max, data.length));
    const last = i + max >= data.length ? 1 : 0;
    const block = new Uint8Array(5 + chunk.length);
    block[0] = last;
    block[1] = chunk.length & 0xff;
    block[2] = (chunk.length >> 8) & 0xff;
    block[3] = ~chunk.length & 0xff;
    block[4] = (~chunk.length >> 8) & 0xff;
    block.set(chunk, 5);
    blocks.push(block);
  }
  let total = 2 + 4;
  for (const b of blocks) total += b.length;
  const out = new Uint8Array(total);
  out[0] = 0x78;
  out[1] = 0x01;
  let o = 2;
  for (const b of blocks) {
    out.set(b, o);
    o += b.length;
  }
  new DataView(out.buffer).setUint32(o, adler32(data));
  return out;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  try {
    const cs = new CompressionStream("deflate");
    const stream = new Blob([data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer]).stream().pipeThrough(cs);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return zlibStore(data);
  }
}

async function encodePng(width: number, height: number, filtered: Uint8Array): Promise<Uint8Array> {
  const compressed = await deflate(filtered);
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const parts = [signature, pngChunk("IHDR", ihdr), pngChunk("IDAT", compressed), pngChunk("IEND", new Uint8Array())];
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** PNG-превью ключевых полей договора. */
export async function renderPreviewPngs(fields: ContractFields): Promise<Uint8Array[]> {
  const lines = contractPreviewLines(fields);
  const scale = 2;
  const pad = 16 * scale;
  const lineH = 10 * scale;
  const charW = 6 * scale;
  const width = 420 * scale;
  const maxLines = 22;
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += maxLines) pages.push(lines.slice(i, i + maxLines));
  if (!pages.length) pages.push([""]);

  const out: Uint8Array[] = [];
  for (const pageLines of pages) {
    const height = pad * 2 + pageLines.length * lineH;
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < rgb.length; i += 3) {
      rgb[i] = 0xf7;
      rgb[i + 1] = 0xf4;
      rgb[i + 2] = 0xee;
    }
    const setPx = (x: number, y: number, r: number, g: number, b: number) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const o = (y * width + x) * 3;
      rgb[o] = r;
      rgb[o + 1] = g;
      rgb[o + 2] = b;
    };
    pageLines.forEach((line, li) => {
      let x = pad;
      const y0 = pad + li * lineH;
      for (const ch of line) {
        const rows = glyph(ch);
        for (let row = 0; row < 7; row++) {
          const bits = rows[row] ?? 0;
          for (let col = 0; col < 5; col++) {
            if (bits & (1 << (4 - col))) {
              for (let dy = 0; dy < scale; dy++) {
                for (let dx = 0; dx < scale; dx++) {
                  setPx(x + col * scale + dx, y0 + row * scale + dy, 0x1a, 0x1a, 0x1a);
                }
              }
            }
          }
        }
        x += charW;
        if (x > width - pad) break;
      }
    });
    const raw = new Uint8Array((width * 3 + 1) * height);
    for (let y = 0; y < height; y++) {
      raw[y * (width * 3 + 1)] = 0;
      raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
    }
    out.push(await encodePng(width, height, raw));
  }
  return out;
}

export async function generateContractFiles(fields: ContractFields): Promise<GeneratedContract> {
  const text = contractPlainText(fields);
  const pngs = await renderPreviewPngs(fields);
  const [docx, pdf] = await Promise.all([
    buildDocx(text),
    buildPdfFromPngPages(pngs, fields, text),
  ]);
  return { docx, pdf, png: pngs[0], fileBase: safeFileBase(fields.full_name) };
}
