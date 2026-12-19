// Операторский Telegram-бот владельца. Отдельная функция.
// Не трогает webhook и код ботов парков.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const OWNER_PHONE_KEY = "9919914599";
const I2_PARK_ID = "576dce06-1855-4ef4-9ad3-898e4c45805a";
const MASHA_PARK_ID = "42d1e30f-0b0b-48f5-9135-ec4a825a22b4";

const PHONE_KB = {
  keyboard: [[{ text: "Отправить номер телефона", request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

type ParkStat = {
  park_id: string;
  name: string;
  active: boolean;
  working: number;
  not_working: number;
  fired: number;
  balance_open: number;
  active_shifts: number;
  has_client: boolean;
  has_api: boolean;
};

let settings: { token: string; webhook_secret: string } | null = null;

function envTrim(name: string): string {
  return (Deno.env.get(name) || "").trim();
}

async function ensureBotSettings() {
  if (settings) return;
  let token = "";
  let webhookSecret = "";
  const { data, error } = await sb.rpc("operator_bot_settings").maybeSingle();
  if (!error && data) {
    const row = data as { token?: string | null; webhook_secret?: string | null };
    token = String(row.token ?? "").trim();
    webhookSecret = String(row.webhook_secret ?? "").trim();
  }
  if (!token) token = envTrim("operator_bot_token");
  if (!webhookSecret) webhookSecret = envTrim("operator_bot_webhook_secret");
  if (!token || !webhookSecret) throw new Error("not configured");
  settings = { token, webhook_secret: webhookSecret };
}

async function tg(method: string, params: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${settings!.token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!data.ok) console.error(`telegram ${method}:`, data.description);
  return data;
}

function send(chat: number, text: string, markup?: unknown) {
  const params: Record<string, unknown> = {
    chat_id: chat,
    text,
    disable_web_page_preview: true,
  };
  if (markup != null) params.reply_markup = markup;
  return tg("sendMessage", params);
}

function phoneKey(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

function shortName(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("маша")) return "Маша Босс";
  if (n.includes("интерсити 2") || n.includes("интерсити2")) return "Интерсити 2";
  if (n.includes("джигит")) return "Джигит";
  if (n.includes("амир")) return "Амира";
  if (n.includes("финик")) return "Финик";
  if (n.includes("халва")) return "Халва";
  if (n.includes("импер")) return "Империя";
  if (n.includes("караван")) return "Караван";
  return name;
}

function money(n: number): string {
  return `${Number(n || 0).toLocaleString("ru-RU", { maximumFractionDigits: 2 })} ₽`;
}

function missingKeys(park: ParkStat): string[] {
  const missing: string[] = [];
  if (!park.has_client) missing.push("client_id");
  if (!park.has_api) missing.push("api_key");
  return missing;
}

async function loadStats(): Promise<ParkStat[]> {
  const { data, error } = await sb.rpc("operator_park_stats");
  if (error) throw error;
  return (data || []) as ParkStat[];
}

async function ownerTelegramId(): Promise<number | null> {
  const { data } = await sb.from("operator_owner").select("telegram_id").eq("id", 1).maybeSingle();
  const id = Number(data?.telegram_id);
  return Number.isFinite(id) && id > 0 ? id : null;
}

async function askContact(chat: number) {
  await send(
    chat,
    "Этот бот только для владельца. Нажмите кнопку и отправьте свой номер телефона.",
    PHONE_KB,
  );
}

function findPark(parks: ParkStat[], text: string): ParkStat | null {
  const raw = text.toLowerCase().replace(/ё/g, "е");
  const aliases: Array<[string, (p: ParkStat) => boolean]> = [
    ["интерсити 2", (p) => p.park_id === I2_PARK_ID],
    ["интерсити2", (p) => p.park_id === I2_PARK_ID],
    ["маша", (p) => p.park_id === MASHA_PARK_ID],
    ["джигит", (p) => shortName(p.name) === "Джигит"],
    ["амир", (p) => shortName(p.name) === "Амира"],
    ["финик", (p) => shortName(p.name) === "Финик"],
    ["халва", (p) => shortName(p.name) === "Халва"],
    ["импер", (p) => shortName(p.name) === "Империя"],
    ["караван", (p) => shortName(p.name) === "Караван"],
  ];
  for (const [alias, match] of aliases) {
    if (raw.includes(alias)) {
      const hit = parks.find(match);
      if (hit) return hit;
    }
  }
  const hits = parks.filter((p) => raw.includes(p.name.toLowerCase().replace(/ё/g, "е")));
  return hits.length === 1 ? hits[0] : null;
}

function wantsThisPark(text: string): boolean {
  return /этот парк|этом парке|этого парка/.test(text.toLowerCase().replace(/ё/g, "е"));
}

async function lastPark(parks: ParkStat[]): Promise<ParkStat | null> {
  const { data } = await sb.from("operator_state").select("last_park_id").eq("id", 1).maybeSingle();
  if (!data?.last_park_id) return null;
  return parks.find((p) => p.park_id === data.last_park_id) || null;
}

async function rememberPark(parkId: string) {
  await sb.from("operator_state").upsert({ id: 1, last_park_id: parkId });
}

function statLine(park: ParkStat): string {
  const missing = missingKeys(park);
  const keys = missing.length ? `ключей нет: ${missing.join(", ")}` : "ключи на месте";
  const sync = park.active ? "синхронизация включена" : "синхронизация выключена";
  return [
    `${shortName(park.name)} — ${sync}, ${keys}`,
    `Активные водители: ${park.working}`,
    `Не работают: ${park.not_working}`,
    `Активные смены: ${park.active_shifts}`,
    `Баланс незакрытых водителей: ${money(Number(park.balance_open))}`,
  ].join("\n");
}

async function replyStats(chat: number, park: ParkStat | null) {
  const parks = await loadStats();
  if (park) {
    await rememberPark(park.park_id);
    await send(chat, statLine(park));
    return;
  }
  const lines = ["Сводка по паркам.", ""];
  for (const row of parks) {
    lines.push(statLine(row), "");
  }
  await send(chat, lines.join("\n").trim());
}

async function setParkSync(chat: number, park: ParkStat, active: boolean) {
  await rememberPark(park.park_id);
  const missing = missingKeys(park);
  if (missing.length) {
    await send(
      chat,
      `Парк «${shortName(park.name)}» не трогал. Не хватает сохранённых данных: ${missing.join(", ")}.`,
    );
    return;
  }
  if (park.park_id === I2_PARK_ID) {
    await send(chat, "Интерсити 2 можно только читать. Синхронизацию этого парка не менял.");
    return;
  }
  if (park.park_id === MASHA_PARK_ID) {
    await send(chat, "Маша Босс не включаю и не выключаю этим ботом. Парк не менял.");
    return;
  }
  if (park.active === active) {
    await send(
      chat,
      `Парк «${shortName(park.name)}» уже ${active ? "подключён" : "отключён"}: синхронизация ${active ? "включена" : "выключена"}. Ключи парка на месте.`,
    );
    return;
  }
  const { error } = await sb.from("parks").update({ active }).eq("id", park.park_id);
  if (error) {
    await send(chat, `Не удалось изменить парк «${shortName(park.name)}».`);
    console.error("set park active:", error.message);
    return;
  }
  await send(
    chat,
    active
      ? `Подключил парк «${shortName(park.name)}»: синхронизация CRM включена. Ключи взяты из уже сохранённых, новые не создавал.`
      : `Отключил парк «${shortName(park.name)}»: синхронизация CRM выключена. Боты парков не трогал.`,
  );
}

async function resolvePark(text: string): Promise<ParkStat | null | "ask"> {
  const parks = await loadStats();
  const named = findPark(parks, text);
  if (named) return named;
  if (wantsThisPark(text)) {
    const prev = await lastPark(parks);
    return prev || "ask";
  }
  return null;
}

async function handleOwnerText(chat: number, text: string) {
  const trimmed = text.trim();
  const low = trimmed.toLowerCase().replace(/ё/g, "е");
  if (!trimmed || trimmed === "/start" || trimmed === "/help") {
    await send(
      chat,
      [
        "Оператор парков.",
        "Можно прислать документ или текст.",
        "«статистика» — сводка по всем паркам.",
        "«статистика Халва» — один парк.",
        "«подключи парк Амира» или «отключи парк Финик».",
        "«этот парк» берёт последний названный парк.",
      ].join("\n"),
      { remove_keyboard: true },
    );
    return;
  }

  const connect = /(подключ|включи)/.test(low);
  const disconnect = /(отключ|выключ)/.test(low);
  if (connect || disconnect) {
    const park = await resolvePark(trimmed);
    if (park === "ask" || !park) {
      await send(chat, "Назовите парк: Амира, Джигит, Финик, Халва, Империя, Караван, Интерсити 2 или Маша Босс.");
      return;
    }
    await setParkSync(chat, park, connect && !disconnect);
    return;
  }

  if (/статист|сводк|баланс|смен/.test(low)) {
    const park = await resolvePark(trimmed);
    if (park === "ask") {
      await send(chat, "Сначала назовите парк или напишите «статистика» для сводки.");
      return;
    }
    await replyStats(chat, park);
    return;
  }

  const named = await resolvePark(trimmed);
  if (named && named !== "ask") {
    await rememberPark(named.park_id);
    await send(chat, `Парк «${shortName(named.name)}» запомнил. Напишите «статистика», «подключи» или «отключи».`);
    return;
  }

  await send(chat, "Не понял. Напишите «статистика», «подключи парк …» или «отключи парк …». Документ тоже можно прислать.");
}

async function saveDocument(tgId: number, fileId: string, fileName: string, mime: string, caption: string) {
  const { error } = await sb.from("operator_documents").insert({
    telegram_id: tgId,
    file_id: fileId,
    file_name: fileName || null,
    mime_type: mime || null,
    caption: caption || null,
  });
  if (error) throw error;
}

async function onMessage(msg: any) {
  if (msg.chat?.type !== "private") return;
  const chat = Number(msg.chat.id);
  const tgId = Number(msg.from?.id);
  if (!Number.isFinite(chat) || !Number.isFinite(tgId)) return;

  const bound = await ownerTelegramId();

  if (msg.contact) {
    if (bound && bound !== tgId) {
      await send(chat, "Этот бот только для владельца.");
      return;
    }
    if (Number(msg.contact.user_id) !== tgId) {
      await askContact(chat);
      return;
    }
    if (phoneKey(String(msg.contact.phone_number || "")) !== OWNER_PHONE_KEY) {
      await send(chat, "Номер не совпал. Бот только для владельца.");
      return;
    }
    const { error } = await sb.from("operator_owner").update({
      telegram_id: tgId,
      bound_at: new Date().toISOString(),
    }).eq("id", 1);
    if (error) {
      await send(chat, "Не удалось привязать номер.");
      return;
    }
    await send(chat, "Номер принят. Можно писать команды и присылать документы.", { remove_keyboard: true });
    return;
  }

  if (!bound) {
    await askContact(chat);
    return;
  }
  if (bound !== tgId) {
    await send(chat, "Этот бот только для владельца.");
    return;
  }

  if (msg.document || (Array.isArray(msg.photo) && msg.photo.length)) {
    const photo = Array.isArray(msg.photo) ? msg.photo[msg.photo.length - 1] : null;
    const fileId = String(msg.document?.file_id || photo?.file_id || "");
    const fileName = String(msg.document?.file_name || (photo ? "photo.jpg" : ""));
    const mime = String(msg.document?.mime_type || (photo ? "image/jpeg" : ""));
    const caption = String(msg.caption || "").trim();
    if (!fileId) {
      await send(chat, "Не вижу файл.");
      return;
    }
    await saveDocument(tgId, fileId, fileName, mime, caption);
    await send(chat, `Документ принял${fileName ? `: ${fileName}` : ""}.`);
    if (caption) await handleOwnerText(chat, caption);
    return;
  }

  if (msg.text) await handleOwnerText(chat, String(msg.text));
}

Deno.serve(async (req) => {
  try {
    await ensureBotSettings();
  } catch {
    return new Response("not configured", { status: 500 });
  }
  if (req.headers.get("x-telegram-bot-api-secret-token") !== settings!.webhook_secret) {
    return new Response("forbidden", { status: 403 });
  }
  try {
    const update = await req.json();
    if (update.message) await onMessage(update.message);
  } catch (e) {
    console.error("operator-bot:", e);
  }
  return new Response("ok");
});
