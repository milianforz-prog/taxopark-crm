import { PDFDocument, rgb } from "npm:pdf-lib@1.17.1";
import fontkit from "npm:@pdf-lib/fontkit@1.0.0";
import JSZip from "npm:jszip@3.10.1";
import { contractPlainText } from "./text.ts";
import type { ContractFields } from "./employer.ts";
import { CONTRACT_FONT_B64 } from "./font_b64.ts";

export type GeneratedContract = {
  docx: Uint8Array;
  pdf: Uint8Array;
  fileBase: string;
};

function safeFileBase(fullName: string): string {
  const slug = fullName.replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "").slice(0, 40);
  return `Trudovoy_dogovor_${slug || "driver"}`;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function loadContractFont(): Uint8Array {
  const bin = atob(CONTRACT_FONT_B64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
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

/** PDF A4 с кириллицей (Noto Sans). */
async function buildPdf(text: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(loadContractFont(), { subset: true });

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 50;
  const fontSize = 10;
  const lineHeight = 14;
  const maxWidth = pageWidth - margin * 2;

  const wrapLine = (line: string): string[] => {
    if (!line) return [""];
    const words = line.split(/\s+/);
    const out: string[] = [];
    let cur = "";
    for (const w of words) {
      const trial = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(trial, fontSize) <= maxWidth) {
        cur = trial;
      } else {
        if (cur) out.push(cur);
        if (font.widthOfTextAtSize(w, fontSize) > maxWidth) {
          let chunk = "";
          for (const ch of w) {
            const t2 = chunk + ch;
            if (font.widthOfTextAtSize(t2, fontSize) > maxWidth) {
              if (chunk) out.push(chunk);
              chunk = ch;
            } else chunk = t2;
          }
          cur = chunk;
        } else {
          cur = w;
        }
      }
    }
    if (cur) out.push(cur);
    return out.length ? out : [""];
  };

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  for (const raw of text.split("\n")) {
    for (const line of wrapLine(raw)) {
      if (y < margin + lineHeight) {
        page = doc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
      }
      page.drawText(line || " ", {
        x: margin,
        y,
        size: fontSize,
        font,
        color: rgb(0.1, 0.1, 0.1),
      });
      y -= lineHeight;
    }
  }
  return doc.save();
}

export async function generateContractFiles(fields: ContractFields): Promise<GeneratedContract> {
  const text = contractPlainText(fields);
  const [docx, pdf] = await Promise.all([buildDocx(text), buildPdf(text)]);
  return { docx, pdf, fileBase: safeFileBase(fields.full_name) };
}
