// Операторский Telegram-бот владельца. Отдельная функция.
// Не трогает webhook и код ботов парков.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { readImageText } from "./ocr.ts";
import {
  describeFields,
  mergeFields,
  missingCar,
  missingDriver,
  parseDocs,
  type DocFields,
} from "./parse_docs.ts";
import { createAndBindCar, createDriver, findDriverByPhone, type ParkCreds } from "./fleet_add.ts";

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

type OperatorState = {
  last_park_id: string | null;
  pending_action: string | null;
  pending_phone: string | null;
  pending_want_car: boolean;
  pending: DocFields & { driver_id?: string };
};

async function loadState(): Promise<OperatorState> {
  const { data } = await sb.from("operator_state").select(
    "last_park_id, pending_action, pending_phone, pending_want_car, pending",
  ).eq("id", 1).maybeSingle();
  return {
    last_park_id: data?.last_park_id || null,
    pending_action: data?.pending_action || null,
    pending_phone: data?.pending_phone || null,
    pending_want_car: Boolean(data?.pending_want_car),
    pending: (data?.pending || {}) as DocFields & { driver_id?: string },
  };
}

async function saveState(patch: Record<string, unknown>) {
  const { error } = await sb.from("operator_state").update(patch).eq("id", 1);
  if (error) throw error;
}

async function lastPark(parks: ParkStat[]): Promise<ParkStat | null> {
  const state = await loadState();
  if (!state.last_park_id) return null;
  return parks.find((p) => p.park_id === state.last_park_id) || null;
}

async function rememberPark(parkId: string) {
  await saveState({ last_park_id: parkId });
}

function wantsAdd(text: string): boolean {
  return /(добав|завед|создай водител)/.test(text.toLowerCase().replace(/ё/g, "е"));
}

function phoneFromText(text: string): string {
  const m = text.match(/(?:\+7|8|7)?[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/);
  return m ? phoneKey(m[0]) : "";
}

function carAnswer(text: string): DocFields {
  const low = text.toLowerCase().replace(/ё/g, "е");
  const fields: DocFields = {};
  if (/автомат/.test(low)) fields.transmission = "automatic";
  else if (/механик/.test(low)) fields.transmission = "mechanical";
  else if (/робот/.test(low)) fields.transmission = "robotic";
  else if (/вариатор/.test(low)) fields.transmission = "variator";
  if (/бензин/.test(low)) fields.fuel = "petrol";
  else if (/метан/.test(low)) fields.fuel = "methane";
  else if (/пропан/.test(low)) fields.fuel = "propane";
  else if (/электро/.test(low)) fields.fuel = "electricity";
  if (/комфорт\+|comfort\+/.test(low)) fields.carClass = "comfort_plus";
  else if (/комфорт|comfort/.test(low)) fields.carClass = "comfort";
  else if (/бизнес|business/.test(low)) fields.carClass = "business";
  else if (/эконом|econom/.test(low)) fields.carClass = "econom";
  return fields;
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

const FLEET = "https://fleet-api.taxi.yandex.net";

function moscowDate(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(d);
}

async function loadCredentials(parkId: string) {
  const { data, error } = await sb.rpc("operator_park_credentials", { p_park: parkId }).maybeSingle();
  if (error) throw error;
  const row = data as { fleet_park_id?: string; client_id?: string; api_key?: string } | null;
  const fleetParkId = String(row?.fleet_park_id || "").trim();
  const clientId = String(row?.client_id || "").trim();
  const apiKey = String(row?.api_key || "").trim();
  return { fleetParkId, clientId, apiKey };
}

async function fleetPost(clientId: string, apiKey: string, path: string, body: unknown) {
  const res = await fetch(FLEET + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Client-ID": clientId,
      "X-API-Key": apiKey,
      "Accept-Language": "ru",
    },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`Fleet HTTP ${res.status}`);
  return JSON.parse(raw);
}

async function refreshParkDrivers(parkId: string, fleetParkId: string, clientId: string, apiKey: string) {
  const rows: Record<string, unknown>[] = [];
  let offset = 0;
  let parkName = "";
  for (let pageNo = 0; pageNo < 20; pageNo++) {
    const resp = await fleetPost(clientId, apiKey, "/v1/parks/driver-profiles/list", {
      query: { park: { id: fleetParkId } },
      fields: {
        account: ["balance", "last_transaction_date"],
        driver_profile: ["id", "first_name", "last_name", "middle_name", "phones", "work_status", "hire_date"],
        current_status: ["status", "status_updated_at"],
        car: ["brand", "model", "number"],
        park: ["name"],
      },
      limit: 1000,
      offset,
    });
    parkName ||= resp.parks?.[0]?.name ?? "";
    const page = resp.driver_profiles ?? [];
    for (const item of page) {
      const profile = item.driver_profile ?? {};
      const acc = item.accounts?.[0] ?? {};
      const st = item.current_status ?? {};
      const car = item.car ?? {};
      if (!profile.id) continue;
      rows.push({
        id: profile.id,
        park_id: parkId,
        last_name: profile.last_name ?? null,
        first_name: profile.first_name ?? null,
        middle_name: profile.middle_name ?? null,
        phone: profile.phones?.[0] ?? null,
        work_status: profile.work_status ?? null,
        current_status: st.status ?? null,
        status_updated_at: st.status_updated_at ?? null,
        balance: Number(acc.balance ?? 0),
        last_transaction_at: acc.last_transaction_date ?? null,
        hire_date: profile.hire_date ? String(profile.hire_date).slice(0, 10) : null,
        car: [car.brand, car.model].filter(Boolean).join(" ") || null,
        car_number: car.number ?? null,
        updated_at: new Date().toISOString(),
      });
    }
    offset += page.length;
    if (!page.length || offset >= (resp.total ?? 0)) break;
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from("drivers").upsert(rows.slice(i, i + 500), { onConflict: "id" });
    if (error) throw new Error("drivers");
  }
  const day = moscowDate();
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map((r) => ({
      day, driver_id: r.id, park_id: parkId, balance: r.balance,
    }));
    const { error } = await sb.from("balance_snapshots").upsert(chunk, { onConflict: "day,driver_id" });
    if (error) throw new Error("balances");
  }
  await sb.from("parks").update({
    last_sync_at: new Date().toISOString(),
    last_sync_error: null,
  }).eq("id", parkId);
  const working = rows.filter((r) => r.work_status === "working").length;
  return { count: rows.length, working, parkName };
}

async function connectPark(chat: number, park: ParkStat) {
  await rememberPark(park.park_id);
  if (park.park_id === I2_PARK_ID) {
    await send(chat, "Интерсити 2 можно только читать. Парк не подключал.");
    return;
  }
  if (park.park_id === MASHA_PARK_ID) {
    await send(chat, "Маша Босс этим ботом не подключаю. Парк не трогал.");
    return;
  }
  const missing = missingKeys(park);
  if (missing.length) {
    await send(chat, `Парк «${shortName(park.name)}» не подключил. Не хватает сохранённых данных: ${missing.join(", ")}.`);
    return;
  }
  let creds;
  try {
    creds = await loadCredentials(park.park_id);
  } catch (e) {
    console.error("credentials:", e);
    await send(chat, `Не смог прочитать сохранённые ключи парка «${shortName(park.name)}».`);
    return;
  }
  if (!creds.fleetParkId || !creds.clientId || !creds.apiKey) {
    const lack = [
      !creds.fleetParkId ? "fleet_park_id" : "",
      !creds.clientId ? "client_id" : "",
      !creds.apiKey ? "api_key" : "",
    ].filter(Boolean);
    await send(chat, `Парк «${shortName(park.name)}» не подключил. Не хватает: ${lack.join(", ")}.`);
    return;
  }
  await send(chat, `Подключаю «${shortName(park.name)}» по сохранённым ключам. Проверяю Яндекс Про.`);
  let refreshed;
  try {
    refreshed = await refreshParkDrivers(park.park_id, creds.fleetParkId, creds.clientId, creds.apiKey);
  } catch (e) {
    console.error("connect fleet:", e instanceof Error ? e.message : "error");
    await send(chat, `Яндекс Про не принял сохранённые ключи парка «${shortName(park.name)}». Подключение не включил.`);
    return;
  }
  const wasActive = park.active;
  if (!wasActive) {
    const { error } = await sb.from("parks").update({ active: true }).eq("id", park.park_id);
    if (error) {
      await send(chat, "Водителей обновил, но не смог включить синхронизацию.");
      return;
    }
  }
  await sb.from("operator_connections").upsert({
    park_id: park.park_id,
    connected_by_bot: true,
    was_active_before: wasActive,
    connected_at: new Date().toISOString(),
    disconnected_at: null,
  });
  await send(
    chat,
    [
      `Подключил парк «${shortName(park.name)}».`,
      `Яндекс Про ответил${refreshed.parkName ? `: ${refreshed.parkName}` : ""}.`,
      `Водителей получил: ${refreshed.count}, из них работают: ${refreshed.working}.`,
      wasActive
        ? "Синхронизация CRM уже была включена, я её оставил и обновил водителей."
        : "Синхронизация CRM включена.",
      "Ключи взял из сохранённых, новые не создавал. Ботов парка не трогал.",
    ].join("\n"),
  );
}

async function disconnectPark(chat: number, park: ParkStat) {
  await rememberPark(park.park_id);
  if (park.park_id === I2_PARK_ID) {
    await send(chat, "Интерсити 2 можно только читать. Парк не отключал.");
    return;
  }
  if (park.park_id === MASHA_PARK_ID) {
    await send(chat, "Маша Босс этим ботом не отключаю. Парк не трогал.");
    return;
  }
  const { data } = await sb.from("operator_connections").select(
    "connected_by_bot, was_active_before",
  ).eq("park_id", park.park_id).maybeSingle();
  if (!data?.connected_by_bot) {
    await send(
      chat,
      `Парк «${shortName(park.name)}» этот бот не подключал, поэтому не отключал. Синхронизацию и ботов парка не трогал.`,
    );
    return;
  }
  if (data.was_active_before === false) {
    const { error } = await sb.from("parks").update({ active: false }).eq("id", park.park_id);
    if (error) {
      await send(chat, `Не удалось отключить парк «${shortName(park.name)}».`);
      return;
    }
  }
  await sb.from("operator_connections").update({
    connected_by_bot: false,
    disconnected_at: new Date().toISOString(),
  }).eq("park_id", park.park_id);
  await send(
    chat,
    data.was_active_before === false
      ? `Отключил парк «${shortName(park.name)}»: синхронизация CRM снова выключена. Ключи и ботов парка не трогал.`
      : `Снял своё подключение парка «${shortName(park.name)}». До меня синхронизация уже была включена, её не выключал.`,
  );
}

async function resolvePark(text: string, fallbackLast = false): Promise<ParkStat | null | "ask"> {
  const parks = await loadStats();
  const named = findPark(parks, text);
  if (named) return named;
  if (wantsThisPark(text) || fallbackLast) {
    const prev = await lastPark(parks);
    return prev || "ask";
  }
  return null;
}

async function parkCreds(park: ParkStat): Promise<ParkCreds | null> {
  const creds = await loadCredentials(park.park_id);
  if (!creds.fleetParkId || !creds.clientId || !creds.apiKey) return null;
  return {
    parkId: park.park_id,
    fleetParkId: creds.fleetParkId,
    clientId: creds.clientId,
    apiKey: creds.apiKey,
  };
}

async function tryFinishAdd(chat: number) {
  const state = await loadState();
  if (state.pending_action !== "add_driver") return;
  const parks = await loadStats();
  const park = parks.find((p) => p.park_id === state.last_park_id) || null;
  if (!park) {
    await send(chat, "Парк для добавления не выбран. Напишите, в какой парк добавить.");
    return;
  }
  if (park.park_id === I2_PARK_ID) {
    await send(chat, "Интерсити 2 можно только читать. Водителя не добавлял.");
    return;
  }
  if (park.park_id === MASHA_PARK_ID) {
    await send(chat, "Маша Босс этим ботом не меняю. Водителя не добавлял.");
    return;
  }
  const fields = state.pending || {};
  const driverMissing = missingDriver(fields, state.pending_phone || "");
  if (driverMissing.length) {
    await send(chat, `Для водителя в «${shortName(park.name)}» ещё не хватает: ${driverMissing.join(", ")}.`);
    return;
  }
  let driverId = String(fields.driver_id || "");
  if (!driverId) {
    const existing = await findDriverByPhone(sb, park.park_id, state.pending_phone || "");
    if (existing?.id) {
      driverId = existing.id;
      await send(chat, `Этот телефон уже есть в «${shortName(park.name)}». Баланс не трогал.`);
    } else {
      const creds = await parkCreds(park);
      if (!creds) {
        await send(chat, `Не хватает сохранённых ключей парка «${shortName(park.name)}». Водителя не создавал.`);
        return;
      }
      try {
        driverId = await createDriver(sb, creds, state.pending_phone || "", fields);
      } catch (e) {
        console.error("create driver:", e instanceof Error ? e.message : "error");
        await send(chat, "Яндекс Про не принял создание водителя. Баланс не трогал.");
        return;
      }
      await send(chat, `Водителя ${[fields.lastName, fields.firstName, fields.middleName].filter(Boolean).join(" ")} добавил в «${shortName(park.name)}». Баланс не менял.`);
    }
    await saveState({ pending: { ...fields, driver_id: driverId } });
  }
  if (!state.pending_want_car) {
    await saveState({ pending_action: null, pending_phone: null, pending_want_car: false, pending: {} });
    return;
  }
  const carMissing = missingCar(fields);
  if (carMissing.length) {
    await send(chat, `Машину пока не завёл. Не хватает: ${carMissing.join(", ")}. Напишите недостающее.`);
    return;
  }
  const creds = await parkCreds(park);
  if (!creds) {
    await send(chat, "Ключей парка нет, машину не создавал.");
    return;
  }
  try {
    await createAndBindCar(sb, creds, driverId, fields);
  } catch (e) {
    console.error("create car:", e instanceof Error ? e.message : "error");
    await send(chat, "Водитель есть, но машину Яндекс Про не принял. Баланс не трогал.");
    return;
  }
  await saveState({ pending_action: null, pending_phone: null, pending_want_car: false, pending: {} });
  await send(chat, `Машину ${fields.brand} ${fields.model} ${fields.plate} завёл и привязал к водителю. Баланс не трогал.`);
}

async function handleOwnerText(chat: number, text: string) {
  const trimmed = text.trim();
  const low = trimmed.toLowerCase().replace(/ё/g, "е");
  if (!trimmed || trimmed === "/start" || trimmed === "/help") {
    await send(
      chat,
      [
        "Оператор парков.",
        "Пришлите документ: разберу парк, водителей или ключи и скажу, что понял.",
        "«статистика» — сводка по всем паркам.",
        "«статистика Халва» — один парк.",
        "«подключи парк Амира» — проверю сохранённые ключи в Яндекс Про и обновлю водителей.",
        "«отключи парк Амира» — сниму только то подключение, которое сделал этот бот.",
        "«этот парк» берёт последний названный парк.",
      ].join("\n"),
      { remove_keyboard: true },
    );
    return;
  }

  const connect = /(подключ|включи)/.test(low);
  const disconnect = /(отключ|выключ)/.test(low);
  const add = wantsAdd(trimmed);
  if (add) {
    const park = await resolvePark(trimmed, true);
    if (park === "ask" || !park) {
      await send(chat, "Назовите парк, куда добавить водителя.");
      return;
    }
    await rememberPark(park.park_id);
    const phone = phoneFromText(trimmed);
    const state = await loadState();
    await saveState({
      pending_action: "add_driver",
      pending_want_car: state.pending_want_car || /автомоб|машин/.test(low),
      pending_phone: phone || state.pending_phone,
      pending: state.pending_action === "add_driver" ? state.pending : {},
    });
    await send(
      chat,
      `Добавляю в «${shortName(park.name)}»${/автомоб|машин/.test(low) ? " вместе с машиной" : ""}. Пришлите телефон, фото прав и фото СТС, если их ещё нет.`,
    );
    await tryFinishAdd(chat);
    return;
  }
  if (connect || disconnect) {
    const state = await loadState();
    if (connect && !disconnect && state.pending_action === "add_driver") {
      const park = await resolvePark(trimmed, true);
      if (park && park !== "ask") await rememberPark(park.park_id);
      await tryFinishAdd(chat);
      return;
    }
    const park = await resolvePark(trimmed, true);
    if (park === "ask" || !park) {
      await send(chat, "Назовите парк: Амира, Джигит, Финик, Халва, Империя, Караван, Интерсити 2 или Маша Босс.");
      return;
    }
    if (disconnect && !connect) await disconnectPark(chat, park);
    else await connectPark(chat, park);
    return;
  }

  const stateNow = await loadState();
  if (stateNow.pending_action === "add_driver") {
    const phone = phoneFromText(trimmed);
    const onlyPhone = phone && trimmed.replace(/\D/g, "").length >= 10 && trimmed.replace(/[\d\s+()-]/g, "") === "";
    if (onlyPhone) {
      await saveState({ pending_phone: phone });
      await send(chat, "Телефон запомнил.");
      await tryFinishAdd(chat);
      return;
    }
    const extra = carAnswer(trimmed);
    if (extra.transmission || extra.fuel || extra.carClass) {
      await saveState({ pending: mergeFields(stateNow.pending, extra) });
      await tryFinishAdd(chat);
      return;
    }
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
    await send(chat, `Парк «${shortName(named.name)}» запомнил. Напишите «статистика», «подключи», «отключи» или «добавь водителя».`);
    return;
  }

  await send(chat, "Не понял. Напишите «статистика», «подключи парк …» или «отключи парк …». Документ тоже можно прислать.");
}


async function downloadTelegramFile(fileId: string): Promise<{ bytes: Uint8Array; path: string } | null> {
  const meta = await tg("getFile", { file_id: fileId });
  const path = String(meta?.result?.file_path || "");
  const size = Number(meta?.result?.file_size || 0);
  if (!path || size > 8_000_000) return null;
  const res = await fetch(`https://api.telegram.org/file/bot${settings!.token}/${path}`);
  if (!res.ok) return null;
  return { bytes: new Uint8Array(await res.arrayBuffer()), path };
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function extractPdfText(bytes: Uint8Array): string {
  const raw = decodeText(bytes);
  const chunks: string[] = [];
  const re = /\((?:\\.|[^\\)]){2,}\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const piece = m[0].slice(1, -1).replace(/\\n/g, "\n").replace(/\\(.)/g, "$1");
    if (/[A-Za-zА-Яа-яЁё0-9]/.test(piece)) chunks.push(piece);
  }
  return chunks.join("\n");
}

function extractReadable(bytes: Uint8Array, fileName: string, mime: string): string {
  const lower = `${fileName} ${mime}`.toLowerCase();
  if (lower.includes("pdf") || (bytes[0] === 0x25 && bytes[1] === 0x50)) return extractPdfText(bytes);
  if (mime.startsWith("image/") || /\.(jpg|jpeg|png|webp)$/i.test(fileName)) return "";
  return decodeText(bytes);
}

function maskFound(text: string): { hasApiKey: boolean; hasClient: boolean; hasToken: boolean } {
  return {
    hasApiKey: /api[_ -]?key|ключ\s*api/i.test(text) || /\b[a-f0-9]{32}\b/i.test(text),
    hasClient: /taxi\/park\/[a-f0-9]{32}/i.test(text) || /client[_ -]?id/i.test(text),
    hasToken: /\b\d{8,}:[A-Za-z0-9_-]{30,}\b/.test(text),
  };
}

async function understandDocument(fileId: string, fileName: string, mime: string, caption: string) {
  const parks = await loadStats();
  let body = "";
  let note = "";
  try {
    const file = await downloadTelegramFile(fileId);
    if (!file) note = "Файл не скачал: нет пути или он больше 8 МБ.";
    else if (mime.startsWith("image/") || /\.(jpg|jpeg|png|webp)$/i.test(fileName || file.path)) {
      body = await readImageText(file.bytes);
      if (!body.trim()) note = "Текст с фото прочитать не удалось.";
    } else body = extractReadable(file.bytes, fileName || file.path, mime);
  } catch (e) {
    console.error("document download:", e instanceof Error ? e.message : "error");
    note = "Файл скачать не удалось.";
  }
  const text = `${caption}\n${body}`.trim();
  const fields = parseDocs(text);
  const park = text ? findPark(parks, text) : null;
  const phones = [...text.matchAll(/(?:\+7|8|7)?[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/g)]
    .map((m) => phoneKey(m[0]))
    .filter((v, i, arr) => v && arr.indexOf(v) === i);
  const fio = [...text.matchAll(/[А-ЯЁ][а-яё]+(?:\s+[А-ЯЁ][а-яё]+){1,2}/g)]
    .map((m) => m[0])
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .slice(0, 8);
  const secrets = maskFound(text);
  const lines = [`Документ принял${fileName ? `: ${fileName}` : ""}.`];
  if (note) lines.push(note);
  if (!body) lines.push("Текст из файла не извлёк.");
  const described = describeFields(fields);
  if (described.length) lines.push(...described);
  if (park) lines.push(`Парк: ${shortName(park.name)}.`);
  else lines.push("Парк в файле не узнал.");
  if (!described.length && fio.length) lines.push(`Похоже на водителей: ${fio.join(", ")}.`);
  if (phones.length) lines.push(`Телефонов нашёл: ${phones.length}.`);
  if (!described.length && !fio.length && !phones.length) lines.push("Водителей в файле не узнал.");
  if (secrets.hasApiKey || secrets.hasClient || secrets.hasToken) {
    lines.push("В файле похоже есть ключи или токен. Значения не повторяю и сам в парк не записываю.");
  } else {
    lines.push("Ключей в файле не увидел.");
  }
  return { summary: lines.join("\n"), parkId: park?.park_id || null, fields, text };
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
    const understood = await understandDocument(fileId, fileName, mime, caption);
    await sb.from("operator_documents").update({ understood: understood.summary }).eq("file_id", fileId).eq("telegram_id", tgId);
    if (understood.parkId) await rememberPark(understood.parkId);
    const state = await loadState();
    if (state.pending_action === "add_driver") {
      const phone = phoneFromText(understood.text) || state.pending_phone;
      await saveState({
        pending: mergeFields(state.pending, understood.fields),
        pending_phone: phone || state.pending_phone,
      });
    }
    await send(chat, understood.summary);
    if (state.pending_action === "add_driver") await tryFinishAdd(chat);
    else if (caption) await handleOwnerText(chat, caption);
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
