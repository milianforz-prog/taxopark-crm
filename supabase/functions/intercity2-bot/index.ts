// Telegram-бот парка «Интерсити 2» (отдельный от driver-bot).
// Смена · регистрация с трудовым договором · VPN 500 ₽/мес.
// Деплой/setWebhook не входят в эту задачу — только код.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { defaultContractDates, type ContractFields } from "./contract/employer.ts";
import { generateContractFiles } from "./contract/generate.ts";
import {
  addStaffMember,
  BTN_ADMIN,
  BTN_DRIVER,
  BTN_STAFF_HOME,
  BTN_STAFF_TEAM,
  contractInfo,
  loadStaff,
  markContractSigned,
  notifyDriverSigned,
  removeStaffMember,
  staffContractsPage,
  staffEndShift,
  staffHome,
  staffKeyboard,
  staffShiftsPage,
  staffTeamPage,
  staffVpnPage,
  type Staff,
} from "./staff.ts";
import { createVpnIssuer, withVpnProfileFragment } from "./vpn/index.ts";
import {
  buildGuardedSubUrl,
  clientIp,
  extractPanelIps,
  functionPublicBase,
  hmacToken,
  loadIpGuardConfig,
  verifySubToken,
  windowStartIso,
} from "./vpn/ip-guard.ts";

const FLEET = "https://fleet-api.taxi.yandex.net";
const MIN_DAYS = 6;
const VPN_PRICE = 500;
const TZ = "Europe/Moscow";

/** Временный флаг: VPN_SKIP_CHARGE=1|true|yes|on — не списывать 500 ₽ с Fleet при выдаче VPN. */
function vpnSkipCharge(): boolean {
  const raw = (Deno.env.get("VPN_SKIP_CHARGE") || "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

function vpnProfileTitle(): string {
  const t = (Deno.env.get("VPN_PROFILE_TITLE") || "").trim();
  return t || "Интерсити VPN";
}

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

type Park = { id: string; name: string; fleet_park_id: string; client_id: string; api_key: string };
type Driver = {
  id: string; park_id: string; last_name: string | null; first_name: string | null; middle_name: string | null;
  phone: string | null; work_status: string | null; current_status: string | null; balance: number;
  car: string | null; car_number: string | null; hire_date: string | null;
};
type Shift = { id: string; price: number; status: string; started_at: string; min_end_at: string };
type Link = { telegram_id: number; driver_id: string; phone: string; is_existing: boolean };
type Contract = {
  id: string; driver_id: string; status: "requested" | "issued" | "signed";
  full_name: string | null;
};
type VpnRow = {
  id: string; driver_id: string; status: string; access_uri: string | null;
  panel_access_uri?: string | null;
  provider_user_id: string | null; provider: string; price: number;
  next_charge_at: string | null; disabled_reason: string | null;
  telegram_id?: number | null;
  ip_ban_at?: string | null;
};
type Btn = { text: string; callback_data: string };

let settings: { token: string; webhook_secret: string } | null = null;
const vpnIssuer = createVpnIssuer();

// ---------- Telegram ----------

async function tg(method: string, params: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${settings!.token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!data.ok && !String(data.description).includes("message is not modified")) {
    console.error(`telegram ${method}:`, data.description);
  }
  return data;
}

async function tgForm(method: string, form: FormData) {
  const res = await fetch(`https://api.telegram.org/bot${settings!.token}/${method}`, {
    method: "POST",
    body: form,
  });
  return res.json();
}

const send = (chat: number, text: string, markup?: unknown) =>
  tg("sendMessage", { chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true, reply_markup: markup });

const edit = (chat: number, msg: number, text: string, kb: Btn[][]) =>
  tg("editMessageText", {
    chat_id: chat, message_id: msg, text, parse_mode: "HTML", disable_web_page_preview: true,
    reply_markup: { inline_keyboard: kb },
  });

const answer = (id: string, text = "", alert = false) =>
  tg("answerCallbackQuery", { callback_query_id: id, text, show_alert: alert });

const btn = (text: string, data: string): Btn => ({ text, callback_data: data });

const BTN_CABINET = "👤 Кабинет";
const BTN_CONTRACT = "📄 Трудовой договор";
const BTN_VPN = "🔐 Получить VPN";
const BTN_LOGOUT = "🚪 Выйти";
const MAIN_KB = {
  keyboard: [
    [{ text: BTN_CABINET }, { text: BTN_CONTRACT }],
    [{ text: BTN_VPN }, { text: BTN_LOGOUT }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};
const MAIN_KB_WITH_ADMIN = {
  keyboard: [
    [{ text: BTN_CABINET }, { text: BTN_CONTRACT }],
    [{ text: BTN_VPN }, { text: BTN_ADMIN }],
    [{ text: BTN_LOGOUT }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

function driverKb(isStaffMember: boolean) {
  return isStaffMember ? MAIN_KB_WITH_ADMIN : MAIN_KB;
}
const PHONE_KB = {
  keyboard: [[{ text: "📱 Отправить номер телефона", request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const money = (x: number) => (x < 0 ? "−" : "") + Math.abs(Math.round(x)).toLocaleString("ru-RU").replace(/,/g, " ") + " ₽";
const fmt = (iso: string) =>
  new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    .format(new Date(iso)).replace(",", "");
const fullName = (d: Driver) => [d.last_name, d.first_name, d.middle_name].filter(Boolean).join(" ") || "Водитель";
const STATUS: Record<string, string> = { free: "🟢 свободен", busy: "🟡 занят", in_order: "🚖 на заказе", offline: "⚫ офлайн" };
const CONTRACT_STATUS: Record<string, string> = {
  requested: "запрошен",
  issued: "выдан",
  signed: "подписан",
};

// ---------- данные ----------

async function park(): Promise<Park | null> {
  const { data, error } = await sb.rpc("i2_bot_park");
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row ?? null;
}

async function fleet(p: Park, path: string, body: unknown, extra: Record<string, string> = {}) {
  const res = await fetch(FLEET + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json", "Accept-Language": "ru",
      "X-Client-ID": p.client_id, "X-API-Key": p.api_key, "X-Park-ID": p.fleet_park_id, ...extra,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Fleet HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

async function refresh(p: Park, d: Driver): Promise<Driver> {
  try {
    const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: { park: { id: p.fleet_park_id, driver_profile: { id: [d.id] } } },
      fields: { account: ["balance"], driver_profile: ["id", "work_status"], current_status: ["status"] },
      limit: 1,
    });
    const item = resp.driver_profiles?.[0];
    if (!item) return d;
    const fresh = {
      ...d,
      balance: Number(item.accounts?.[0]?.balance ?? d.balance),
      work_status: item.driver_profile?.work_status ?? d.work_status,
      current_status: item.current_status?.status ?? d.current_status,
    };
    await sb.from("drivers").update({
      balance: fresh.balance, work_status: fresh.work_status, current_status: fresh.current_status,
    }).eq("id", d.id);
    return fresh;
  } catch (e) {
    console.error("refresh:", e);
    return d;
  }
}

async function getLink(tgId: number): Promise<Link | null> {
  const { data } = await sb.from("i2_telegram").select("*").eq("telegram_id", tgId).maybeSingle();
  return data as Link | null;
}

async function linkedDriver(tgId: number): Promise<{ link: Link; driver: Driver } | null> {
  const link = await getLink(tgId);
  if (!link) return null;
  const { data: d } = await sb.from("drivers").select("*").eq("id", link.driver_id).maybeSingle();
  const digits = (s: string | null) => (s || "").replace(/\D/g, "").slice(-10);
  if (!d || d.work_status === "fired" || digits(d.phone) !== digits(link.phone)) {
    await sb.from("i2_telegram").delete().eq("telegram_id", tgId);
    return null;
  }
  return { link, driver: { ...d, balance: Number(d.balance) } };
}

async function getContract(driverId: string): Promise<Contract | null> {
  const { data } = await sb.from("i2_contracts").select("id, driver_id, status, full_name").eq("driver_id", driverId).maybeSingle();
  return data as Contract | null;
}

async function getVpn(driverId: string): Promise<VpnRow | null> {
  const { data } = await sb.from("i2_vpn").select("*").eq("driver_id", driverId).maybeSingle();
  return data ? { ...data, price: Number(data.price) } as VpnRow : null;
}

async function activeShift(driverId: string): Promise<Shift | null> {
  const { data } = await sb.from("shifts").select("*").eq("driver_id", driverId).eq("status", "active").maybeSingle();
  return data ? { ...data, price: Number(data.price) } : null;
}

async function shiftPrice(driverId: string): Promise<number | null> {
  const { data } = await sb.from("shift_prices").select("price").eq("driver_id", driverId).maybeSingle();
  return data ? Number(data.price) : null;
}

function unlocked(link: Link, contract: Contract | null): boolean {
  return link.is_existing || contract?.status === "signed";
}

async function clearDialog(tgId: number) {
  await sb.from("i2_dialog").delete().eq("telegram_id", tgId);
}

async function setDialog(tgId: number, step: string, payload: Record<string, unknown> = {}) {
  await sb.from("i2_dialog").upsert({
    telegram_id: tgId, step, payload, updated_at: new Date().toISOString(),
  });
}

async function getDialog(tgId: number): Promise<{ step: string; payload: Record<string, unknown> } | null> {
  const { data } = await sb.from("i2_dialog").select("step, payload").eq("telegram_id", tgId).maybeSingle();
  return data as { step: string; payload: Record<string, unknown> } | null;
}

// ---------- экраны ----------

async function cabinet(p: Park, d: Driver, link: Link): Promise<[string, Btn[][]]> {
  const [shift, price, contract, vpn] = await Promise.all([
    activeShift(d.id), shiftPrice(d.id), getContract(d.id), getVpn(d.id),
  ]);
  const ok = unlocked(link, contract);
  const lines = [
    `🚕 <b>Интерсити 2</b>`,
    `👤 <b>${esc(fullName(d))}</b>`,
    "",
    `${d.balance < 0 ? "🔴" : "🟢"} Баланс: <b>${money(d.balance)}</b>`,
    `🚗 ${esc([d.car, d.car_number].filter(Boolean).join(" · ") || "—")}`,
    `📍 Сейчас: ${STATUS[d.current_status || "offline"] || STATUS.offline}`,
    "",
    link.is_existing
      ? "✅ Водитель парка (договор для смены/VPN не обязателен)"
      : `📄 Договор: <b>${contract ? CONTRACT_STATUS[contract.status] : "не оформлен"}</b>`,
    "",
  ];
  const kb: Btn[][] = [];

  if (!ok) {
    lines.push("🔒 Смена и VPN откроются после статуса договора «подписан».");
    kb.push([btn("📄 Оформить договор", "C")]);
  } else {
    if (shift) {
      const days = Math.floor((Date.now() - Date.parse(shift.started_at)) / 86400_000) + 1;
      lines.push(`🕐 <b>Смена активна</b> · оплачено ${money(shift.price)}`);
      lines.push(`📅 С ${fmt(shift.started_at)} · ${days}-й день`);
      lines.push(Date.now() >= Date.parse(shift.min_end_at)
        ? "✅ Смену можно отключить"
        : `🔒 Отключить можно с <b>${fmt(shift.min_end_at)}</b>`);
      kb.push([btn("⛔ Отключить смену", "X")]);
    } else {
      lines.push("🕐 Смена не подключена");
      lines.push(price ? `💳 Стоимость смены: <b>${money(price)}</b>` : "💳 Стоимость смены не назначена — спросите диспетчера");
      if (price) kb.push([btn(`🛒 Купить смену · ${money(price)}`, "B")]);
    }
    lines.push("");
    if (vpn?.status === "active") {
      lines.push(`🔐 VPN активен · ${money(vpn.price)}/мес`);
      if (vpn.next_charge_at) lines.push(`📅 Следующее списание: ${fmt(vpn.next_charge_at)}`);
      kb.push([btn("🔐 Показать ключ VPN", "VSHOW")]);
    } else if (vpn?.status === "disabled") {
      lines.push(`🔐 VPN отключён: ${esc(vpn.disabled_reason || "недостаточно средств")}`);
      kb.push([btn("🔐 Получить VPN", "V")]);
    } else {
      lines.push(`🔐 VPN не подключён · ${money(VPN_PRICE)}/мес`);
      kb.push([btn("🔐 Получить VPN", "V")]);
    }
  }
  kb.push([btn("🔄 Обновить", "R")]);
  return [lines.join("\n"), kb];
}

// ---------- регистрация / договор ----------

const FIELD_STEPS: { key: keyof ContractFields; prompt: string }[] = [
  { key: "full_name", prompt: "Введите <b>ФИО</b> полностью:" },
  { key: "citizenship", prompt: "Укажите <b>гражданство</b> (например, КИРГИЗИЯ / РФ):" },
  { key: "birth_date", prompt: "Дата рождения в формате <b>ДД.ММ.ГГГГ</b>:" },
  { key: "passport_number", prompt: "Серия и номер <b>паспорта</b>:" },
  { key: "passport_issued_at", prompt: "Дата выдачи паспорта <b>ДД.ММ.ГГГГ</b>:" },
  { key: "passport_expires_at", prompt: "Срок действия паспорта <b>ДД.ММ.ГГГГ</b>:" },
  { key: "passport_issuer", prompt: "Кем выдан паспорт:" },
  { key: "birth_place", prompt: "Место рождения:" },
  { key: "inn", prompt: "<b>ИНН</b>:" },
  { key: "snils", prompt: "<b>СНИЛС</b>:" },
  { key: "address", prompt: "Адрес учёта / проживания:" },
];

function parseRuDate(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

async function startContract(chat: number, tgId: number, d: Driver) {
  const existing = await getContract(d.id);
  if (existing?.status === "signed") {
    return send(chat, `✅ Договор уже <b>подписан</b> (${esc(existing.full_name || "")}).`, driverKb(false));
  }
  if (existing?.status === "issued") {
    return send(chat,
      `📄 Договор <b>выдан</b>. Подпишите бумажный экземпляр в парке.\n` +
      `Статус «подписан» ставит сотрудник в админ-кабинете бота — после этого откроются смена и VPN.`,
      driverKb(false));
  }
  const dates = defaultContractDates();
  await sb.from("i2_contracts").upsert({
    driver_id: d.id,
    telegram_id: tgId,
    status: "requested",
    salary: 40000,
    employer_name: "ООО «АВТОСИЛА»",
    contract_start: dates.contract_start,
    contract_end: dates.contract_end,
    requested_at: new Date().toISOString(),
  }, { onConflict: "driver_id" });
  await setDialog(tgId, "f0", { ...dates });
  await send(chat,
    "📄 <b>Трудовой договор</b>\n\n" +
    "Работодатель: <b>ООО «АВТОСИЛА»</b>\n" +
    "Должность: водитель такси · оклад <b>40 000 ₽</b> · срок <b>1 год</b>\n\n" +
    "Заполните данные по шагам. " + FIELD_STEPS[0].prompt,
    { remove_keyboard: true });
}

async function finishContract(chat: number, tgId: number, d: Driver, payload: Record<string, unknown>) {
  const dates = defaultContractDates();
  const fields: ContractFields = {
    full_name: String(payload.full_name || ""),
    citizenship: String(payload.citizenship || ""),
    birth_date: String(payload.birth_date || ""),
    passport_number: String(payload.passport_number || ""),
    passport_issued_at: String(payload.passport_issued_at || ""),
    passport_expires_at: String(payload.passport_expires_at || ""),
    passport_issuer: String(payload.passport_issuer || ""),
    birth_place: String(payload.birth_place || ""),
    inn: String(payload.inn || ""),
    snils: String(payload.snils || ""),
    address: String(payload.address || ""),
    contract_start: String(payload.contract_start || dates.contract_start),
    contract_end: String(payload.contract_end || dates.contract_end),
  };
  await send(chat, "⏳ Формирую договор (Word, PDF и картинка)…");
  const files = await generateContractFiles(fields);
  const now = new Date().toISOString();
  await sb.from("i2_contracts").upsert({
    driver_id: d.id,
    telegram_id: tgId,
    status: "issued",
    ...fields,
    salary: 40000,
    employer_name: "ООО «АВТОСИЛА»",
    issued_at: now,
  }, { onConflict: "driver_id" });
  await clearDialog(tgId);

  const asBlobPart = (u: Uint8Array) =>
    u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

  const photo = new FormData();
  photo.append("chat_id", String(chat));
  photo.append("caption", `📄 Трудовой договор — ${fields.full_name}\nСтатус: выдан`);
  photo.append("photo", new Blob([asBlobPart(files.png)], { type: "image/png" }), `${files.fileBase}.png`);
  await tgForm("sendPhoto", photo);

  const docx = new FormData();
  docx.append("chat_id", String(chat));
  docx.append("document", new Blob([asBlobPart(files.docx)], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  }), `${files.fileBase}.docx`);
  await tgForm("sendDocument", docx);

  const pdf = new FormData();
  pdf.append("chat_id", String(chat));
  pdf.append("document", new Blob([asBlobPart(files.pdf)], { type: "application/pdf" }), `${files.fileBase}.pdf`);
  await tgForm("sendDocument", pdf);

  await send(chat,
    "✅ Договор <b>выдан</b>.\n\n" +
    "Подпись и печать в боте не ставятся. Распечатайте/сохраните файлы и подпишите в парке.\n" +
    "Когда сотрудник отметит статус «подписан» в админ-кабинете, откроются смена и VPN.",
    driverKb(false));
}

// ---------- VPN ----------

async function ensureSettings() {
  if (settings) return settings;
  const { data, error } = await sb.rpc("i2_bot_settings").single();
  if (error || !data) throw new Error("bot settings missing");
  settings = data as { token: string; webhook_secret: string };
  return settings;
}

/** Прямой URL панели → gateway URL для водителя (если IP-guard включён). */
async function toDriverAccessUri(
  panelUri: string,
  providerUserId: string,
  reqUrl?: string,
): Promise<{ accessUri: string; panelAccessUri: string }> {
  const guard = loadIpGuardConfig();
  const panelAccessUri = panelUri;
  if (!guard.enabled || !guard.secret || !providerUserId) {
    return { accessUri: panelUri, panelAccessUri };
  }
  const base = functionPublicBase(reqUrl);
  if (!base) return { accessUri: panelUri, panelAccessUri };
  const token = await hmacToken(guard.secret, providerUserId);
  const accessUri = buildGuardedSubUrl(base, providerUserId, token, vpnProfileTitle());
  return { accessUri, panelAccessUri };
}

async function notifyStaffVpnBan(driverId: string, reason: string, ips: string[]) {
  try {
    await ensureSettings();
  } catch {
    return;
  }
  const { data: staffRows } = await sb.from("i2_staff")
    .select("telegram_id")
    .eq("active", true)
    .not("telegram_id", "is", null)
    .limit(30);
  const { data: d } = await sb.from("drivers")
    .select("last_name, first_name, phone")
    .eq("id", driverId)
    .maybeSingle();
  const name = d
    ? [d.last_name, d.first_name].filter(Boolean).join(" ") || d.phone || driverId.slice(0, 8)
    : driverId.slice(0, 8);
  const text =
    `⛔️ <b>VPN · бан 2-го устройства</b>\n` +
    `${esc(name)}\n` +
    `${esc(reason)}\n` +
    `IP: <code>${esc(ips.join(", ") || "—")}</code>`;
  for (const s of staffRows || []) {
    if (s.telegram_id) await send(Number(s.telegram_id), text);
  }
}

/**
 * Hard ban: disable (+ optional UUID rotate), mark i2_vpn, notify driver/staff.
 * Idempotent if already disabled for IP ban.
 */
async function enforceVpnIpBan(
  vpn: VpnRow,
  ips: string[],
  source: string,
): Promise<{ banned: boolean; reason: string }> {
  const reason = `ключ на ${ips.length || 2}+ устройствах (IP), источник: ${source}`;
  if (vpn.status === "disabled" && vpn.disabled_reason?.includes("устройствах")) {
    return { banned: false, reason: vpn.disabled_reason };
  }

  const guard = loadIpGuardConfig();
  let newProviderId = vpn.provider_user_id;
  let newPanelUri = vpn.panel_access_uri || vpn.access_uri;

  if (vpn.provider_user_id) {
    try {
      if (guard.rotateOnBan && vpnIssuer.rotateUserUuid) {
        const rotated = await vpnIssuer.rotateUserUuid(vpn.provider_user_id);
        newProviderId = rotated.providerUserId;
        newPanelUri = rotated.accessUri;
      } else {
        await vpnIssuer.disableUser(vpn.provider_user_id);
      }
    } catch (e) {
      console.error("vpn ip ban panel:", e);
      try {
        await vpnIssuer.disableUser(vpn.provider_user_id);
      } catch (e2) {
        console.error("vpn ip ban disable fallback:", e2);
      }
    }
  }

  const now = new Date().toISOString();
  let accessUri = vpn.access_uri;
  if (newProviderId && newPanelUri) {
    const wrapped = await toDriverAccessUri(newPanelUri, newProviderId);
    accessUri = wrapped.accessUri;
    newPanelUri = wrapped.panelAccessUri;
  }

  await sb.from("i2_vpn").update({
    status: "disabled",
    disabled_reason: reason,
    ip_ban_at: now,
    ip_ban_ips: ips.slice(0, 8).join(", "),
    provider_user_id: newProviderId,
    panel_access_uri: newPanelUri,
    access_uri: accessUri,
  }).eq("id", vpn.id);

  try {
    await ensureSettings();
    if (vpn.telegram_id) {
      await send(
        Number(vpn.telegram_id),
        "⛔️ <b>VPN отключён</b>: ключ использовали на <b>втором устройстве</b> (другой IP).\n\n" +
          "Ключ больше не действует. Напишите диспетчеру, если это ошибка, " +
          "или нажмите «Получить VPN» после разрешения — будет новый ключ.",
      );
    }
  } catch (e) {
    console.error("vpn ip ban notify driver:", e);
  }
  await notifyStaffVpnBan(vpn.driver_id, reason, ips);
  return { banned: true, reason };
}

/** Upsert sighting + return distinct IPs in window (including this one). */
async function recordVpnIp(vpnId: string, ip: string, windowMinutes: number): Promise<string[]> {
  const now = new Date().toISOString();
  const { data: existing } = await sb.from("i2_vpn_ip_sightings")
    .select("id, hit_count")
    .eq("vpn_id", vpnId)
    .eq("ip", ip)
    .maybeSingle();
  if (existing?.id) {
    await sb.from("i2_vpn_ip_sightings").update({
      last_seen_at: now,
      hit_count: Number(existing.hit_count || 0) + 1,
    }).eq("id", existing.id);
  } else {
    await sb.from("i2_vpn_ip_sightings").insert({
      vpn_id: vpnId,
      ip,
      first_seen_at: now,
      last_seen_at: now,
      hit_count: 1,
    });
  }
  const since = windowStartIso(windowMinutes);
  const { data: rows } = await sb.from("i2_vpn_ip_sightings")
    .select("ip")
    .eq("vpn_id", vpnId)
    .gte("last_seen_at", since);
  return [...new Set((rows || []).map((r) => String(r.ip)))];
}

async function chargeDriver(p: Park, d: Driver, amount: number, description: string, idempotency: string) {
  await fleet(p, "/v2/parks/driver-profiles/transactions", {
    park_id: p.fleet_park_id,
    driver_profile_id: d.id,
    amount: (-amount).toFixed(2),
    category_id: "partner_service_manual",
    description,
  }, { "X-Idempotency-Token": idempotency.replace(/-/g, "").slice(0, 32) });
}

async function issueVpn(chat: number, tgId: number, p: Park, d: Driver, link: Link) {
  const contract = await getContract(d.id);
  if (!unlocked(link, contract)) {
    return send(chat, "🔒 VPN для новых водителей доступен после статуса договора «подписан».", driverKb(false));
  }
  let vpn = await getVpn(d.id);
  if (vpn?.status === "active" && vpn.access_uri) {
    if (vpn.provider_user_id) {
      try {
        await vpnIssuer.syncPresentation(vpn.provider_user_id);
      } catch (e) {
        console.error("vpn syncPresentation:", e);
        await send(
          chat,
          "⚠️ Не удалось обновить срок/имя VPN в панели. Напишите диспетчеру или попробуйте ещё раз.",
        );
      }
      // Переписать access_uri на gateway, если IP-guard включён.
      const panelUri = vpn.panel_access_uri || vpn.access_uri;
      if (panelUri) {
        const wrapped = await toDriverAccessUri(panelUri, vpn.provider_user_id);
        if (wrapped.accessUri !== vpn.access_uri || !vpn.panel_access_uri) {
          await sb.from("i2_vpn").update({
            access_uri: wrapped.accessUri,
            panel_access_uri: wrapped.panelAccessUri,
          }).eq("id", vpn.id);
          vpn = { ...vpn, access_uri: wrapped.accessUri, panel_access_uri: wrapped.panelAccessUri };
        }
      }
    }
    return sendVpnKey(chat, vpn.access_uri!, { repaired: true });
  }

  const skipCharge = vpnSkipCharge();
  d = await refresh(p, d);
  if (!skipCharge && d.balance < VPN_PRICE) {
    return send(chat,
      `❌ Недостаточно средств для VPN: нужно ${money(VPN_PRICE)}, на балансе ${money(d.balance)}.`,
      driverKb(false));
  }

  await send(
    chat,
    skipCharge
      ? "⏳ Выдаю VPN-ключ (оплата временно отключена для теста)…"
      : "⏳ Выдаю VPN-ключ и списываю первый месяц…",
  );
  let creds;
  try {
    creds = await vpnIssuer.createUser({
      driverId: d.id,
      telegramId: tgId,
      displayName: fullName(d),
    });
  } catch (e) {
    console.error("vpn create:", e);
    return send(chat, "❌ Не удалось создать VPN-ключ. Попробуйте позже или обратитесь к диспетчеру.", driverKb(false));
  }

  const wrapped = await toDriverAccessUri(creds.accessUri, creds.providerUserId);
  const { data: row, error } = await sb.from("i2_vpn").upsert({
    driver_id: d.id,
    telegram_id: tgId,
    status: "pending",
    provider: creds.provider,
    provider_user_id: creds.providerUserId,
    access_uri: wrapped.accessUri,
    panel_access_uri: wrapped.panelAccessUri,
    price: VPN_PRICE,
    disabled_reason: null,
    ip_ban_at: null,
    ip_ban_ips: null,
  }, { onConflict: "driver_id" }).select().single();
  if (error || !row) {
    return send(chat, "❌ Ошибка записи VPN. Попробуйте позже.", driverKb(false));
  }
  // Сброс старых IP после перевыдачи (иначе бан сразу по окну).
  await sb.from("i2_vpn_ip_sightings").delete().eq("vpn_id", row.id);

  const now = new Date();
  if (!skipCharge) {
    try {
      await chargeDriver(
        p, d, VPN_PRICE,
        `VPN Интерсити 2 (бот), ${fmt(now.toISOString())}`,
        row.id,
      );
    } catch (e) {
      console.error("vpn charge:", e);
      try { await vpnIssuer.disableUser(creds.providerUserId); } catch { /* ignore */ }
      await sb.from("i2_vpn").update({
        status: "disabled", disabled_reason: "списание не прошло",
      }).eq("id", row.id);
      return send(chat, "❌ Не удалось списать оплату VPN. Ключ не активирован.", driverKb(false));
    }
  } else {
    console.warn("vpn create: VPN_SKIP_CHARGE on — Fleet charge skipped");
  }

  const next = new Date(now.getTime() + 30 * 86400_000);
  await sb.from("i2_vpn").update({
    status: "active",
    started_at: now.toISOString(),
    last_charged_at: skipCharge ? null : now.toISOString(),
    next_charge_at: next.toISOString(),
    disabled_reason: null,
  }).eq("id", row.id);
  if (!skipCharge) {
    await sb.from("drivers").update({ balance: d.balance - VPN_PRICE }).eq("id", d.id);
  }

  const stubNote = creds.provider === "stub"
    ? "\n\n⚠️ Сейчас включена заглушка VPN (нет панели в env). Ключ тестовый, в клиент не подключайте."
    : "";
  const payNote = skipCharge
    ? "✅ VPN подключён · списание 500 ₽ временно отключено (тест).\n" +
      `Продление по-прежнему через ~30 дней (если флаг списания выключат).`
    : `✅ VPN подключён · списано ${money(VPN_PRICE)}.\n` +
      `Следующее списание через ~30 дней. При нехватке баланса доступ отключится.`;
  await send(chat, payNote + stubNote, driverKb(false));
  await sendVpnKey(chat, wrapped.accessUri, { repaired: false });
}

async function sendVpnKey(
  chat: number,
  uri: string,
  opts: { repaired?: boolean } = {},
) {
  const brand = vpnProfileTitle();
  const link = withVpnProfileFragment(uri, brand);
  const refreshHint = opts.repaired
    ? "\n\n✅ В панели обновлено: бренд, <b>30 дней</b> с сегодня, лимит 1000 ГБ, лимит устройств = 1.\n" +
      "В INCY нажмите <b>обновить подписку</b> (или удалите профиль и импортируйте ссылку заново)."
    : "\n\nПосле импорта в INCY нажмите <b>обновить подписку</b>.";
  await send(chat,
    `🔐 <b>${esc(brand)}</b>\n\n` +
    "Как подключить в <b>INCY</b>:\n" +
    "1. Откройте INCY → добавить подписку / по ссылке\n" +
    "2. Вставьте ссылку ниже (нажмите, чтобы скопировать)\n" +
    "3. Обновите подписку в INCY — появятся серверы\n\n" +
    `<code>${esc(link)}</code>\n\n` +
    "⚠️ Ключ <b>только на одно устройство</b> — не передавайте второму телефону.\n" +
    "При обновлении подписки со 2-го IP ключ <b>отключится автоматически</b>.\n" +
    "Подойдут также Happ, Hiddify, v2rayNG." +
    refreshHint);
}

/**
 * Subscription gateway: клиент INCY/Hiddify бьёт сюда вместо прямой ссылки панели.
 * Считаем IP; при >max в окне — disable/rotate + 403.
 */
async function handleVpnSub(req: Request, url: URL): Promise<Response> {
  const guard = loadIpGuardConfig();
  if (!guard.enabled || !guard.secret) {
    return new Response("ip guard off", { status: 503 });
  }
  const uid = (url.searchParams.get("u") || "").trim();
  const token = (url.searchParams.get("t") || "").trim();
  if (!uid || !(await verifySubToken(guard.secret, uid, token))) {
    return new Response("forbidden", { status: 403 });
  }

  const { data: vpn0 } = await sb.from("i2_vpn")
    .select("*")
    .eq("provider_user_id", uid)
    .maybeSingle();
  if (!vpn0) return new Response("not found", { status: 404 });
  const vpn = vpn0 as VpnRow;

  if (vpn.status !== "active") {
    return new Response("disabled", { status: 403 });
  }

  const ip = clientIp(req);
  const ips = await recordVpnIp(vpn.id, ip, guard.windowMinutes);
  if (ips.length > guard.maxIps) {
    await enforceVpnIpBan(vpn, ips, "vpn_sub");
    return new Response("device limit", { status: 403 });
  }

  const panelUri = (vpn.panel_access_uri || "").trim();
  if (!panelUri) return new Response("no panel uri", { status: 500 });

  if (!vpnIssuer.fetchSubscription) {
    return new Response("proxy unsupported", { status: 500 });
  }
  try {
    const upstream = await vpnIssuer.fetchSubscription(
      panelUri,
      req.headers.get("user-agent") || undefined,
    );
    const body = await upstream.arrayBuffer();
    const headers = new Headers();
    const ct = upstream.headers.get("content-type");
    if (ct) headers.set("Content-Type", ct);
    // Пробрасываем subscription-userinfo и profile-* если панель отдала.
    for (const h of [
      "subscription-userinfo",
      "profile-title",
      "profile-update-interval",
      "profile-web-page-url",
      "content-disposition",
    ]) {
      const v = upstream.headers.get(h);
      if (v) headers.set(h, v);
    }
    headers.set("cache-control", "no-store");
    return new Response(body, { status: upstream.status, headers });
  } catch (e) {
    console.error("vpn_sub proxy:", e);
    return new Response("upstream error", { status: 502 });
  }
}

/** Cron / ручной: сверить sightings + best-effort panel devices, забанить нарушителей. */
async function processVpnIpGuard(): Promise<Record<string, unknown>> {
  const guard = loadIpGuardConfig();
  if (!guard.enabled) return { ok: true, skipped: "disabled" };

  try {
    await ensureSettings();
  } catch { /* notify optional */ }

  const since = windowStartIso(guard.windowMinutes);
  const { data: active } = await sb.from("i2_vpn")
    .select("*")
    .eq("status", "active")
    .not("provider_user_id", "is", null)
    .limit(100);

  const results: Array<Record<string, unknown>> = [];
  for (const row of active || []) {
    const vpn = row as VpnRow;
    const ips = new Set<string>();

    const { data: sight } = await sb.from("i2_vpn_ip_sightings")
      .select("ip")
      .eq("vpn_id", vpn.id)
      .gte("last_seen_at", since);
    for (const s of sight || []) ips.add(String(s.ip));

    if (vpn.provider_user_id && vpnIssuer.getUserPresentation) {
      try {
        const panel = await vpnIssuer.getUserPresentation(vpn.provider_user_id);
        for (const p of extractPanelIps(panel)) {
          ips.add(p);
          await recordVpnIp(vpn.id, p, guard.windowMinutes);
        }
      } catch (e) {
        console.error("vpn_ip_guard panel:", e);
      }
    }

    const list = [...ips];
    if (list.length > guard.maxIps) {
      const ban = await enforceVpnIpBan(vpn, list, "vpn_ip_guard");
      results.push({
        vpn_id: vpn.id,
        provider_user_id: vpn.provider_user_id,
        ips: list,
        banned: ban.banned,
      });
    } else {
      results.push({
        vpn_id: vpn.id,
        provider_user_id: vpn.provider_user_id,
        ips: list,
        banned: false,
      });
    }
  }
  return {
    ok: true,
    window_minutes: guard.windowMinutes,
    max_ips: guard.maxIps,
    checked: results.length,
    banned: results.filter((r) => r.banned).length,
    results,
  };
}

async function processVpnBilling(p: Park) {
  const now = new Date().toISOString();
  const { data: due } = await sb.from("i2_vpn")
    .select("*")
    .eq("status", "active")
    .lte("next_charge_at", now)
    .limit(50);
  for (const row of due || []) {
    const { data: d0 } = await sb.from("drivers").select("*").eq("id", row.driver_id).maybeSingle();
    if (!d0) continue;
    let d = { ...d0, balance: Number(d0.balance) } as Driver;
    d = await refresh(p, d);
    const price = Number(row.price) || VPN_PRICE;
    if (d.balance < price) {
      try {
        if (row.provider_user_id) await vpnIssuer.disableUser(row.provider_user_id);
      } catch (e) {
        console.error("vpn disable:", e);
      }
      await sb.from("i2_vpn").update({
        status: "disabled",
        disabled_reason: `недостаточно средств на балансе (${money(d.balance)}), нужно ${money(price)}`,
      }).eq("id", row.id);
      if (row.telegram_id) {
        await send(Number(row.telegram_id),
          `🔐 VPN отключён: на балансе ${money(d.balance)}, нужно ${money(price)} для продления.`);
      }
      continue;
    }
    const idem = `${row.id}${String(row.next_charge_at || "").slice(0, 10)}`.replace(/-/g, "").slice(0, 32);
    try {
      await chargeDriver(p, d, price, `VPN Интерсити 2 (ежемесячно), ${fmt(now)}`, idem);
    } catch (e) {
      console.error("vpn rebill:", e);
      try {
        if (row.provider_user_id) await vpnIssuer.disableUser(row.provider_user_id);
      } catch { /* ignore */ }
      await sb.from("i2_vpn").update({
        status: "disabled", disabled_reason: "ошибка списания",
      }).eq("id", row.id);
      continue;
    }
    if (row.provider_user_id) {
      try {
        // Сбрасываем срок в панели: +30 дней с сегодня (как next_charge_at у бота).
        await vpnIssuer.extendPackage(row.provider_user_id, 30);
      } catch (e) {
        console.error("vpn extendPackage:", e);
      }
    }
    const next = new Date(Date.now() + 30 * 86400_000).toISOString();
    await sb.from("i2_vpn").update({
      last_charged_at: now, next_charge_at: next,
    }).eq("id", row.id);
    await sb.from("drivers").update({ balance: d.balance - price }).eq("id", d.id);
  }
}

// ---------- обработка ----------

async function askPhone(chat: number) {
  await send(chat,
    "👋 <b>Бот парка «Интерсити 2»</b>\n\n" +
    "Водителям: отправьте <b>свой</b> номер из Яндекс Про.\n" +
    "Сотрудникам: если ваш Telegram id или телефон в whitelist — откроется админ-кабинет " +
    "(можно просто нажать /start, если id уже в списке).",
    PHONE_KB);
}

async function openStaffHome(chat: number, staff: Staff, alsoDriver: boolean) {
  const p = await park();
  if (!p) return send(chat, "Парк «Интерсити 2» не настроен.", staffKeyboard(alsoDriver));
  const [text, kb] = await staffHome(sb, p.id, staff);
  await send(chat, "🛠 Кабинет сотрудника 👇", staffKeyboard(alsoDriver));
  await send(chat, text, { inline_keyboard: kb });
}

async function onMessage(msg: any) {
  if (msg.chat?.type !== "private") return;
  const chat = msg.chat.id as number;
  const tgId = msg.from.id as number;

  if (msg.contact) {
    if (msg.contact.user_id !== tgId) {
      await send(chat, "⛔ Отправьте <b>свой</b> номер кнопкой «📱 Отправить номер телефона».", PHONE_KB);
      return;
    }
    const phone = String(msg.contact.phone_number || "");
    const staffByPhone = await loadStaff(sb, tgId, phone);
    const p = await park();

    const { data } = p ? await sb.rpc("i2_bot_find", { p_phone: phone }) : { data: [] };
    const found = ((data || []) as Driver[]).sort((a, b) =>
      Number(b.work_status === "working") - Number(a.work_status === "working"));

    if (found.length && p) {
      const d = { ...found[0], balance: Number(found[0].balance) };
      const isExisting = d.work_status === "working";
      await sb.from("i2_telegram").upsert({
        telegram_id: tgId, driver_id: d.id, phone, is_existing: isExisting, linked_at: new Date().toISOString(),
      });
      await clearDialog(tgId);
      const staff = staffByPhone || await loadStaff(sb, tgId);
      await send(chat,
        `✅ Привязали к профилю в «Интерсити 2», <b>${esc(d.first_name || fullName(d))}</b>.` +
        (staff ? "\n🛠 Вам также доступен админ-кабинет." : "") +
        (isExisting
          ? "\nВы уже работаете в парке — смена и VPN доступны."
          : "\nДля смены и VPN оформите трудовой договор."),
        driverKb(!!staff));
      const link = { telegram_id: tgId, driver_id: d.id, phone, is_existing: isExisting };
      const [text, kb] = await cabinet(p, await refresh(p, d), link);
      await send(chat, text, { inline_keyboard: kb });
      return;
    }

    if (staffByPhone) {
      await clearDialog(tgId);
      await send(chat, "✅ Вход сотрудника по телефону из whitelist.", staffKeyboard(false));
      return openStaffHome(chat, staffByPhone, false);
    }

    await send(chat,
      `😔 Номер <b>${esc(phone)}</b> не найден среди водителей «Интерсити 2» и не в whitelist сотрудников.\n\n` +
      "Водителям — проверьте номер в Яндекс Про. Сотрудникам — попросите владельца добавить id/телефон.",
      PHONE_KB);
    return;
  }

  let staff = await loadStaff(sb, tgId);
  const linked = await linkedDriver(tgId);
  if (!linked && !staff) return askPhone(chat);

  const dialog = await getDialog(tgId);
  if (staff && dialog?.step?.startsWith("staff_add") && msg.text && !msg.text.startsWith("/")) {
    const asOwner = dialog.step === "staff_add_owner";
    const result = await addStaffMember(sb, staff, msg.text, asOwner);
    await clearDialog(tgId);
    if (!result.ok) {
      await send(chat, `❌ ${esc(result.error)}`, staffKeyboard(!!linked));
      return;
    }
    await send(chat, `✅ Добавлен: <b>${esc(result.label)}</b>`, staffKeyboard(!!linked));
    const [text, kb] = await staffTeamPage(sb, staff);
    await send(chat, text, { inline_keyboard: kb });
    return;
  }

  // --- сотрудник (без обязательного профиля водителя) ---
  if (staff && (
    msg.text === BTN_ADMIN || msg.text === BTN_STAFF_HOME || msg.text === "/admin" ||
    msg.text === BTN_STAFF_TEAM || (msg.text === "/start" && !linked)
  )) {
    if (msg.text === BTN_STAFF_TEAM) {
      const [text, kb] = await staffTeamPage(sb, staff);
      await send(chat, text, { inline_keyboard: kb });
      return;
    }
    return openStaffHome(chat, staff, !!linked);
  }

  if (!linked) {
    // сотрудник без водительского профиля
    if (msg.text === BTN_LOGOUT) {
      await clearDialog(tgId);
      await send(chat, "👋 Вы вышли из меню сотрудника. Напишите /start, чтобы снова войти.", { remove_keyboard: true });
      return;
    }
    return openStaffHome(chat, staff!, false);
  }

  const { link, driver: d0 } = linked;
  const p = await park();
  if (!p) return send(chat, "Парк временно недоступен.");
  const parkOk = p;
  let d = d0;
  staff = staff || await loadStaff(sb, tgId);

  if (dialog?.step?.startsWith("f") && msg.text && !msg.text.startsWith("/")) {
    const idx = Number(dialog.step.slice(1));
    const step = FIELD_STEPS[idx];
    if (!step) {
      await clearDialog(tgId);
      return send(chat, "Сессия регистрации сброшена. Нажмите «📄 Трудовой договор».", driverKb(!!staff));
    }
    let value = String(msg.text).trim();
    if (step.key.endsWith("_date") || step.key.includes("issued") || step.key.includes("expires") || step.key === "birth_date") {
      const iso = parseRuDate(value);
      if (!iso) {
        await send(chat, "Не понял дату. Введите в формате <b>ДД.ММ.ГГГГ</b>.");
        return;
      }
      value = iso;
    }
    const payload = { ...dialog.payload, [step.key]: value };
    const next = idx + 1;
    if (next < FIELD_STEPS.length) {
      await setDialog(tgId, `f${next}`, payload);
      await send(chat, `✅ Сохранил.\n\n${FIELD_STEPS[next].prompt}`);
      return;
    }
    await setDialog(tgId, "confirm", payload);
    const dates = defaultContractDates();
    await send(chat,
      "Проверьте данные:\n\n" +
      `ФИО: <b>${esc(payload.full_name)}</b>\n` +
      `Гражданство: ${esc(payload.citizenship)}\n` +
      `Дата рождения: ${esc(payload.birth_date)}\n` +
      `Паспорт: ${esc(payload.passport_number)}\n` +
      `ИНН: ${esc(payload.inn)} · СНИЛС: ${esc(payload.snils)}\n` +
      `Адрес: ${esc(payload.address)}\n` +
      `Срок договора: ${esc(payload.contract_start || dates.contract_start)} — ${esc(payload.contract_end || dates.contract_end)}\n` +
      `Работодатель: ООО «АВТОСИЛА» · оклад 40 000 ₽`,
      { inline_keyboard: [[btn("✅ Сформировать договор", "COK"), btn("❌ Заново", "C")]] });
    return;
  }

  if (msg.text === BTN_LOGOUT) {
    await sb.from("i2_telegram").delete().eq("telegram_id", tgId);
    await clearDialog(tgId);
    await send(chat, "👋 Вы вышли.", { remove_keyboard: true });
    return askPhone(chat);
  }
  if (msg.text === BTN_CONTRACT || msg.text === "/contract") {
    return startContract(chat, tgId, d);
  }
  if (msg.text === BTN_VPN || msg.text === "/vpn") {
    return issueVpn(chat, tgId, parkOk, d, link);
  }
  if (msg.text === BTN_DRIVER) {
    await send(chat, "Кабинет водителя 👇", driverKb(!!staff));
  }

  if (msg.text === "/start") {
    await send(chat, "Главное меню бота «Интерсити 2» 👇", driverKb(!!staff));
  }
  d = await refresh(parkOk, d);
  const [text, kb] = await cabinet(parkOk, d, link);
  await send(chat, text, { inline_keyboard: kb });
}

async function onStaffCallback(cq: any, staff: Staff, alsoDriver: boolean) {
  const chat = cq.message.chat.id as number;
  const msgId = cq.message.message_id as number;
  const data = String(cq.data || "");
  const p = await park();
  if (!p) return answer(cq.id, "Парк недоступен");

  if (data === "S") {
    await answer(cq.id);
    const [text, kb] = await staffHome(sb, p.id, staff);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SC|") || data.startsWith("SCR|")) {
    await answer(cq.id);
    const status = data.startsWith("SCR") ? "requested" : "issued";
    const page = Number(data.split("|")[1] || 0);
    const [text, kb] = await staffContractsPage(sb, status, page);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SCI|")) {
    await answer(cq.id);
    const driverId = data.slice(4);
    const [text, kb] = await contractInfo(sb, driverId);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SCS|")) {
    const driverId = data.slice(4);
    const result = await markContractSigned(sb, driverId);
    if (!result.ok) return answer(cq.id, result.error || "Ошибка", true);
    await answer(cq.id, "Подписан");
    await notifyDriverSigned(send, sb, driverId);
    const [text, kb] = await staffContractsPage(sb, "issued", 0);
    return edit(chat, msgId, `✅ Договор отмечен подписанным${result.name ? `: ${esc(result.name)}` : ""}.\n\n` + text, kb);
  }
  if (data.startsWith("SV|")) {
    await answer(cq.id);
    const page = Number(data.split("|")[1] || 0);
    const [text, kb] = await staffVpnPage(sb, page);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SH|")) {
    await answer(cq.id);
    const page = Number(data.split("|")[1] || 0);
    const [text, kb] = await staffShiftsPage(sb, p.id, page);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SHE|")) {
    const shiftId = data.slice(4);
    const result = await staffEndShift(sb, shiftId);
    if (!result.ok) return answer(cq.id, result.error || "Ошибка", true);
    await answer(cq.id, "Смена снята");
    const [text, kb] = await staffShiftsPage(sb, p.id, 0);
    return edit(chat, msgId, "✅ Смена снята сотрудником.\n\n" + text, kb);
  }
  if (data === "ST") {
    await answer(cq.id);
    const [text, kb] = await staffTeamPage(sb, staff);
    return edit(chat, msgId, text, kb);
  }
  if (data === "STA" || data === "STAO") {
    await answer(cq.id);
    await setDialog(cq.from.id, data === "STAO" ? "staff_add_owner" : "staff_add", {});
    return send(chat,
      "➕ Пришлите одним сообщением:\n" +
      "• Telegram id числом или <code>tg:123456789</code>\n" +
      "• или телефон сотрудника\n\n" +
      (data === "STAO" ? "Роль: <b>владелец</b>." : "Роль: <b>менеджер</b>."),
      staffKeyboard(alsoDriver));
  }
  if (data.startsWith("STR|")) {
    const id = data.slice(4);
    const result = await removeStaffMember(sb, staff, id);
    if (!result.ok) return answer(cq.id, result.error || "Ошибка", true);
    await answer(cq.id, "Убран");
    const [text, kb] = await staffTeamPage(sb, staff);
    return edit(chat, msgId, text, kb);
  }
  await answer(cq.id);
}

async function onCallback(cq: any) {
  const chat = cq.message.chat.id as number;
  const msgId = cq.message.message_id as number;
  const data = String(cq.data || "");
  const staff = await loadStaff(sb, cq.from.id);
  const linked = await linkedDriver(cq.from.id);

  // админ-колбэки (S…) — только сотрудникам, профиль водителя не обязателен
  if (data === "S" || data.startsWith("SC") || data.startsWith("SV") || data.startsWith("SH") ||
      data === "ST" || data.startsWith("STA") || data.startsWith("STR")) {
    if (!staff) return answer(cq.id, "Нет доступа сотрудника", true);
    return onStaffCallback(cq, staff, !!linked);
  }

  if (!linked) {
    if (staff) {
      await answer(cq.id);
      return openStaffHome(chat, staff, false);
    }
    await answer(cq.id, "Войдите заново");
    return askPhone(chat);
  }
  const { link } = linked;
  let d = linked.driver;
  const p = await park();
  if (!p) return answer(cq.id, "Парк недоступен");

  if (data === "R") {
    await answer(cq.id, "🔄 Обновляю…");
    d = await refresh(p, d);
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId, text, kb);
  }

  if (data === "C") {
    await answer(cq.id);
    return startContract(chat, cq.from.id, d);
  }

  if (data === "COK") {
    const dialog = await getDialog(cq.from.id);
    await answer(cq.id);
    if (!dialog || dialog.step !== "confirm") {
      return send(chat, "Данные устарели. Начните договор заново.", driverKb(!!staff));
    }
    return finishContract(chat, cq.from.id, d, dialog.payload);
  }

  if (data === "V" || data === "VSHOW") {
    await answer(cq.id);
    if (data === "VSHOW") {
      const vpn = await getVpn(d.id);
      if (vpn?.access_uri) {
        let repaired = false;
        if (vpn.provider_user_id) {
          try {
            await vpnIssuer.syncPresentation(vpn.provider_user_id);
            repaired = true;
          } catch (e) {
            console.error("vpn syncPresentation:", e);
            await send(
              chat,
              "⚠️ Не удалось обновить срок/имя VPN в панели. Напишите диспетчеру или попробуйте ещё раз.",
            );
          }
        }
        return sendVpnKey(chat, vpn.access_uri, { repaired });
      }
      return send(chat, "Ключ не найден. Нажмите «Получить VPN».", driverKb(!!staff));
    }
    return issueVpn(chat, cq.from.id, p, d, link);
  }

  if (data === "B") {
    const contract = await getContract(d.id);
    if (!unlocked(link, contract)) {
      return answer(cq.id, "Сначала нужен подписанный договор", true);
    }
    const price = await shiftPrice(d.id);
    await answer(cq.id);
    if (!price) return edit(chat, msgId, "💳 Стоимость смены не назначена — спросите диспетчера.", [[btn("⬅️ Назад", "R")]]);
    d = await refresh(p, d);
    const until = new Date(Date.now() + MIN_DAYS * 86400_000).toISOString();
    return edit(chat, msgId,
      `🛒 <b>Купить смену за ${money(price)}?</b>\n\n` +
      `Списание — в парк «Интерсити 2».\n` +
      `💰 Баланс: ${money(d.balance)} → ${money(d.balance - price)}\n` +
      `🔒 Отключить не раньше чем через <b>${MIN_DAYS} дней</b> — с ${fmt(until)}.`,
      [[btn("✅ Купить", "Y"), btn("❌ Отмена", "R")]]);
  }

  if (data === "Y") return buyShift(cq, p, d, link);

  if (data === "X") {
    const contract = await getContract(d.id);
    if (!unlocked(link, contract)) return answer(cq.id, "Нет доступа к смене", true);
    const shift = await activeShift(d.id);
    if (!shift) {
      await answer(cq.id, "Смена не подключена");
    } else if (Date.now() < Date.parse(shift.min_end_at)) {
      return answer(cq.id, `🔒 Отключить можно с ${fmt(shift.min_end_at)}`, true);
    } else {
      await answer(cq.id);
      return edit(chat, msgId, "⛔ <b>Отключить смену?</b>\n\nДеньги за смену не возвращаются.",
        [[btn("✅ Отключить", "XY"), btn("❌ Отмена", "R")]]);
    }
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId, text, kb);
  }

  if (data === "XY") {
    const shift = await activeShift(d.id);
    if (shift && Date.now() < Date.parse(shift.min_end_at)) {
      return answer(cq.id, `🔒 Отключить можно с ${fmt(shift.min_end_at)}`, true);
    }
    if (shift) {
      await sb.from("shifts").update({ status: "ended", ended_at: new Date().toISOString() }).eq("id", shift.id);
    }
    await answer(cq.id, "Смена отключена");
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId, "✅ <b>Смена отключена.</b>\n\n" + text, kb);
  }

  await answer(cq.id);
}

async function buyShift(cq: any, p: Park, d: Driver, link: Link) {
  const chat = cq.message.chat.id as number;
  const msgId = cq.message.message_id as number;
  const contract = await getContract(d.id);
  if (!unlocked(link, contract)) return answer(cq.id, "Нужен подписанный договор", true);
  const price = await shiftPrice(d.id);
  if (!price) return answer(cq.id, "Стоимость смены не назначена", true);
  if (await activeShift(d.id)) {
    await answer(cq.id, "Смена уже подключена");
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId, text, kb);
  }
  d = await refresh(p, d);
  if (d.balance < price) {
    return answer(cq.id, `Недостаточно средств: ${money(d.balance)}, смена ${money(price)}.`, true);
  }

  const now = new Date();
  const { data: shift, error } = await sb.from("shifts").insert({
    driver_id: d.id, park_id: p.id, price, status: "pending", telegram_id: cq.from.id,
    started_at: now.toISOString(), min_end_at: new Date(now.getTime() + MIN_DAYS * 86400_000).toISOString(),
  }).select().single();
  if (error) return answer(cq.id, "Покупка уже обрабатывается…");
  await answer(cq.id, "⏳ Покупаю смену…");

  try {
    await chargeDriver(
      p, d, price,
      `Покупка смены Интерсити 2 (бот), ${fmt(now.toISOString())}`,
      shift.id,
    );
  } catch (e) {
    console.error("списание смены:", e);
    await sb.from("shifts").update({ status: "failed", error: String(e).slice(0, 500) }).eq("id", shift.id);
    return edit(chat, msgId, "❌ Не удалось оплатить смену.", [[btn("⬅️ В кабинет", "R")]]);
  }
  await sb.from("shifts").update({ status: "active" }).eq("id", shift.id);
  d = { ...d, balance: d.balance - price };
  await sb.from("drivers").update({ balance: d.balance }).eq("id", d.id);
  const [text, kb] = await cabinet(p, d, link);
  return edit(chat, msgId, "✅ <b>Смена куплена!</b>\n\n" + text, kb);
}

// ---------- HTTP ----------

function i2TaskAuthorized(req: Request): boolean {
  const secret = req.headers.get("x-i2-secret") || "";
  const billing = Deno.env.get("INTERCITY2_BILLING_SECRET") || "";
  if (billing && secret === billing) return true;
  if (settings?.webhook_secret && secret === settings.webhook_secret) return true;
  return false;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  // Gateway подписки для INCY (без Telegram secret — авторизация HMAC ?t=).
  if (url.searchParams.get("task") === "vpn_sub") {
    return handleVpnSub(req, url);
  }

  // Ежемесячные списания VPN (cron / ручной вызов с секретом), без setWebhook.
  if (url.searchParams.get("task") === "vpn_billing") {
    const secret = req.headers.get("x-i2-secret") || "";
    const expected = Deno.env.get("INTERCITY2_BILLING_SECRET") || "";
    if (!expected || secret !== expected) return new Response("forbidden", { status: 403 });
    try {
      await ensureSettings().catch(() => null);
      const p = await park();
      if (!p) return new Response("no park", { status: 500 });
      await processVpnBilling(p);
      return new Response("ok");
    } catch (e) {
      console.error("vpn_billing:", e);
      return new Response("error", { status: 500 });
    }
  }

  // IP-guard cron: уникальные IP за окно → disable/rotate + notify.
  if (url.searchParams.get("task") === "vpn_ip_guard") {
    try {
      await ensureSettings().catch(() => null);
    } catch { /* optional */ }
    if (!i2TaskAuthorized(req)) return new Response("forbidden", { status: 403 });
    try {
      const out = await processVpnIpGuard();
      return new Response(JSON.stringify(out), {
        headers: { "Content-Type": "application/json" },
      });
    } catch (e) {
      console.error("vpn_ip_guard:", e);
      return new Response(JSON.stringify({ ok: false, error: String(e).slice(0, 200) }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  // Force-repair Hiddify presentation for active keys (name/30d/usage).
  // Auth: x-i2-secret == INTERCITY2_BILLING_SECRET, или webhook secret бота.
  if (url.searchParams.get("task") === "vpn_repair") {
    try {
      await ensureSettings();
    } catch {
      return new Response("not configured", { status: 500 });
    }
    if (!i2TaskAuthorized(req)) return new Response("forbidden", { status: 403 });
    try {
      const only = (url.searchParams.get("provider_user_id") || "").trim();
      let q = sb.from("i2_vpn").select("id, driver_id, provider, provider_user_id, status, access_uri, panel_access_uri")
        .eq("status", "active")
        .eq("provider", "hiddify")
        .not("provider_user_id", "is", null);
      if (only) q = q.eq("provider_user_id", only);
      const { data: rows, error } = await q.limit(50);
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });
      const results: Array<Record<string, unknown>> = [];
      for (const row of rows || []) {
        const pid = String(row.provider_user_id || "");
        if (!pid) continue;
        try {
          await vpnIssuer.syncPresentation(pid);
          const panelUri = String(row.panel_access_uri || row.access_uri || "");
          if (panelUri) {
            const wrapped = await toDriverAccessUri(panelUri, pid);
            await sb.from("i2_vpn").update({
              access_uri: wrapped.accessUri,
              panel_access_uri: wrapped.panelAccessUri,
            }).eq("id", row.id);
          }
          let panel: Record<string, unknown> | null = null;
          try {
            panel = vpnIssuer.getUserPresentation
              ? await vpnIssuer.getUserPresentation(pid)
              : null;
          } catch (e) {
            panel = { verify_error: String(e).slice(0, 160) };
          }
          results.push({ provider_user_id: pid, status: "ok", panel, gateway: true });
        } catch (e) {
          console.error("vpn_repair:", e);
          results.push({ provider_user_id: pid, status: "error", error: String(e).slice(0, 200) });
        }
      }
      return new Response(JSON.stringify({ repaired: results.length, results }), {
        headers: { "Content-Type": "application/json" },
      });
    } catch (e) {
      console.error("vpn_repair:", e);
      return new Response("error", { status: 500 });
    }
  }

  if (!settings) {
    try {
      await ensureSettings();
    } catch {
      return new Response("not configured", { status: 500 });
    }
  }
  if (req.headers.get("x-telegram-bot-api-secret-token") !== settings!.webhook_secret) {
    return new Response("forbidden", { status: 403 });
  }
  try {
    const update = await req.json();
    if (update.callback_query) await onCallback(update.callback_query);
    else if (update.message) await onMessage(update.message);
  } catch (e) {
    console.error("ошибка обработки:", e);
  }
  return new Response("ok");
});
