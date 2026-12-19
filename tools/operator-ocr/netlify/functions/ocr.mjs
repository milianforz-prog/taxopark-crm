import { readImageText, warmEngine } from "../../ocr-engine.mjs";

function unauthorized() {
  return new Response("forbidden", { status: 403 });
}

export default async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  const expected = String(process.env.OPERATOR_OCR_SECRET || "");
  const got = String(req.headers.get("authorization") || "");
  if (!expected || got !== `Bearer ${expected}`) return unauthorized();
  const mode = new URL(req.url).searchParams.get("mode") || "psm6";
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (mode !== "warm" && (bytes.length < 32 || bytes.length > 8_000_000)) {
    return Response.json({ ok: false, error: "bad image" }, { status: 400 });
  }
  const started = Date.now();
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      // Сразу отдаём пробел, иначе шлюз обрывает ответ через 30 секунд без данных.
      controller.enqueue(encoder.encode(" "));
      try {
        if (mode === "warm") await warmEngine();
        const text = mode === "warm" ? "" : await readImageText(bytes, mode);
        console.log("ocr done", Date.now() - started, text.trim().length);
        controller.enqueue(encoder.encode(JSON.stringify({ ok: true, text })));
      } catch (e) {
        const message = e instanceof Error ? e.message : "error";
        console.error("ocr worker:", message);
        controller.enqueue(encoder.encode(JSON.stringify({ ok: false, error: "ocr failed" })));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/json" } });
};
