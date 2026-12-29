/** Живое чтение фото. OCR идёт во внешнем воркере: у Edge лимит CPU 2 секунды, у воркера 30. */

function workerConfig(): { url: string; secret: string } | null {
  const url = (Deno.env.get("OPERATOR_OCR_URL") || "").trim();
  const secret = (Deno.env.get("OPERATOR_OCR_SECRET") || "").trim();
  if (!url || !secret) return null;
  return { url, secret };
}

async function callWorker(bytes: Uint8Array, mode: string): Promise<string> {
  const cfg = workerConfig();
  if (!cfg) throw new Error("worker not configured");
  const endpoint = `${cfg.url}${cfg.url.includes("?") ? "&" : "?"}mode=${encodeURIComponent(mode)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      authorization: `Bearer ${cfg.secret}`,
      "content-type": "application/octet-stream",
    },
    body: new Blob([new Uint8Array(bytes)]),
  });
  if (!res.ok) throw new Error(`worker HTTP ${res.status}`);
  const data = await res.json();
  if (!data?.ok) throw new Error("worker failed");
  return String(data?.text || "");
}

export async function readImageText(bytes: Uint8Array): Promise<string> {
  if (!workerConfig()) {
    console.error("ocr: worker not configured");
    return "";
  }
  const parts: string[] = [];
  try {
    await callWorker(new Uint8Array(), "warm");
  } catch (e) {
    console.error("ocr warm:", e instanceof Error ? e.message : "error");
  }
  for (const mode of ["psm6", "psm3", "crop"]) {
    try {
      const text = await callWorker(bytes, mode);
      if (text.trim()) parts.push(text);
    } catch (e) {
      console.error("ocr:", mode, e instanceof Error ? e.message : "error");
    }
  }
  return parts.join("\n");
}
