import { hex, ticketHash, parks, normalizedLanguage, safeQuestion, validated, table, topics } from "./protocol.ts";
export function config(park, get = (k)=>Deno.env.get(k)) {
  const enabled = (get("PARK_GROK_PARKS") ?? "").split(",").map((x)=>x.trim());
  if (!parks.includes(park) || !enabled.includes(park)) return null;
  const url = get("PARK_GROK_WEBHOOK")?.trim() || "";
  const key = get("PARK_GROK_AUTH")?.trim().replace(/^(?:authorization:\s*)?bearer\s+/i, "") || "";
  if (!/^https:\/\/api2\.cursor\.sh\/automations\/webhook\/[a-zA-Z0-9_-]+\/?$/.test(url) || !/^[a-zA-Z0-9._~+\/=-]{16,512}$/.test(key)) return null;
  return {
    url,
    key
  };
}
const prefix = {
  halva: "hv",
  intercity2: "i2",
  amira: "amira",
  finik: "finik",
  jigit: "jigit",
  imperia: "imperia"
};
export async function history(sb, park, chat, event) {
  if (!parks.includes(park) || !Number.isSafeInteger(chat) || chat <= 0 || !Number.isSafeInteger(Number(event))) return [];
  const { data, error } = await sb.from(prefix[park] + "_messages").select("body,thread_key,driver_id,driver_tg_message_id").eq("driver_telegram_id", chat).eq("direction", "in").lte("driver_tg_message_id", Number(event)).gte("created_at", new Date(Date.now() - 300_000).toISOString()).order("driver_tg_message_id", {
    ascending: false
  }).limit(3);
  if (error || !data?.length) return [];
  const [current, ...past] = data;
  if (!current.thread_key || !current.driver_id || String(current.driver_tg_message_id) !== event) return [];
  const previous = [];
  for (const row of past){
    if (current.driver_id !== row.driver_id || current.thread_key !== row.thread_key || Number(row.driver_tg_message_id) >= Number(event)) break;
    const text = safeQuestion(row.body);
    if (!text) break;
    previous.unshift(text);
  }
  return previous;
}
export async function askGrok(sb, park, id, chat, event, body, language, runtime = {
  get: (k)=>Deno.env.get(k),
  fetch,
  wait: (ms)=>new Promise((ok)=>setTimeout(ok, ms))
}) {
  const cfg = config(park, runtime.get);
  const question = safeQuestion(body);
  if (!cfg || !question || !Number.isSafeInteger(chat) || chat <= 0) return null;
  const ticket = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await ticketHash(ticket);
  const jobs = ()=>sb.from(table);
  const until = Date.now() + 55_000;
  let created = false;
  try {
    const previous = await history(sb, park, chat, event);
    const { error } = await jobs().insert({
      ticket_hash: hash,
      request_id: id
    });
    if (error) return null;
    created = true;
    const queued = await runtime.fetch(cfg.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(6000),
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + cfg.key
      },
      body: JSON.stringify({
        version: "dispatch-v1",
        ticket,
        language: normalizedLanguage(language),
        question,
        history: previous
      })
    });
    if (!queued.ok) return null;
    for(let i = 0; i < 18 && Date.now() < until; i++){
      await runtime.wait(i < 4 ? 1800 : 3300);
      if (Date.now() >= until) return null;
      const { data, error } = await jobs().select("answer,topic").eq("request_id", id).eq("ticket_hash", hash).maybeSingle();
      if (error || !data) return null;
      if (data.topic == null) continue;
      const a = validated(data.topic, data.answer);
      if (!a || a.topic === "staff") return null;
      return {
        topic: 100 + topics.indexOf(a.topic),
        text: a.text,
        model: "grok-build-4.7"
      };
    }
    return null;
  } catch  {
    return null;
  } finally{
    if (created) try {
      await jobs().delete().eq("ticket_hash", hash).eq("request_id", id);
      await jobs().delete().lt("expires_at", new Date().toISOString());
    } catch  {
      console.warn("dispatch cleanup deferred");
    }
  }
}
