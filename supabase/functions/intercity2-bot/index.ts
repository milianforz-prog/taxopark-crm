// Telegram-бот парка «Интерсити 2» (отдельный от driver-bot).
// Смена · регистрация с трудовым договором · VPN 249 ₽/мес.
// Деплой/setWebhook не входят в эту задачу — только код.
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  BTN_LANGUAGE, isLanguage, languageButton, languageKeyboard, languagePrompt,
  localizeOutgoing, needsLanguageChoice, readLanguage, replyAliases, saveLanguage, t,
  type Translator, translator, translatorFor, withLanguage,
} from "./i18n/index.ts";
import { defaultContractDates, type ContractFields } from "./contract/employer.ts";
import { generateContractFiles } from "./contract/generate.ts";
import {
  addStaffMember,
  buildShiftReport,
  BTN_ADMIN,
  BTN_DRIVER,
  BTN_STAFF_HOME,
  BTN_STAFF_TEAM,
  CAR_CLASS_LABEL,
  CAR_CLASSES,
  CITY_LABEL,
  contractInfo,
  EMP_LABEL,
  listStaffTelegramIds,
  loadStaff,
  markContractSignedWithFile,
  notifyDriverSigned,
  PARK_PERCENTS,
  parseWorkRulePercent,
  removeStaffMember,
  SB_ROW_PAGE,
  setClassPrice,
  staffAppCard,
  staffAppsPage,
  staffBotRegsPage,
  staffBulkDriversPage,
  staffContractsPage,
  staffDriverCard,
  staffDriverCarClassConfirm,
  staffDriverCarClassPicker,
  staffDriverEndShiftConfirm,
  staffDriverEnableShiftCity,
  staffDriverEnableShiftConfirm,
  staffDriverSearch,
  staffDriverWorkRuleConfirm,
  staffDriversPage,
  staffEndShiftByDriver,
  STAFF_WORK_RULE_PERCENTS,
  SHIFT_MIN_PAID_DAYS,
  staffHome,
  staffKeyboard,
  staffPricesPage,
  staffReferralPage,
  staffReportPeriodPage,
  staffReportsHome,
  staffSection,
  staffShiftsPage,
  staffTariffDriversPage,
  staffTariffsHome,
  staffTeamPage,
  staffVpnPage,
  staffWorkingPage,
  type StaffSection,
  type TariffRuleInfo,
  isFleetOnline,
  summarizeOnline,
  type CarClass,
  type OnlineDriverRow,
  type OnlineLiveMeta,
  type Staff,
} from "./staff.ts";
import {
  buildReportXlsx,
  REPORT_KIND_LABEL,
  REPORT_PERIOD_LABEL,
  type ReportKind,
  type ReportPeriod,
} from "./reports_xlsx.ts";
import {
  APPROVAL_PENDING_SAFE_REPLY,
  APPROVAL_REJECT_DRIVER_TEXT,
  classifyDriverRequest,
  decideApproval,
  driverConfirmText,
  getApproval,
  getApprovalByMessageId,
  insertApproval,
  isCashPaymentRequest,
  notifyApprovalConfirmedWebhook,
  shouldDeferAgentWake,
  shouldWakeAgentAfterConfirm,
  staffApprovalCard,
  staffApprovalNotifyKb,
  staffApprovalNotifyText,
  staffApprovalsPage,
  textClaimsPrematureOps,
  type ApprovalKind,
  type ApprovalRow,
} from "./approvals.ts";
import {
  clipBody,
  composePromptDriver,
  composePromptStaff,
  DAY6_FREE_CLAIM_REPLY,
  dispatchPhotoBody,
  DISPATCH_FIRST_ACK_TEXT,
  driverClaimsFreeSixthDay,
  getMessage,
  inboxItemWithWho,
  insertMessage,
  listStaleUnansweredNeedingAck,
  listThreadMessages,
  listUnansweredInbox,
  loadDispatchAutoAckConfig,
  markThreadAnswered,
  notifyAgentWebhook,
  resolveApplicationTarget,
  resolveDriverTelegram,
  staffDriverThreadCard,
  staffInboundNotifyKb,
  staffInboundNotifyText,
  staffMessageCard,
  staffMessagesPage,
  staffOutboundNotifyKb,
  staffOutboundNotifyText,
  threadHasRecentFirstAck,
  threadKeyForApplication,
  threadKeyForDriverTg,
  updateMessageDriverTgId,
  updateMessageNotifyId,
} from "./messages.ts";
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
import {
  canAffordShiftCharge,
  createDriverInPark,
  ensureCashlessBalanceLimit,
  ensureShiftBalanceLimit,
  findInFleetByLicense,
  findInParkByPhone,
  isBelowShiftBalanceFloor,
  listWorkRules,
  markCashlessDriver,
  NEW_DRIVER_PARK_PERCENT,
  parkPercentForCity,
  resolveWorkRuleByPercent,
  restoreCashlessBalanceLimitIfNeeded,
  setDriverCarClass,
  setDriverWorkPercent,
  SHIFT_BALANCE_FLOOR,
  SHIFT_OFF_PARK_PERCENT,
  SHIFT_ON_PARK_PERCENT,
  toFleetPhone,
  upsertCrmDriverFromFleet,
  type EmploymentType,
  type TaxSystem,
} from "./park_add.ts";
import {
  issueOtp,
  smsAuthDisabled,
  smsConfigured,
  verifyOtp,
  type OtpPurpose,
} from "./sms_otp.ts";
import {
  catalogMeta,
  classForYear,
  formatCatalogClass,
  listCatalogBrands,
  listModelsForBrand,
  normalizeCarToken,
  resolveClassFromCar,
  seedCarCatalog,
} from "./car_catalog.ts";
import {
  CAR_COLORS,
  createCarInFleet,
  FUEL_TYPES,
  fuelLabel,
  isValidSts,
  isValidVin,
  normalizePlate,
  normalizeSts,
  normalizeVin,
  parseCarYear,
  TRANSMISSIONS,
  transmissionLabel,
  type FuelType,
  type Transmission,
} from "./car_create.ts";
import {
  formatImportReport,
  importActiveFleetShifts,
  type ImportResult,
} from "./import_shifts.ts";
import {
  acceptTypedInviteCode,
  clearInviteChoice,
  createDriverReferral,
  DRIVER_REFERRAL_FLEET_AMOUNT,
  driverInviteScreen,
  driverReferralPayoutsEnabled,
  ensureDriverInviteCode,
  inviteShareText,
  inviteStepView,
  keepLinkedInviteCode,
  keptInviteFields,
  markDriverReferralApproved,
  processDriverReferralCron,
  rejectDriverReferralForApplication,
  retireReplacedDriverReferrals,
  settleDriverReferralsForInvitee,
  staffDecideDriverInvite,
  staffDriverInviteCard,
  staffDriverInvitesPage,
} from "./driver_referral.ts";
import { normalizeInviteCode } from "./driver_referral_rules.ts";

const FLEET = "https://fleet-api.taxi.yandex.net";
const MIN_DAYS = 6;
const VPN_PRICE = 249;

function vpnProfileTitle(): string {
  const t = (Deno.env.get("VPN_PROFILE_TITLE") || "").trim();
  return t || "Интерсити VPN";
}
/** Плата за подключение нового водителя (path=new) при approve заявки. */
const CONNECT_FEE = 3000;
const TZ = "Europe/Moscow";
const CLASS_RANK: Record<CarClass, number> = {
  econom: 1, comfort: 2, comfort_plus: 3, business: 4, premier: 5, ultima: 6,
};

type FleetCar = {
  id: string;
  brand: string | null;
  model: string | null;
  number: string | null;
  category: string[];
  status?: string | null;
};

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

type Park = { id: string; name: string; fleet_park_id: string; client_id: string; api_key: string };
type Driver = {
  id: string; park_id: string; last_name: string | null; first_name: string | null; middle_name: string | null;
  phone: string | null; work_status: string | null; current_status: string | null; balance: number;
  car: string | null; car_number: string | null; hire_date: string | null;
  car_brand?: string | null; car_model?: string | null;
  car_class?: string | null; car_class_source?: string | null;
  city?: string | null; park_percent?: number | null;
};

type CityCode = "spb" | "msk" | "other";

const driverT = (telegramId: number) => translatorFor(sb, telegramId);
const cityLabel = (code: CityCode, tr: Translator = t) => tr(CITY_LABEL[code]);
const classLabel = (code: CarClass, tr: Translator = t) => tr(CAR_CLASS_LABEL[code]);

function parseCityCode(raw: string | null | undefined): CityCode {
  return raw === "msk" || raw === "other" || raw === "spb" ? raw : "spb";
}

const BRAND_PAGE = 10;
const MODEL_PAGE = 8;

function catalogBrandLetters(): string[] {
  const set = new Set<string>();
  for (const b of listCatalogBrands()) {
    const ch = String(b || "").trim().charAt(0).toUpperCase();
    if (ch) set.add(ch);
  }
  return [...set].sort((a, b) => a.localeCompare(b, "en"));
}

function brandsForLetter(letter: string): string[] {
  const L = String(letter || "").toUpperCase();
  return listCatalogBrands().filter((b) => b.charAt(0).toUpperCase() === L);
}
type Shift = {
  id: string; price: number; status: string; started_at: string; min_end_at: string;
  last_charged_at: string | null; next_charge_at: string | null; charge_count: number;
  telegram_id: number | null;
};
type Link = {
  telegram_id: number; driver_id: string; phone: string;
  is_existing: boolean; path: "new" | "existing" | null;
};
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
  last_charged_at?: string | null;
  started_at?: string | null;
};
type Btn = { text: string; callback_data: string };

let settings: { token: string; webhook_secret: string } | null = null;
let cachedBotUsername: string | null = null;
const vpnIssuer = createVpnIssuer();

async function getBotUsername(): Promise<string | null> {
  if (cachedBotUsername) return cachedBotUsername;
  try {
    const me = await tg("getMe", {});
    const u = me?.result?.username;
    if (u) {
      cachedBotUsername = String(u);
      return cachedBotUsername;
    }
  } catch (e) {
    console.error("getBotUsername:", e);
  }
  return null;
}

/** Достаёт referral из payload диалога / start-параметра. */
function referralFromPayload(payload: Record<string, unknown> | null | undefined) {
  if (!payload) return { referrer_staff_id: null as string | null, referral_code_used: null as string | null, start_payload: null as string | null };
  return {
    referrer_staff_id: payload.referrer_staff_id ? String(payload.referrer_staff_id) : null,
    referral_code_used: payload.referral_code_used ? String(payload.referral_code_used) : null,
    start_payload: payload.start_payload ? String(payload.start_payload) : null,
  };
}

async function resolveReferralCode(codeRaw: string): Promise<{
  staff_id: string; code: string;
} | null> {
  const code = String(codeRaw || "").trim().toLowerCase();
  if (!code || code.length > 32) return null;
  const { data } = await sb.from("i2_staff")
    .select("id, referral_code, active")
    .ilike("referral_code", code)
    .eq("active", true)
    .maybeSingle();
  if (!data?.id || !data.referral_code) return null;
  return { staff_id: String(data.id), code: String(data.referral_code) };
}

/** Парсит /start payload: inv_<код водителя> или ref_<код сотрудника>. */
async function referralFromStartArg(startArg: string): Promise<Record<string, unknown>> {
  const raw = String(startArg || "").trim();
  if (!raw) return {};
  const inv = raw.match(/^inv[_-]([a-zA-Z0-9]{6})$/i);
  if (inv) {
    return {
      start_payload: raw,
      invite_from_link: true,
      invite_code_prefill: normalizeInviteCode(inv[1]),
    };
  }
  const m = raw.match(/^ref[_-]?([a-zA-Z0-9]{2,32})$/i);
  if (!m) return { start_payload: raw };
  const hit = await resolveReferralCode(m[1]);
  if (!hit) return { start_payload: raw };
  return {
    start_payload: raw,
    referral_code_used: hit.code,
    referrer_staff_id: hit.staff_id,
  };
}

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

const send = (chat: number, text: string, markup?: unknown, replyToMessageId?: number) => {
  const params: Record<string, unknown> = {
    chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true,
  };
  // не слать reply_markup: undefined — и всегда передавать валидную клавиатуру целиком
  if (markup != null) params.reply_markup = markup;
  if (replyToMessageId != null && Number.isFinite(replyToMessageId)) {
    params.reply_to_message_id = replyToMessageId;
    params.allow_sending_without_reply = true;
  }
  return tg("sendMessage", params);
};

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
const BTN_DISPATCH = "💬 Связаться с диспетчером";
const BTN_LOGOUT = "🚪 Выйти";
const BTN_SHOW_VPN = "🔐 Показать ключ VPN";
const menuAliases = replyAliases([
  BTN_CABINET, BTN_CONTRACT, BTN_VPN, BTN_SHOW_VPN, BTN_DISPATCH, BTN_LOGOUT, BTN_LANGUAGE,
]);

/** Reply-кнопки кабинета: при открытом чате диспетчера выполнять действие, не слать текст. */
function isDriverMenuButton(text: string): boolean {
  const key = text.trim();
  return menuAliases.has(key) || [BTN_ADMIN, BTN_DRIVER, BTN_STAFF_HOME, BTN_STAFF_TEAM].includes(key);
}

function canonicalMenu(text: string): string {
  const raw = String(text || "").trim();
  return menuAliases.get(raw) || raw;
}

async function driverDispatchText(telegramId: number, body: string): Promise<string> {
  const language = await readLanguage(sb, telegramId) ?? "ru";
  const tr = translator(language);
  return `${tr("💬 <b>Сообщение от диспетчера</b>")}\n\n${esc(localizeOutgoing(language, body))}`;
}

async function offerLanguage(
  chat: number,
  tgId: number,
  payload: Record<string, unknown>,
  resumeStep: string,
) {
  const kept = { ...payload };
  delete kept.resume_step;
  await setDialog(tgId, "await_language", { ...kept, resume_step: resumeStep });
  await send(chat, languagePrompt, languageKeyboard());
}

async function showUnlinkedEntry(chat: number, refPayload: Record<string, unknown>) {
  if (refPayload.invite_from_link) {
    await send(chat, t(
      "🎁 Вы пришли по приглашению водителя парка «Интерсити 2». Код подставится при регистрации, его можно изменить.",
    ));
  } else if (refPayload.referral_code_used) {
    await send(chat, t(
      "🎁 Вы открыли бота по приглашению (<code>{0}</code>).\nПосле регистрации и подтверждения сотрудником с баланса спишется <b>{1} ₽</b> за подключение.",
      esc(String(refPayload.referral_code_used)),
      CONNECT_FEE,
    ));
  }
  return askPhone(chat);
}

function driverKb(isStaffMember: boolean, tr: Translator = t) {
  return {
    keyboard: [
      [{ text: tr(BTN_CABINET) }, { text: tr(BTN_CONTRACT) }],
      [{ text: tr(BTN_VPN) }, { text: tr(BTN_DISPATCH) }],
      [{ text: tr(BTN_LANGUAGE) }, { text: tr(BTN_LOGOUT) }],
      ...(isStaffMember ? [[{ text: BTN_ADMIN }]] : []),
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}
/** Контакт TG — только для whitelist сотрудников / «Мой налог», не для Яндекс Про. */
const PHONE_KB = () => ({
  keyboard: [[{ text: t("📱 Отправить номер телефона"), request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
});

function otpResendKb(purpose: OtpPurpose): { inline_keyboard: Btn[][] } {
  return {
    inline_keyboard: [[btn(t("🔄 Отправить код ещё раз"), `OTP|${purpose}`)]],
  };
}

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const money = (x: number) => (x < 0 ? "−" : "") + Math.abs(Math.round(x)).toLocaleString("ru-RU").replace(/,/g, " ") + " ₽";
const fmt = (iso: string) =>
  new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    .format(new Date(iso)).replace(",", "");
/** Дата YYYY-MM-DD в Europe/Moscow — для идемпотентности дневного списания. */
const moscowDateKey = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
/** Следующая полуночь Europe/Moscow (МСК = UTC+3, без DST). */
function nextMoscowMidnight(from = new Date()): Date {
  const mskMin = 3 * 60;
  const shifted = new Date(from.getTime() + mskMin * 60_000);
  return new Date(Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate() + 1,
    0, 0, 0, 0,
  ) - mskMin * 60_000);
}

/** Minutes since Moscow midnight. */
function moscowMinutes(d = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const hour = Number(parts.find((p) => p.type === "hour")?.value || 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value || 0);
  return hour * 60 + minute;
}
/** 23:58 MSK. Before this, a row stored at the upcoming midnight is not due. */
const SHIFT_BILLING_OPEN_MIN = 23 * 60 + 58;
/** Night charge that starts at 23:58 belongs to the upcoming Moscow date. */
function shiftBillingDateKey(when = new Date()): string {
  if (moscowMinutes(when) >= SHIFT_BILLING_OPEN_MIN) {
    return moscowDateKey(new Date(when.getTime() + 24 * 3600_000));
  }
  return moscowDateKey(when);
}
/** From 23:58 MSK, shifts scheduled for the upcoming midnight are already due. */
function shiftBillingDueBefore(now = new Date()): string {
  if (moscowMinutes(now) >= SHIFT_BILLING_OPEN_MIN) return nextMoscowMidnight(now).toISOString();
  return now.toISOString();
}
/** Next nightly charge starts at 23:58 MSK. Stored as the following midnight. */
function nextShiftChargeAt(from = new Date()): Date {
  const midnight = nextMoscowMidnight(from);
  if (moscowMinutes(from) >= SHIFT_BILLING_OPEN_MIN) return new Date(midnight.getTime() + 24 * 3600_000);
  return midnight;
}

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

async function fleetPutQuery(p: Park, path: string, query: Record<string, string>) {
  const qs = new URLSearchParams(query).toString();
  const res = await fetch(`${FLEET}${path}?${qs}`, {
    method: "PUT",
    headers: {
      "Accept-Language": "ru",
      "X-Client-ID": p.client_id, "X-API-Key": p.api_key, "X-Park-ID": p.fleet_park_id,
    },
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
    // Долг подключения покрыт → реферальный payout pending → paid.
    if (fresh.balance >= 0) {
      try {
        await settleReferralPayoutsForDriver(d.id, fresh.balance);
      } catch (e) {
        console.error("referral settle on refresh:", e);
      }
      try {
        await settleDriverReferralsForInvitee(
          sb,
          d.id,
          fresh.balance,
          fresh.work_status,
          notifyDriverReferral,
          (args) => creditDriverReferralFleet(p, args),
          (id) => fleetDriverLicense(p, id),
        );
      } catch (e) {
        console.error("driver referral settle on refresh:", e);
      }
    }
    return fresh;
  } catch (e) {
    console.error("refresh:", e);
    return d;
  }
}

async function getLink(tgId: number): Promise<Link | null> {
  const { data } = await sb.from("i2_telegram").select("*").eq("telegram_id", tgId).maybeSingle();
  if (!data) return null;
  return {
    ...data,
    path: data.path === "new" || data.path === "existing" ? data.path : null,
  } as Link;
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

function pickCarClass(categories: unknown): CarClass | null {
  const list = Array.isArray(categories)
    ? categories.map((c) => String(c).toLowerCase().replace(/-/g, "_"))
    : [];
  let best: CarClass | null = null;
  for (const c of list) {
    let mapped: CarClass | null = null;
    if (c === "econom" || c === "eco" || c === "start" || c === "standart") mapped = "econom";
    else if (c === "comfort") mapped = "comfort";
    else if (c === "comfort_plus" || c === "comfortplus") mapped = "comfort_plus";
    else if (c === "business" || c === "vip") mapped = "business";
    else if (c === "ultimate" || c === "premier") mapped = "premier";
    else if (c === "maybach" || c === "ultima") mapped = "ultima";
    if (mapped && (!best || CLASS_RANK[mapped] > CLASS_RANK[best])) best = mapped;
  }
  return best;
}

function carLabel(car: FleetCar): string {
  return [car.brand, car.model, car.number].filter(Boolean).join(" ") || car.id.slice(0, 8);
}

function normalizeCar(raw: Record<string, unknown> | null | undefined): FleetCar | null {
  if (!raw?.id) return null;
  const cats = raw.category ?? raw.categories;
  return {
    id: String(raw.id),
    brand: raw.brand ? String(raw.brand) : null,
    model: raw.model ? String(raw.model) : null,
    number: raw.number ? String(raw.number) : null,
    category: Array.isArray(cats) ? cats.map(String) : [],
    status: raw.status ? String(raw.status) : null,
  };
}

async function driverBoundCar(p: Park, driverId: string): Promise<FleetCar | null> {
  try {
    const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: { park: { id: p.fleet_park_id, driver_profile: { id: [driverId] } } },
      fields: {
        car: ["id", "brand", "model", "number", "category", "status"],
        driver_profile: ["id"],
      },
      limit: 1,
    });
    return normalizeCar(resp.driver_profiles?.[0]?.car);
  } catch (e) {
    console.error("bound car:", e);
    return null;
  }
}

async function findCarsByPlate(p: Park, plate: string): Promise<FleetCar[]> {
  const text = String(plate || "").trim();
  if (text.length < 3) return [];
  const resp = await fleet(p, "/v1/parks/cars/list", {
    query: { park: { id: p.fleet_park_id }, text },
    fields: { car: ["id", "brand", "model", "number", "category", "status"] },
    limit: 12,
  });
  return (resp.cars || []).map((c: Record<string, unknown>) => normalizeCar(c)).filter(Boolean) as FleetCar[];
}

async function getCarById(p: Park, carId: string): Promise<FleetCar | null> {
  const resp = await fleet(p, "/v1/parks/cars/list", {
    query: { park: { id: p.fleet_park_id, car: { id: [carId] } } },
    fields: { car: ["id", "brand", "model", "number", "category", "status"] },
    limit: 1,
  });
  return normalizeCar(resp.cars?.[0]);
}

async function bindCarToDriver(p: Park, driverId: string, carId: string) {
  await fleetPutQuery(p, "/v1/parks/driver-profiles/car-bindings", {
    park_id: p.fleet_park_id,
    driver_profile_id: driverId,
    car_id: carId,
  });
}

/** Записать привязанное Fleet-авто + класс из каталога СПб в CRM `drivers`. */
async function persistDriverCarFromFleet(
  driverId: string,
  car: FleetCar,
  carClass: CarClass | null,
): Promise<void> {
  const brand = car.brand || null;
  const model = car.model || null;
  const patch: Record<string, unknown> = {
    car_brand: brand,
    car_model: model,
    car: [brand, model].filter(Boolean).join(" ") || null,
    car_number: car.number || null,
    updated_at: new Date().toISOString(),
  };
  if (carClass && CAR_CLASSES.includes(carClass)) {
    patch.car_class = carClass;
    patch.car_class_source = "catalog";
  }
  const { error } = await sb.from("drivers").update(patch).eq("id", driverId);
  if (error) throw new Error(`drivers car update: ${error.message}`);
}

function plateSearchPrompt(): string {
  return [
    t("🚗 Введите <b>госномер</b> авто (как в Яндекс Про), например <code>А123ВС777</code> или фрагмент <code>А123ВС</code>."),
    "",
    t("Если авто уже в парке — привяжем и назначим класс из каталога Яндекс Про (СПб)."),
    t("Если нет — заведём новое: марка/модель, год, цвет, VIN, СТС, КПП, топливо."),
  ].join("\n");
}

function plateNotFoundKb(plate: string, purpose: "add" | "shift"): Btn[][] {
  return [
    [btn(t("🆕 Завести новое авто"), `CCN|${purpose}`)],
    [btn(t("🔍 Другой номер"), purpose === "add" ? "CA" : "BS")],
    [btn(t("⬅️ Назад"), purpose === "add" ? "R" : "B")],
  ];
}

async function plateSearchResultsKb(
  plate: string,
  cars: FleetCar[],
  selectPrefix: "BC" | "AC",
  againData: string,
  backData: string,
): Promise<[string, Btn[][]]> {
  const kb: Btn[][] = cars.map((c) => {
    const offerClass = resolveClassFromCar(
      c.brand, c.model, undefined, undefined, carLabel(c),
    ).carClass;
    const label = offerClass ? classLabel(offerClass) : "?";
    return [btn(`${carLabel(c).slice(0, 48)} · ${label}`, `${selectPrefix}|${c.id}`)];
  });
  kb.push([btn(t("🔍 Другой номер"), againData)], [btn(t("⬅️ Назад"), backData)]);
  return [
    t("🔍 Найдено по «{0}» — выберите авто:", esc(plate)),
    kb,
  ];
}

async function addCarConfirmScreen(car: FleetCar): Promise<[string, Btn[][]] | { error: string }> {
  const resolved = resolveClassFromCar(
    car.brand,
    car.model,
    undefined,
    undefined,
    carLabel(car),
  );
  if (!resolved.carClass) {
    return {
      error: t("Марка/модель найдены в парке, но класс по каталогу СПб не определён. Спросите диспетчера или выберите другую машину."),
    };
  }
  const text = [
    t("🚗 <b>Добавить это авто?</b>"),
    "",
    t("Номер: <b>{0}</b>", esc(car.number || "—")),
    t("Марка/модель: <b>{0}</b>", esc([car.brand, car.model].filter(Boolean).join(" ") || "—")),
    t("Класс (каталог Яндекс Про): <b>{0}</b>", esc(classLabel(resolved.carClass))),
    "",
    t("Авто будет привязано к вашему профилю в Яндекс Про и сохранено в кабинете."),
  ].join("\n");
  return [text, [[btn(t("✅ Добавить"), "ACY"), btn(t("❌ Отмена"), "R")]]];
}

/** Мастер создания авто в Fleet: буква марки. */
async function askCreateCarLetter(chat: number, plate: string) {
  const letters = catalogBrandLetters();
  const lines = [
    t("🆕 Авто <b>{0}</b> ещё нет в парке — заведём в Яндекс Про.", esc(plate)),
    "",
    t("Выберите <b>марку</b> из классификатора Яндекс Про (СПб)."),
    t("Сначала буква марки:"),
  ];
  const kb: Btn[][] = [];
  for (let i = 0; i < letters.length; i += 6) {
    kb.push(letters.slice(i, i + 6).map((L) => btn(L, `CCLT|${L}`)));
  }
  kb.push([btn(t("❌ Отмена"), "R")]);
  await send(chat, lines.join("\n"), { inline_keyboard: kb });
}

async function askCreateCarBrand(chat: number, letter: string, page = 0) {
  const brands = brandsForLetter(letter);
  const from = page * BRAND_PAGE;
  const slice = brands.slice(from, from + BRAND_PAGE);
  const totalPages = Math.max(1, Math.ceil(brands.length / BRAND_PAGE) || 1);
  const kb: Btn[][] = [];
  for (let i = 0; i < slice.length; i++) {
    kb.push([btn(slice[i].slice(0, 64), `CCB|${letter}|${from + i}`)]);
  }
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `CCBL|${letter}|${page - 1}`));
  if (from + BRAND_PAGE < brands.length) nav.push(btn("➡️", `CCBL|${letter}|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([btn(t("↩️ К буквам"), "CCBR")], [btn(t("❌ Отмена"), "R")]);
  await send(chat,
    t("🚗 Марки на «<b>{0}</b>» · стр. {1}/{2}", esc(letter), page + 1, totalPages),
    { inline_keyboard: kb });
}

async function askCreateCarModel(chat: number, brand: string, page = 0) {
  const models = listModelsForBrand(brand);
  const from = page * MODEL_PAGE;
  const slice = models.slice(from, from + MODEL_PAGE);
  const totalPages = Math.max(1, Math.ceil(models.length / MODEL_PAGE) || 1);
  const kb: Btn[][] = [];
  slice.forEach((m, i) => {
    const label = `${m.model} · ${classLabel(m.default_class)}`;
    kb.push([btn(label.slice(0, 64), `CCM|${from + i}`)]);
  });
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `CCML|${page - 1}`));
  if (from + MODEL_PAGE < models.length) nav.push(btn("➡️", `CCML|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([btn(t("↩️ К маркам"), "CCBR")], [btn(t("❌ Отмена"), "R")]);
  await send(chat,
    t("🚗 Марка: <b>{0}</b> · стр. {1}/{2}\nВыберите модель:", esc(brand), page + 1, totalPages),
    { inline_keyboard: kb });
}

async function askCreateCarColor(chat: number) {
  const kb: Btn[][] = [];
  for (let i = 0; i < CAR_COLORS.length; i += 2) {
    const row: Btn[] = [btn(t(CAR_COLORS[i]), `CCCOL|${i}`)];
    if (CAR_COLORS[i + 1]) row.push(btn(t(CAR_COLORS[i + 1]), `CCCOL|${i + 1}`));
    kb.push(row);
  }
  kb.push([btn(t("❌ Отмена"), "R")]);
  await send(chat, t("🎨 Выберите <b>цвет</b> авто (как в СТС / справочнике Яндекс):"), {
    inline_keyboard: kb,
  });
}

async function askCreateCarTransmission(chat: number) {
  const kb: Btn[][] = TRANSMISSIONS.map(({ label, code }) => [btn(t(label), `CCTR|${code}`)]);
  kb.push([btn(t("❌ Отмена"), "R")]);
  await send(chat, t("⚙️ Выберите <b>коробку передач</b>:"), { inline_keyboard: kb });
}

async function askCreateCarFuel(chat: number) {
  const kb: Btn[][] = FUEL_TYPES.map(({ label, code }) => [btn(t(label), `CCFU|${code}`)]);
  kb.push([btn(t("❌ Отмена"), "R")]);
  await send(chat, t("⛽ Выберите <b>тип топлива</b>:"), { inline_keyboard: kb });
}

function createCarSummary(payload: Record<string, unknown>): string {
  const cls = payload.car_class && CAR_CLASSES.includes(payload.car_class as CarClass)
    ? classLabel(payload.car_class as CarClass)
    : "—";
  return [
    t("🆕 <b>Создать авто в Яндекс Про?</b>"),
    "",
    t("Номер: <b>{0}</b>", esc(String(payload.plate || ""))),
    t("Марка/модель: <b>{0}</b>", esc(`${payload.car_brand || ""} ${payload.car_model || ""}`)),
    t("Класс: <b>{0}</b>", esc(cls)),
    t("Год: <b>{0}</b>", esc(String(payload.year || ""))),
    t("Цвет: <b>{0}</b>", esc(t(String(payload.color || "")))),
    `VIN: <b>${esc(String(payload.vin || ""))}</b>`,
    t("СТС: <b>{0}</b>", esc(String(payload.sts || ""))),
    t("КПП: <b>{0}</b>", esc(t(transmissionLabel(String(payload.transmission || ""))))),
    t("Топливо: <b>{0}</b>", esc(t(fuelLabel(String(payload.fuel_type || ""))))),
    "",
    t("После создания авто привяжется к вашему профилю."),
  ].join("\n");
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
  if (!data) return null;
  return {
    ...data,
    price: Number(data.price),
    charge_count: Number(data.charge_count || 0),
    last_charged_at: data.last_charged_at ?? null,
    next_charge_at: data.next_charge_at ?? null,
    telegram_id: data.telegram_id ?? null,
  } as Shift;
}

async function classShiftPrice(carClass: CarClass): Promise<number | null> {
  const { data } = await sb.from("i2_shift_class_prices").select("price").eq("car_class", carClass).maybeSingle();
  return data ? Number(data.price) : null;
}

async function resolveShiftOffer(p: Park, driverId: string, driver?: Driver | null): Promise<{
  carClass: CarClass | null; price: number | null; label: string; car: FleetCar | null;
}> {
  const car = await driverBoundCar(p, driverId);
  if (!car) return { carClass: null, price: null, label: "авто не привязано", car: null };
  return resolveShiftOfferForCar(car, driver);
}

/**
 * Класс смены: 1) залоченный catalog у водителя, 2) каталог по марке/модели авто.
 * Fleet category не используется.
 */
async function resolveShiftOfferForCar(
  car: FleetCar,
  driver?: Driver | null,
): Promise<{
  carClass: CarClass | null; price: number | null; label: string; car: FleetCar; source: string | null;
}> {
  if (driver && isCatalogLocked(driver)) {
    const carClass = driver.car_class as CarClass;
    const price = await classShiftPrice(carClass);
    return {
      carClass,
      price,
      label: CAR_CLASS_LABEL[carClass],
      car,
      source: "catalog",
    };
  }
  const resolved = resolveClassFromCar(
    car.brand,
    car.model,
    undefined,
    undefined,
    [car.brand, car.model].filter(Boolean).join(" "),
  );
  if (!resolved.carClass) {
    return { carClass: null, price: null, label: "класс авто не определён", car, source: null };
  }
  const price = await classShiftPrice(resolved.carClass);
  return {
    carClass: resolved.carClass,
    price,
    label: CAR_CLASS_LABEL[resolved.carClass],
    car,
    source: resolved.source,
  };
}

/** Починить незалоченные/fleet классы из каталога (Kia Rio → econom). Catalog lock не трогаем. */
async function repairUnlockedCatalogClasses(parkId: string): Promise<number> {
  const { data, error } = await sb.from("drivers")
    .select("id, car_brand, car_model, car, car_class, car_class_source")
    .eq("park_id", parkId);
  if (error) {
    console.error("repair catalog classes:", error.message);
    return 0;
  }
  let fixed = 0;
  for (const row of data || []) {
    if (row.car_class_source === "catalog" && row.car_class &&
      CAR_CLASSES.includes(row.car_class as CarClass)) {
      continue; // lock
    }
    const resolved = resolveClassFromCar(
      row.car_brand ? String(row.car_brand) : null,
      row.car_model ? String(row.car_model) : null,
      undefined,
      undefined,
      row.car ? String(row.car) : null,
    );
    if (!resolved.carClass) continue;
    await persistCatalogClass(String(row.id), {
      carClass: resolved.carClass,
      brand: resolved.row?.brand || row.car_brand,
      model: resolved.row?.model || row.car_model,
    });
    fixed += 1;
  }
  return fixed;
}

function isCatalogLocked(d: Driver): d is Driver & { car_class: CarClass } {
  return !!(d.car_class && d.car_class_source === "catalog" &&
    CAR_CLASSES.includes(d.car_class as CarClass));
}

/** Записать класс ТОЛЬКО из каталога; Fleet sync это поле не трогает. */
async function persistCatalogClass(
  driverId: string,
  patch: {
    carClass: CarClass;
    brand?: string | null;
    model?: string | null;
    car?: string | null;
    carNumber?: string | null;
  },
) {
  const row: Record<string, unknown> = {
    car_class: patch.carClass,
    car_class_source: "catalog",
    updated_at: new Date().toISOString(),
  };
  if (patch.brand != null) row.car_brand = patch.brand;
  if (patch.model != null) row.car_model = patch.model;
  if (patch.car != null) row.car = patch.car;
  if (patch.carNumber != null) row.car_number = patch.carNumber;
  const { error } = await sb.from("drivers").update(row).eq("id", driverId);
  if (error) console.error("persistCatalogClass:", error.message);
  else await alignActiveBotShiftPrice(driverId, patch.carClass);
}

/** Цена активной bot-смены = тариф класса из i2_shift_class_prices. */
async function alignActiveBotShiftPrice(driverId: string, carClass: CarClass): Promise<void> {
  const catalog = await classShiftPrice(carClass);
  if (!(catalog != null && catalog > 0)) return;
  const { data: shift } = await sb.from("shifts")
    .select("id, price")
    .eq("driver_id", driverId)
    .eq("status", "active")
    .eq("source", "bot")
    .maybeSingle();
  if (!shift) return;
  if (Math.abs(Number(shift.price) - catalog) <= 0.01) return;
  const { error } = await sb.from("shifts").update({ price: catalog })
    .eq("id", shift.id)
    .eq("status", "active")
    .eq("source", "bot");
  if (error) console.error("align shift price:", driverId, error.message);
}

/**
 * Класс кабинета: залоченный catalog в CRM — источник истины.
 * Fleet category никогда не пишет car_class. Sync тоже не трогает.
 */
async function resolveDriverDisplayClass(
  p: Park,
  d: Driver,
): Promise<{
  carClass: CarClass | null;
  label: string;
  car: FleetCar | null;
  source: string | null;
}> {
  const bound = await driverBoundCar(p, d.id).catch(() => null);

  // 1) Уже назначен каталогом (регистрация) — не даём Fleet/sync перебить
  if (isCatalogLocked(d)) {
    return {
      carClass: d.car_class as CarClass,
      label: CAR_CLASS_LABEL[d.car_class as CarClass],
      car: bound,
      source: "catalog",
    };
  }

  // 2) Иначе пробуем каталог по привязанному авто / CRM полям и ЛОЧИМ
  if (bound) {
    const offer = await resolveShiftOfferForCar(bound);
    if (offer.carClass) {
      await persistCatalogClass(d.id, {
        carClass: offer.carClass,
        brand: bound.brand,
        model: bound.model,
        car: [bound.brand, bound.model].filter(Boolean).join(" ") || null,
        carNumber: bound.number,
      });
      return {
        carClass: offer.carClass,
        label: offer.label,
        car: bound,
        source: "catalog",
      };
    }
  }
  const fromCrm = resolveClassFromCar(
    d.car_brand,
    d.car_model,
    undefined,
    undefined,
    d.car,
  );
  if (fromCrm.carClass) {
    await persistCatalogClass(d.id, {
      carClass: fromCrm.carClass,
      brand: fromCrm.row?.brand || d.car_brand,
      model: fromCrm.row?.model || d.car_model,
    });
    return {
      carClass: fromCrm.carClass,
      label: CAR_CLASS_LABEL[fromCrm.carClass],
      car: bound,
      source: "catalog",
    };
  }
  return { carClass: null, label: "класс авто не определён", car: bound, source: null };
}

async function shiftCarPickScreen(p: Park, d: Driver): Promise<[string, Btn[][]]> {
  const bound = await driverBoundCar(p, d.id);
  const lines = [
    t("🛒 <b>Включить смену</b>"),
    t("Выберите авто — цена по классу из каталога (зафиксирован при регистрации)."),
    "",
  ];
  const kb: Btn[][] = [];
  if (bound) {
    const offer = await resolveShiftOfferForCar(bound, d);
    const pricePart = offer.carClass
      ? `${esc(classLabel(offer.carClass))} · ${offer.price ? money(offer.price) : t("цена не задана")}`
      : t("класс не определён");
    lines.push(t("Сейчас привязано: <b>{0}</b>", esc(carLabel(bound))) + ` · ${pricePart}`);
    kb.push([btn(`✅ ${carLabel(bound).slice(0, 40)}`, `BC|${bound.id}`)]);
  } else {
    lines.push(t("Авто не привязано в Яндекс Про — найдите по госномеру."));
  }
  lines.push("", t("Или найдите другое авто по госномеру."));
  kb.push([btn(t("🔍 Найти авто по номеру"), "BS")]);
  kb.push([btn(t("⬅️ Назад"), "R")]);
  return [lines.join("\n"), kb];
}

async function shiftConfirmScreen(
  p: Park,
  d: Driver,
  car: FleetCar,
): Promise<[string, Btn[][]] | { error: string }> {
  const offer = await resolveShiftOfferForCar(car, d);
  if (!offer.carClass) {
    return { error: t("Класс авто не определён — спросите диспетчера") };
  }
  const label = classLabel(offer.carClass);
  if (!offer.price) {
    return { error: t("Цена для класса «{0}» не задана — спросите диспетчера", label) };
  }
  d = await refresh(p, d);
  const city = parseCityCode(d.city);
  const shiftPct = parkPercentForCity(city);
  const until = new Date(Date.now() + MIN_DAYS * 86400_000).toISOString();
  const after = d.balance - offer.price;
  const floorHint = after < 0
    ? "\n" + t("📉 Допустимый минус на смене: до <b>{0}</b>", money(SHIFT_BALANCE_FLOOR))
    : "";
  const text =
    t("🛒 <b>Включить смену?</b>") + "\n\n" +
    `🚗 ${esc(carLabel(car))}\n` +
    t("🏷 Класс: <b>{0}</b>", esc(label)) + "\n" +
    t("🏙 Город: <b>{0}</b>", esc(cityLabel(city))) + "\n" +
    t("💳 Сегодня к оплате: <b>{0}</b> (1 из {1})", money(offer.price), MIN_DAYS) + "\n" +
    t("📅 Далее: каждый день с <b>23:58 МСК</b> ещё {0} дней — цена смены", MIN_DAYS - 1) + "\n" +
    t("💰 Баланс: {0} → {1}", money(d.balance), money(after)) + "\n" +
    t("📊 Условия: <b>{0}%</b> на время смены", shiftPct) +
    floorHint + "\n" +
    t("🔒 Отключить не раньше чем через <b>{0} дней</b> — с {1}.", MIN_DAYS, fmt(until));
  return [text, [
    [btn(t("✅ Оплатить и включить"), "Y"), btn(t("❌ Отмена"), "R")],
    [btn(t("🏙 Сменить город"), "B")],
  ]];
}

/** После появления в парке смена/VPN доступны; договор — по желанию позже. */
function unlocked(_link: Link, _contract: Contract | null): boolean {
  return true;
}

function pathChoiceText(name: string): [string, Btn[][]] {
  const skipSms = smsAuthDisabled();
  const text = [
    t("🚕 <b>Интерсити 2</b>"),
    `👤 ${esc(name === "Водитель" ? t("Водитель") : name)}`,
    "",
    t("Выберите, как продолжить:"),
    "",
    skipSms
      ? t("• <b>Новый водитель</b> — анкета → телефон Яндекс Про → заявка → в парк после подтверждения.")
      : t("• <b>Новый водитель</b> — анкета → SMS-код на телефон Яндекс Про → заявка → в парк после подтверждения."),
    skipSms
      ? t("• <b>Уже работаю</b> — телефон Яндекс Про текстом → кабинет смены и VPN")
      : t("• <b>Уже работаю</b> — телефон Яндекс Про текстом → SMS-код → кабинет смены и VPN"),
  ].join("\n");
  const kb: Btn[][] = [
    [btn(t("🆕 Новый водитель"), "P|new")],
    [btn(t("✅ Уже работаю"), "P|existing")],
    [btn(t("💬 Связаться с диспетчером"), "MSG")],
    [languageButton()],
  ];
  return [text, kb];
}

async function setDriverPath(tgId: number, path: "new" | "existing") {
  await sb.from("i2_telegram").update({
    path,
    is_existing: path === "existing",
  }).eq("telegram_id", tgId);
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

// disabled_reason хранится по-русски для диспетчера. В кабинет выводим только известные причины.
function cabinetVpnReason(reason: string | null): string {
  if (!reason || reason === "недостаточно средств") return t("недостаточно средств");
  if (reason === "списание не прошло") return t("списание не прошло");
  if (reason === "ошибка списания") return t("ошибка списания");
  const funds = reason.match(/^недостаточно средств на балансе \(([−\d\s]+ ₽)\), нужно ([−\d\s]+ ₽)$/);
  if (funds) return t("недостаточно средств на балансе ({0}), нужно {1}", funds[1], funds[2]);
  const devices = reason.match(/^ключ на (\d+)\+ устройствах \(IP\), источник: (vpn_sub|vpn_ip_guard)$/);
  if (devices) return t("ключ на {0}+ устройствах (IP), источник: {1}", devices[1], devices[2]);
  return t("обратитесь к диспетчеру");
}

async function cabinet(p: Park, d: Driver, link: Link): Promise<[string, Btn[][]]> {
  const [shift, display, contract, vpn] = await Promise.all([
    activeShift(d.id), resolveDriverDisplayClass(p, d), getContract(d.id), getVpn(d.id),
  ]);
  // цена смены — тем же каталожным классом, что и в шапке кабинета
  const offer = display.car
    ? await resolveShiftOfferForCar(display.car, d)
    : {
      carClass: display.carClass,
      price: display.carClass ? await classShiftPrice(display.carClass) : null,
      label: display.label,
      car: null as FleetCar | null,
      source: display.source,
    };
  const ok = unlocked(link, contract);
  const carTitle = display.car
    ? carLabel(display.car)
    : [[d.car_brand, d.car_model].filter(Boolean).join(" ") || d.car, d.car_number]
      .filter(Boolean).join(" · ") || "—";
  const name = d.last_name || d.first_name || d.middle_name ? fullName(d) : t("Водитель");
  const contractStatus = contract?.status === "issued" ? t("на подписи у админа") :
    contract ? t(CONTRACT_STATUS[contract.status]) : t("не оформлен");
  const lines = [
    t("🚕 <b>Интерсити 2</b>"),
    `👤 <b>${esc(name)}</b>`,
    "",
    `${d.balance < 0 ? "🔴" : "🟢"} ` + t("Баланс: <b>{0}</b>", money(d.balance)),
    `🚗 ${esc(carTitle)}`,
    display.carClass
      ? t("🏷 Класс: <b>{0}</b>", esc(classLabel(display.carClass)))
      : t("🏷 Класс авто: не определён"),
    t("📍 Сейчас: {0}", t(STATUS[d.current_status || "offline"] || STATUS.offline)),
    "",
    t("📄 Договор: <b>{0}</b>", contractStatus) +
      (contract?.status === "signed" ? "" : " " + t("(можно оформить позже)")),
    "",
  ];
  const kb: Btn[][] = [];
  void ok;

  if (shift) {
    // День смены = число списаний (1 при включении, далее cron с 23:58 МСК), не «полные сутки».
    const charged = Math.min(MIN_DAYS, Math.max(0, shift.charge_count || 0));
    lines.push(t("🕐 <b>Смена активна</b> · {0}/день", money(shift.price)));
    lines.push(
      t("📅 С {0} · оплачено <b>{1}/{2}</b>", fmt(shift.started_at), charged, MIN_DAYS) +
        (charged > 0 ? " " + t("(день {0})", charged) : ""),
    );
    if (shift.next_charge_at && charged < MIN_DAYS) {
      lines.push(t("💳 Следующее списание: <b>{0}</b> (с 23:58 МСК)", fmt(shift.next_charge_at)));
    } else if (charged >= MIN_DAYS) {
      lines.push(t("✅ Ежедневные списания за 6 дней завершены"));
    }
    lines.push(Date.now() >= Date.parse(shift.min_end_at)
      ? t("✅ Смену можно отключить")
      : t("🔒 Отключить можно с <b>{0}</b>", fmt(shift.min_end_at)));
    kb.push([btn(t("⛔ Отключить смену"), "X")]);
  } else {
    lines.push(t("🕐 Смена не подключена"));
    if (offer.car && offer.price && offer.carClass) {
      lines.push(t("💳 Смена · {0} · {1}: <b>{2}</b>",
        esc(carLabel(offer.car)), esc(classLabel(offer.carClass)), money(offer.price)));
    } else if (offer.car && offer.carClass && !offer.price) {
      lines.push("💳 " + t("Цена для класса «{0}» не задана — спросите диспетчера", esc(classLabel(offer.carClass))));
    } else if (offer.car && !offer.carClass) {
      lines.push("💳 " + t("Класс авто не определён — спросите диспетчера"));
    } else {
      lines.push(t("💳 Чтобы включить смену — выберите авто"));
    }
    kb.push([btn(t("🛒 Включить смену"), "B")]);
  }
  kb.push([btn(display.car ? t("🚗 Сменить авто по номеру") : t("🚗 Добавить авто по номеру"), "CA")]);
  lines.push("");
  if (vpn?.status === "active") {
    lines.push(t("🔐 VPN активен · {0}/мес", money(vpn.price)));
    if (vpn.next_charge_at) lines.push(t("📅 Следующее списание: {0}", fmt(vpn.next_charge_at)));
    kb.push([btn(t("🔐 Показать ключ VPN"), "VSHOW")]);
  } else if (vpn?.status === "disabled") {
    lines.push(t("🔐 VPN отключён: {0}", esc(cabinetVpnReason(vpn.disabled_reason))));
    kb.push([btn(t("🔐 Получить VPN"), "V")]);
  } else {
    lines.push(t("🔐 VPN не подключён · {0}/мес", money(VPN_PRICE)));
    kb.push([btn(t("🔐 Получить VPN"), "V")]);
  }
  if (!contract || contract.status !== "signed") {
    kb.push([btn(t("📄 Трудовой договор"), "C")]);
  }
  kb.push([btn(t("💬 Связаться с диспетчером"), "MSG")]);
  try {
    const inviteCode = await ensureDriverInviteCode(sb, d.id, link.telegram_id);
    if (inviteCode) {
      lines.push("", t("🎁 Ваш код приглашения: <code>{0}</code>", esc(inviteCode)));
      kb.push([btn(t("🎁 Пригласить водителя"), "DINV")]);
    }
  } catch (e) {
    console.error("driver invite code:", e);
  }
  kb.push([btn(t("🔄 Обновить"), "R")]);
  kb.push([languageButton()]);
  kb.push([btn(t("↩️ Сменить режим (новый / уже работаю)"), "P")]);
  return [lines.join("\n"), kb];
}

// ---------- регистрация / договор ----------

const FIELD_STEPS: { key: keyof ContractFields; prompt: () => string }[] = [
  { key: "full_name", prompt: () => t("Введите <b>ФИО</b> полностью:") },
  { key: "citizenship", prompt: () => t("Укажите <b>гражданство</b> (например, КИРГИЗИЯ / РФ):") },
  { key: "birth_date", prompt: () => t("Дата рождения в формате <b>ДД.ММ.ГГГГ</b>:") },
  { key: "passport_number", prompt: () => t("Серия и номер <b>паспорта</b>:") },
  { key: "passport_issued_at", prompt: () => t("Дата выдачи паспорта <b>ДД.ММ.ГГГГ</b>:") },
  { key: "passport_expires_at", prompt: () => t("Срок действия паспорта <b>ДД.ММ.ГГГГ</b>:") },
  { key: "passport_issuer", prompt: () => t("Кем выдан паспорт:") },
  { key: "birth_place", prompt: () => t("Место рождения:") },
  { key: "inn", prompt: () => t("<b>ИНН</b>:") },
  { key: "snils", prompt: () => t("<b>СНИЛС</b>:") },
  { key: "address", prompt: () => t("Адрес учёта / проживания:") },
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
    return send(chat, t("✅ Договор уже <b>подписан</b> ({0}).", esc(existing.full_name || "")), driverKb(false));
  }
  if (existing?.status === "issued") {
    return send(chat,
      t("📄 Договор на подписи у администрации.\nЧерновик уже у сотрудников. Вы получите <b>подписанный файл</b> в боте только после того, как админ загрузит его обратно."),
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
    t("📄 <b>Трудовой договор</b>\n\nРаботодатель: <b>ООО «АВТОСИЛА»</b>\nДолжность: водитель такси · оклад <b>40 000 ₽</b> · срок <b>1 год</b>\n\nЗаполните данные по шагам. {0}",
      FIELD_STEPS[0].prompt()),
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
  await send(chat, t("⏳ Формирую договор (PDF и Word)…"));
  let files;
  try {
    files = await generateContractFiles(fields);
  } catch (e) {
    console.error("generateContractFiles:", e);
    return send(chat,
      t("❌ Не удалось сформировать PDF.\nПопробуйте ещё раз или напишите диспетчеру."),
      driverKb(false));
  }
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

  // Черновик — только сотрудникам. Водителю файл после загрузки админом.
  const staffIds = await listStaffTelegramIds(sb);
  for (const staffChat of staffIds) {
    try {
      const pdf = new FormData();
      pdf.append("chat_id", String(staffChat));
      pdf.append("caption",
        `📄 <b>Договор на подпись</b>\n` +
        `${fields.full_name}\n` +
        `Водитель TG: <code>${tgId}</code>\n` +
        `Подпишите и загрузите файл: Админ → «📄 К подписи» → «📤 Загрузить».`);
      pdf.append("parse_mode", "HTML");
      pdf.append("document", new Blob([asBlobPart(files.pdf)], { type: "application/pdf" }), `${files.fileBase}.pdf`);
      await tgForm("sendDocument", pdf);

      const docx = new FormData();
      docx.append("chat_id", String(staffChat));
      docx.append("document", new Blob([asBlobPart(files.docx)], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      }), `${files.fileBase}.docx`);
      await tgForm("sendDocument", docx);

      await send(staffChat,
        `📤 После подписи: Админ → «📄 К подписи» → выберите водителя → «📤 Загрузить подписанный».\n` +
        `Только загруженный файл уйдёт водителю.`);
    } catch (e) {
      console.error("contract notify staff:", staffChat, e);
    }
  }

  await send(chat,
    t("✅ Анкета принята. Черновик договора <b>отправлен сотрудникам на подпись</b>.\n\nВам придёт <b>подписанный файл</b> в этот чат только после того, как админ загрузит его в бота.\nСмена уже доступна; статус «подписан» появится после загрузки файла админом."),
    driverKb(false));
}

// ---------- VPN ----------

async function chargeDriver(p: Park, d: Driver, amount: number, description: string, idempotency: string) {
  await fleet(p, "/v2/parks/driver-profiles/transactions", {
    park_id: p.fleet_park_id,
    driver_profile_id: d.id,
    amount: (-amount).toFixed(2),
    category_id: "partner_service_manual",
    description,
  }, { "X-Idempotency-Token": fleetIdempotencyToken(idempotency) });
}

/** Зачисление 1000 ₽ пригласившему. Только положительная сумма и только при включённом флаге. */
async function creditDriverReferralFleet(
  p: Park,
  args: { driverId: string; amount: string; description: string; idempotencyKey: string },
): Promise<{ txId: string | null }> {
  if (args.amount !== DRIVER_REFERRAL_FLEET_AMOUNT || Number(args.amount) <= 0) {
    throw new Error("driver referral amount locked");
  }
  if (!args.description.startsWith("Реферальный бонус 1000")) {
    throw new Error("driver referral description locked");
  }
  if (!await driverReferralPayoutsEnabled(sb)) {
    throw new Error("driver referral payouts disabled");
  }
  const body = await fleet(p, "/v2/parks/driver-profiles/transactions", {
    park_id: p.fleet_park_id,
    driver_profile_id: args.driverId,
    amount: args.amount,
    category_id: "partner_service_manual",
    description: args.description,
  }, { "X-Idempotency-Token": fleetIdempotencyToken(args.idempotencyKey) });
  const tx = body?.id || body?.transaction_id || null;
  return { txId: tx ? String(tx) : null };
}

async function fleetDriverLicense(p: Park, driverId: string): Promise<string | null> {
  const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
    query: { park: { id: p.fleet_park_id, driver_profile: { id: [driverId] } } },
    fields: { driver_profile: ["id", "driver_license"] },
    limit: 1,
  });
  const dp = resp.driver_profiles?.[0]?.driver_profile;
  const lic = dp?.driver_license?.normalized_number || dp?.driver_license?.number || "";
  return lic ? String(lic) : null;
}

async function notifyDriverReferral(telegramId: number, text: string) {
  await send(telegramId, text);
}

/**
 * Правило погашения реферального бонуса:
 * payout status=pending → paid, когда drivers.balance ≥ 0 после списания connect fee.
 * То есть долг −3000 ₽ считается покрытым, как только баланс Яндекс Про снова
 * неотрицательный (заработок/пополнение перекрыли минус). Не ждём «ровно +3000».
 */
async function creditReferralLedger(payout: {
  id: string;
  staff_id: string;
  driver_id: string;
  application_id?: string | null;
  connect_fee_id: string;
  amount: number;
  note?: string | null;
}): Promise<boolean> {
  const amount = Number(payout.amount) || CONNECT_FEE;
  const { data: ledger, error: ledErr } = await sb.from("i2_staff_bonus_ledger").insert({
    staff_id: payout.staff_id,
    amount,
    kind: "referral_credit",
    driver_id: payout.driver_id,
    application_id: payout.application_id || null,
    connect_fee_id: payout.connect_fee_id,
    note: payout.note || `Реферал · ${amount} ₽`,
  }).select("id").single();

  let ledgerId: string | null = ledger?.id ? String(ledger.id) : null;
  if (ledErr) {
    if (!/duplicate|unique/i.test(ledErr.message)) {
      console.error("referral settle ledger:", ledErr.message);
      return false;
    }
    const { data: existing } = await sb.from("i2_staff_bonus_ledger")
      .select("id")
      .eq("connect_fee_id", payout.connect_fee_id)
      .eq("kind", "referral_credit")
      .maybeSingle();
    ledgerId = existing?.id ? String(existing.id) : null;
    if (!ledgerId) return false;
  } else if (ledgerId) {
    const { data: st } = await sb.from("i2_staff")
      .select("bonus_balance")
      .eq("id", payout.staff_id)
      .maybeSingle();
    const nextBal = Number(st?.bonus_balance || 0) + amount;
    await sb.from("i2_staff").update({ bonus_balance: nextBal }).eq("id", payout.staff_id);
  }

  const paidAt = new Date().toISOString();
  await sb.from("i2_referral_payouts").update({
    status: "paid",
    paid_at: paidAt,
    bonus_ledger_id: ledgerId,
  }).eq("id", payout.id).eq("status", "pending");

  if (ledgerId) {
    await sb.from("i2_connect_fees").update({ bonus_ledger_id: ledgerId }).eq("id", payout.connect_fee_id);
  }
  return true;
}

/** Переводит pending-payouts водителя в paid, если баланс ≥ 0. */
async function settleReferralPayoutsForDriver(
  driverId: string,
  balance: number,
): Promise<{ settled: number }> {
  if (!(balance >= 0)) return { settled: 0 };

  const { data: pending, error } = await sb.from("i2_referral_payouts")
    .select("id, staff_id, driver_id, application_id, connect_fee_id, amount, note")
    .eq("driver_id", driverId)
    .eq("status", "pending");
  if (error) {
    console.error("referral settle list:", error.message);
    return { settled: 0 };
  }
  let settled = 0;
  for (const row of pending || []) {
    try {
      if (await creditReferralLedger({
        id: String(row.id),
        staff_id: String(row.staff_id),
        driver_id: String(row.driver_id),
        application_id: row.application_id ? String(row.application_id) : null,
        connect_fee_id: String(row.connect_fee_id),
        amount: Number(row.amount) || CONNECT_FEE,
        note: row.note ? String(row.note) : null,
      })) {
        settled += 1;
      }
    } catch (e) {
      console.error("referral settle one:", e);
    }
  }
  return { settled };
}

/**
 * Cron / ручной вызов: pending payouts → Fleet refresh → settle при balance ≥ 0.
 */
async function processReferralSettle(p: Park): Promise<{
  checked: number;
  settled: number;
  skipped: number;
}> {
  const { data: pending, error } = await sb.from("i2_referral_payouts")
    .select("id, driver_id")
    .eq("status", "pending")
    .limit(200);
  if (error) throw new Error(error.message);

  const beforeIds = new Set((pending || []).map((r) => String(r.id)));
  const driverIds = [...new Set((pending || []).map((r) => String(r.driver_id)).filter(Boolean))];
  let skipped = 0;
  for (const driverId of driverIds) {
    const { data: d0 } = await sb.from("drivers").select("*").eq("id", driverId).maybeSingle();
    if (!d0) {
      skipped += 1;
      continue;
    }
    // refresh подтягивает Fleet-баланс и сам settle'ит при ≥ 0
    const d = await refresh(p, { ...(d0 as Driver), balance: Number(d0.balance || 0) });
    if (d.balance < 0) skipped += 1;
  }
  let settled = 0;
  if (beforeIds.size) {
    const { data: stillPending } = await sb.from("i2_referral_payouts")
      .select("id")
      .in("id", [...beforeIds])
      .eq("status", "pending");
    settled = beforeIds.size - (stillPending?.length || 0);
  }
  return { checked: driverIds.length, settled, skipped };
}

/**
 * Плата за подключение 3000 ₽ при approve нового водителя.
 * При успехе и referrer — создаём referral payout в pending (бонус НЕ на баланс сразу).
 * Paid + ledger, когда баланс водителя снова ≥ 0.
 */
async function chargeConnectFeeAndMaybeBonus(
  p: Park,
  d: Driver,
  app: {
    id: string;
    referrer_staff_id?: string | null;
    referral_code_used?: string | null;
  },
): Promise<{
  charged: boolean;
  bonus: boolean;
  bonusPending: boolean;
  error?: string;
  feeId?: string;
}> {
  const empty = { charged: false, bonus: false, bonusPending: false };

  const { data: already } = await sb.from("i2_connect_fees")
    .select("id, status, bonus_ledger_id")
    .eq("driver_id", d.id)
    .eq("status", "charged")
    .maybeSingle();
  if (already?.id) {
    const { data: po } = await sb.from("i2_referral_payouts")
      .select("id, status")
      .eq("connect_fee_id", already.id)
      .maybeSingle();
    return {
      charged: true,
      bonus: po?.status === "paid" || !!already.bonus_ledger_id,
      bonusPending: po?.status === "pending",
      feeId: String(already.id),
    };
  }

  const idemRaw = `cf${String(app.id).replace(/-/g, "")}`;
  const idem = fleetIdempotencyToken(idemRaw);
  const { data: feeRow, error: insErr } = await sb.from("i2_connect_fees").insert({
    driver_id: d.id,
    application_id: app.id,
    amount: CONNECT_FEE,
    status: "pending",
    fleet_idempotency_key: idem,
    referrer_staff_id: app.referrer_staff_id || null,
  }).select("id").single();
  if (insErr || !feeRow) {
    const { data: race } = await sb.from("i2_connect_fees")
      .select("id, status, bonus_ledger_id")
      .eq("driver_id", d.id)
      .eq("status", "charged")
      .maybeSingle();
    if (race?.id) {
      const { data: po } = await sb.from("i2_referral_payouts")
        .select("id, status")
        .eq("connect_fee_id", race.id)
        .maybeSingle();
      return {
        charged: true,
        bonus: po?.status === "paid" || !!race.bonus_ledger_id,
        bonusPending: po?.status === "pending",
        feeId: String(race.id),
      };
    }
    return { ...empty, error: insErr?.message || "insert connect_fee failed" };
  }

  try {
    await chargeDriver(
      p,
      d,
      CONNECT_FEE,
      "Подключение к парку Интерсити 2, 3000 ₽",
      idem,
    );
  } catch (e) {
    const msg = String(e).slice(0, 500);
    await sb.from("i2_connect_fees").update({
      status: "failed",
      error: msg,
    }).eq("id", feeRow.id);
    return { ...empty, error: msg, feeId: String(feeRow.id) };
  }

  await sb.from("i2_connect_fees").update({
    status: "charged",
    charged_at: new Date().toISOString(),
    error: null,
  }).eq("id", feeRow.id);

  // Локальный баланс может уйти в минус — это ожидаемо.
  const balAfter = Number(d.balance || 0) - CONNECT_FEE;
  await sb.from("drivers").update({ balance: balAfter }).eq("id", d.id);

  let bonus = false;
  let bonusPending = false;
  if (app.referrer_staff_id) {
    const note = app.referral_code_used
      ? `Реферал ${app.referral_code_used} · ${CONNECT_FEE} ₽`
      : `Реферал · ${CONNECT_FEE} ₽`;
    try {
      const { data: payout, error: poErr } = await sb.from("i2_referral_payouts").insert({
        staff_id: app.referrer_staff_id,
        driver_id: d.id,
        application_id: app.id,
        connect_fee_id: feeRow.id,
        amount: CONNECT_FEE,
        status: "pending",
        note,
      }).select("id").single();

      if (poErr && /duplicate|unique/i.test(poErr.message)) {
        const { data: existing } = await sb.from("i2_referral_payouts")
          .select("id, status")
          .eq("connect_fee_id", feeRow.id)
          .maybeSingle();
        bonus = existing?.status === "paid";
        bonusPending = existing?.status === "pending";
      } else if (poErr) {
        console.error("referral payout insert:", poErr.message);
      } else if (payout?.id) {
        // Если после списания баланс уже ≥ 0 — сразу settle.
        if (balAfter >= 0) {
          const r = await settleReferralPayoutsForDriver(d.id, balAfter);
          bonus = r.settled > 0;
          bonusPending = !bonus;
        } else {
          bonusPending = true;
        }
      }
    } catch (e) {
      console.error("referral payout:", e);
    }
  }

  return { charged: true, bonus, bonusPending, feeId: String(feeRow.id) };
}

/**
 * Fleet X-Idempotency-Token max 32 chars.
 * IMPORTANT: put the varying part (date / day key) FIRST — a UUID without dashes is
 * already 32 chars, so `${uuid}${date}`.slice(0,32) dropped the date and made every
 * daily shift charge collide with day 1 (Fleet no-op, charge_count still ++).
 */
function fleetIdempotencyToken(raw: string): string {
  return String(raw || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 32);
}

/** Idempotency for shift debits: `sYYYYMMDD` + truncated shift id. */
function shiftChargeIdempotency(shiftId: string, when = new Date()): string {
  return fleetIdempotencyToken(`s${shiftBillingDateKey(when)}${shiftId}`);
}

/**
 * Live «на линии»: статусы из Fleet → CRM, список free/busy/in_order.
 * Дешевле полного синка: только профиль + current_status + авто.
 */
async function refreshOnlineFromFleet(p: Park): Promise<OnlineLiveMeta> {
  const statusRows: Record<string, unknown>[] = [];
  const online: OnlineDriverRow[] = [];
  let offset = 0;
  let scanned = 0;
  while (true) {
    const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: { park: { id: p.fleet_park_id } },
      fields: {
        driver_profile: ["id", "first_name", "last_name", "middle_name", "phones", "work_status"],
        current_status: ["status", "status_updated_at"],
        car: ["brand", "model", "number", "category"],
        account: ["balance"],
      },
      limit: 1000,
      offset,
    });
    const page = resp.driver_profiles ?? [];
    for (const item of page) {
      const dp = item.driver_profile ?? {};
      const st = item.current_status ?? {};
      const car = item.car ?? {};
      if (!dp.id) continue;
      scanned += 1;
      const status = (st.status ?? null) as string | null;
      const carBrand = car.brand ? String(car.brand) : null;
      const carModel = car.model ? String(car.model) : null;
      const row: OnlineDriverRow = {
        id: String(dp.id),
        last_name: dp.last_name ?? null,
        first_name: dp.first_name ?? null,
        middle_name: dp.middle_name ?? null,
        phone: dp.phones?.[0] ?? null,
        current_status: status,
        balance: Number(item.accounts?.[0]?.balance ?? 0),
        car: [carBrand, carModel].filter(Boolean).join(" ") || null,
        car_number: car.number ?? null,
      };
      // car_class / car_class_source НЕ пишем — catalog lock, Fleet не перетирает
      statusRows.push({
        id: row.id,
        park_id: p.id,
        last_name: row.last_name,
        first_name: row.first_name,
        middle_name: row.middle_name,
        phone: row.phone,
        work_status: dp.work_status ?? null,
        current_status: status,
        status_updated_at: st.status_updated_at ?? null,
        balance: row.balance,
        car: row.car,
        car_number: row.car_number,
        car_brand: carBrand,
        car_model: carModel,
        updated_at: new Date().toISOString(),
      });
      if (isFleetOnline(status)) online.push(row);
    }
    offset += page.length;
    if (!page.length || offset >= (resp.total ?? 0)) break;
  }
  for (let i = 0; i < statusRows.length; i += 200) {
    const chunk = statusRows.slice(i, i + 200);
    const { error } = await sb.from("drivers").upsert(chunk, { onConflict: "id" });
    if (error) throw new Error(`online status upsert: ${error.message}`);
  }
  return {
    rows: online,
    byStatus: summarizeOnline(online),
    fetchedAt: new Date().toISOString(),
    source: "fleet",
    scanned,
  };
}

/** Только work_rule_id / park_percent — update существующих строк (без upsert car_*). */
async function syncDriverWorkRulesFromFleet(p: Park): Promise<{ count: number; ruleName: string }> {
  const rule = await resolveWorkRuleByPercent(p, SHIFT_ON_PARK_PERCENT, { preferShift: true });
  const rules = await listWorkRules(p);
  const percentByRule = new Map<string, number | null>();
  for (const r of rules) {
    if (r.id) percentByRule.set(r.id, parseWorkRulePercent(String(r.name || "")));
  }
  let offset = 0;
  let count = 0;
  while (true) {
    const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: { park: { id: p.fleet_park_id } },
      fields: {
        driver_profile: ["id", "work_status", "work_rule_id"],
      },
      limit: 1000,
      offset,
    });
    const page = resp.driver_profiles ?? [];
    for (const item of page) {
      const dp = item.driver_profile ?? {};
      if (!dp.id) continue;
      const workRuleId = dp.work_rule_id ? String(dp.work_rule_id) : null;
      const { error } = await sb.from("drivers").update({
        work_rule_id: workRuleId,
        park_percent: workRuleId && percentByRule.has(workRuleId)
          ? percentByRule.get(workRuleId) ?? null
          : null,
        work_status: dp.work_status ?? null,
        updated_at: new Date().toISOString(),
      }).eq("id", dp.id);
      if (error) throw new Error(`drivers work_rule update: ${error.message}`);
      count++;
    }
    offset += page.length;
    if (!page.length || offset >= (resp.total ?? 0)) break;
  }
  return { count, ruleName: rule.name };
}

/** Подтянуть всех водителей парка из Fleet в CRM `drivers` (как sync). */
async function syncParkDriversFromFleet(p: Park): Promise<{
  count: number;
  online: number;
  byStatus: ReturnType<typeof summarizeOnline>;
}> {
  const rules = await listWorkRules(p);
  const percentByRule = new Map<string, number | null>();
  for (const r of rules) {
    if (r.id) percentByRule.set(r.id, parseWorkRulePercent(String(r.name || "")));
  }
  const rows: Record<string, unknown>[] = [];
  const onlineRows: OnlineDriverRow[] = [];
  let offset = 0;
  while (true) {
    const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: { park: { id: p.fleet_park_id } },
      fields: {
        account: ["balance", "last_transaction_date"],
        driver_profile: [
          "id", "first_name", "last_name", "middle_name", "phones",
          "work_status", "hire_date", "work_rule_id",
        ],
        current_status: ["status", "status_updated_at"],
        car: ["brand", "model", "number", "category"],
      },
      limit: 1000,
      offset,
    });
    const page = resp.driver_profiles ?? [];
    for (const item of page) {
      const dp = item.driver_profile ?? {};
      const acc = item.accounts?.[0] ?? {};
      const st = item.current_status ?? {};
      const car = item.car ?? {};
      if (!dp.id) continue;
      const workRuleId = dp.work_rule_id ? String(dp.work_rule_id) : null;
      const parkPercent = workRuleId && percentByRule.has(workRuleId)
        ? percentByRule.get(workRuleId) ?? null
        : null;
      const status = (st.status ?? null) as string | null;
      const carBrand = car.brand ? String(car.brand) : null;
      const carModel = car.model ? String(car.model) : null;
      // car_class НЕ трогаем в синке — иначе затирает catalog (Kia Rio→econom → business/null)
      rows.push({
        id: dp.id,
        park_id: p.id,
        last_name: dp.last_name ?? null,
        first_name: dp.first_name ?? null,
        middle_name: dp.middle_name ?? null,
        phone: dp.phones?.[0] ?? null,
        work_status: dp.work_status ?? null,
        current_status: status,
        status_updated_at: st.status_updated_at ?? null,
        balance: Number(acc.balance ?? 0),
        last_transaction_at: acc.last_transaction_date ?? null,
        hire_date: dp.hire_date ? String(dp.hire_date).slice(0, 10) : null,
        car: [carBrand, carModel].filter(Boolean).join(" ") || null,
        car_number: car.number ?? null,
        car_brand: carBrand,
        car_model: carModel,
        work_rule_id: workRuleId,
        park_percent: parkPercent,
        updated_at: new Date().toISOString(),
      });
      if (isFleetOnline(status)) {
        onlineRows.push({
          id: String(dp.id),
          last_name: dp.last_name ?? null,
          first_name: dp.first_name ?? null,
          middle_name: dp.middle_name ?? null,
          phone: dp.phones?.[0] ?? null,
          current_status: status,
        });
      }
    }
    offset += page.length;
    if (!page.length || offset >= (resp.total ?? 0)) break;
  }
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const { error } = await sb.from("drivers").upsert(chunk, { onConflict: "id" });
    if (error) throw new Error(`drivers upsert: ${error.message}`);
  }
  const byStatus = summarizeOnline(onlineRows);
  return { count: rows.length, online: onlineRows.length, byStatus };
}

/** Все водители % без усечения (Supabase max 1000 строк/запрос → range-пагинация). */
async function listChargeableDrivers(parkId: string, parkPercent: number): Promise<Driver[]> {
  const rows: Driver[] = [];
  for (let from = 0; ; from += SB_ROW_PAGE) {
    const { data, error } = await sb.from("drivers")
      .select("id, park_id, first_name, last_name, middle_name, phone, balance, work_status, current_status, park_percent, work_rule_id")
      .eq("park_id", parkId)
      .eq("park_percent", parkPercent)
      .neq("work_status", "fired")
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .range(from, from + SB_ROW_PAGE - 1);
    if (error) throw new Error(error.message);
    const page = (data || []).map((d) => ({ ...d, balance: Number(d.balance) })) as Driver[];
    rows.push(...page);
    if (page.length < SB_ROW_PAGE) break;
  }
  return rows;
}

/** Имена условий Fleet + % из названия («3 проц», «6 смена», «8 смена»…). */
async function loadTariffRules(p: Park): Promise<TariffRuleInfo[]> {
  const rules = await listWorkRules(p);
  return rules
    .filter((r) => r.id)
    .map((r) => ({
      id: String(r.id),
      name: String(r.name || r.id),
      percent: parseWorkRulePercent(String(r.name || "")),
    }));
}

/** Точный count по каждому % (head:exact — не тянем все строки и не упираемся в max_rows). */
async function countDriversByPercent(parkId: string): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  await Promise.all(PARK_PERCENTS.map(async (pct) => {
    const { count, error } = await sb.from("drivers")
      .select("id", { count: "exact", head: true })
      .eq("park_id", parkId)
      .eq("park_percent", pct)
      .neq("work_status", "fired");
    if (error) throw new Error(error.message);
    map.set(pct, count ?? 0);
  }));
  return map;
}

async function countChargeableDrivers(parkId: string, parkPercent: number): Promise<number> {
  const { count, error } = await sb.from("drivers")
    .select("id", { count: "exact", head: true })
    .eq("park_id", parkId)
    .eq("park_percent", parkPercent)
    .neq("work_status", "fired");
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Разовое списание partner_service_manual только с водителей выбранного %. */
async function bulkChargeParkDrivers(
  p: Park,
  amount: number,
  parkPercent: number,
  staffTgId: number,
): Promise<{ ok: number; fail: number; errors: string[]; total: number }> {
  const drivers = await listChargeableDrivers(p.id, parkPercent);
  const desc = `Разовое списание ${parkPercent}% (бот Интерсити 2), ${amount.toFixed(2)} ₽`;
  const batch = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  let ok = 0;
  let fail = 0;
  const errors: string[] = [];
  for (const d of drivers) {
    const idem = `i2b${batch}${String(d.id).replace(/-/g, "").slice(0, 16)}`.slice(0, 32);
    try {
      await chargeDriver(p, d, amount, desc, idem);
      ok++;
      await sb.from("drivers").update({ balance: Number(d.balance) - amount }).eq("id", d.id);
    } catch (e) {
      fail++;
      const name = fullName(d) || d.id.slice(0, 8);
      if (errors.length < 15) {
        errors.push(`${name}: ${String(e).replace(/^Error:\s*/, "").slice(0, 120)}`);
      }
      console.error("bulk charge:", d.id, e);
    }
  }
  console.log(
    `bulk charge by ${staffTgId}: percent=${parkPercent} amount=${amount} ok=${ok} fail=${fail}`,
  );
  return { ok, fail, errors, total: drivers.length };
}

/** Показать подтверждение оплаты VPN (без списания). */
async function askVpnPaymentConfirm(chat: number, p: Park, d: Driver, link: Link) {
  const contract = await getContract(d.id);
  if (!unlocked(link, contract)) {
    return send(chat, t("🔒 VPN для новых водителей доступен после статуса договора «подписан»."), driverKb(false));
  }
  const vpn = await getVpn(d.id);
  if (vpn?.status === "active" && vpn.access_uri) {
    return sendVpnKey(chat, vpn.access_uri);
  }

  d = await refresh(p, d);
  if (d.balance < VPN_PRICE) {
    return send(chat,
      t("❌ Недостаточно средств для VPN: нужно {0}, на балансе {1}.", money(VPN_PRICE), money(d.balance)),
      driverKb(false));
  }

  return send(chat,
    t("🔐 <b>Подтверждение платежа VPN</b>\n\nС баланса Яндекс Про будет списано <b>{0}</b> за первый месяц.\nНа балансе сейчас: <b>{1}</b>\nПосле списания: <b>{2}</b>\n\nДалее — автопродление раз в ~30 дней. При нехватке средств доступ отключится.\n\nПодтверждаете оплату?",
      money(VPN_PRICE), money(d.balance), money(d.balance - VPN_PRICE)),
    {
      inline_keyboard: [
        [btn(t("✅ Оплатить {0}", money(VPN_PRICE)), "VOK"), btn(t("❌ Отмена"), "R")],
      ],
    });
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
    await ensureBotSettings();
  } catch {
    return;
  }
  const ids = await listStaffTelegramIds(sb);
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
  for (const id of ids) {
    try { await send(Number(id), text); } catch (e) { console.error("vpn ban staff:", id, e); }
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
    await ensureBotSettings();
    if (vpn.telegram_id) {
      const t = await driverT(Number(vpn.telegram_id));
      await send(
        Number(vpn.telegram_id),
        t("⛔️ <b>VPN отключён</b>: ключ использовали на <b>втором устройстве</b> (другой IP).\n\nКлюч больше не действует. Напишите диспетчеру, если это ошибка, или нажмите «Получить VPN» после разрешения — будет новый ключ."),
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

async function wrapStoredVpnUri(vpn: VpnRow): Promise<VpnRow> {
  if (!vpn.provider_user_id) return vpn;
  const panelUri = vpn.panel_access_uri || vpn.access_uri;
  if (!panelUri) return vpn;
  // Already a gateway link: keep HMAC as stored.
  if (String(vpn.access_uri || "").includes("task=vpn_sub") && vpn.panel_access_uri) return vpn;
  const wrapped = await toDriverAccessUri(panelUri, vpn.provider_user_id);
  if (wrapped.accessUri !== vpn.access_uri || !vpn.panel_access_uri) {
    await sb.from("i2_vpn").update({
      access_uri: wrapped.accessUri,
      panel_access_uri: wrapped.panelAccessUri,
    }).eq("id", vpn.id);
    return { ...vpn, access_uri: wrapped.accessUri, panel_access_uri: wrapped.panelAccessUri };
  }
  return vpn;
}

/** После подтверждения: создать ключ, списать, отправить чек и ключ. */
async function issueVpn(chat: number, tgId: number, p: Park, d: Driver, link: Link) {
  const contract = await getContract(d.id);
  if (!unlocked(link, contract)) {
    return send(chat, t("🔒 VPN для новых водителей доступен после статуса договора «подписан»."), driverKb(false));
  }
  let vpn = await getVpn(d.id);
  if (vpn?.status === "active" && vpn.access_uri) {
    if (vpn.provider_user_id) {
      try {
        await vpnIssuer.syncPresentation?.(vpn.provider_user_id);
      } catch (e) {
        console.error("vpn syncPresentation:", e);
      }
      vpn = await wrapStoredVpnUri(vpn);
    }
    return sendVpnKey(chat, vpn.access_uri!, { repaired: true });
  }

  // Уже оплаченный месяц: не списывать повторно, только довыдать ключ.
  const alreadyPaid = Boolean(vpn?.last_charged_at) && vpn?.status !== "disabled";

  d = await refresh(p, d);
  if (!alreadyPaid && d.balance < VPN_PRICE) {
    return send(chat,
      t("❌ Недостаточно средств для VPN: нужно {0}, на балансе {1}.", money(VPN_PRICE), money(d.balance)),
      driverKb(false));
  }

  await send(chat, alreadyPaid
    ? t("⏳ Выдаю VPN-ключ (месяц уже оплачен)…")
    : t("⏳ Выдаю VPN-ключ и списываю первый месяц…"));
  let creds;
  try {
    creds = await vpnIssuer.createUser({
      driverId: d.id,
      telegramId: tgId,
      displayName: fullName(d),
    });
  } catch (e) {
    console.error("vpn create:", e);
    return send(chat, t("❌ Не удалось создать VPN-ключ. Попробуйте позже или обратитесь к диспетчеру."), driverKb(false));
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
    return send(chat, t("❌ Ошибка записи VPN. Попробуйте позже."), driverKb(false));
  }
  await sb.from("i2_vpn_ip_sightings").delete().eq("vpn_id", row.id);

  const now = new Date();
  if (!alreadyPaid) {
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
      return send(chat, t("❌ Не удалось списать оплату VPN. Ключ не активирован."), driverKb(false));
    }
  }

  const next = new Date(now.getTime() + 30 * 86400_000);
  const balAfter = alreadyPaid ? d.balance : d.balance - VPN_PRICE;
  await sb.from("i2_vpn").update({
    status: "active",
    started_at: now.toISOString(),
    last_charged_at: alreadyPaid ? (vpn?.last_charged_at || now.toISOString()) : now.toISOString(),
    next_charge_at: next.toISOString(),
    disabled_reason: null,
    telegram_id: tgId,
  }).eq("id", row.id);
  if (!alreadyPaid) {
    await sb.from("drivers").update({ balance: balAfter }).eq("id", d.id);
  }

  const stubNote = creds.provider === "stub"
    ? "\n\n" + t("⚠️ Ключ тестовый, в клиент не подключайте.")
    : "";

  if (!alreadyPaid) {
    await send(chat,
      t("💳 <b>Платёж подтверждён</b>\n\nУслуга: VPN Интерсити 2 (1 месяц)\nСписано: <b>{0}</b>\nБаланс после оплаты: <b>{1}</b>\nСледующее списание: {2}",
        money(VPN_PRICE), money(balAfter), fmt(next.toISOString())),
      driverKb(false));
  }

  await send(chat, t("✅ VPN подключён.") + stubNote);
  await sendVpnKey(chat, wrapped.accessUri);
}

async function sendVpnKey(
  chat: number,
  uri: string,
  opts: { repaired?: boolean; translate?: typeof t } = {},
) {
  const tr = opts.translate ?? t;
  const brand = vpnProfileTitle();
  const link = withVpnProfileFragment(uri, brand);
  const refreshHint = opts.repaired
    ? tr("В INCY нажмите <b>обновить подписку</b> (или удалите профиль и импортируйте ссылку заново).")
    : tr("После импорта в INCY нажмите <b>обновить подписку</b>.");
  await send(chat,
    `🔐 <b>${esc(brand)}</b>\n\n` +
    tr("Как подключить в <b>INCY</b>:\n1. Откройте INCY → добавить подписку / по ссылке\n2. Вставьте ссылку ниже (нажмите, чтобы скопировать)\n3. Обновите подписку в INCY — появятся серверы") + "\n\n" +
    `<code>${esc(link)}</code>\n\n` +
    tr("В списке серверов выберите <b>🇷🇺 Whitelist · Россия</b>, если нужен домашний IP.\n⚠️ Ключ <b>только на одно устройство</b> — не передавайте второму телефону.\nПри обновлении подписки со 2-го IP ключ <b>отключится автоматически</b>.\nПодойдут также Happ, Hiddify, v2rayNG.") +
    "\n\n" + refreshHint);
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
    await ensureBotSettings();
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
        for (const ip of extractPanelIps(panel)) {
          ips.add(ip);
          await recordVpnIp(vpn.id, ip, guard.windowMinutes);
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

/**
 * Выдать/починить VPN и отправить ключ водителю в его Telegram.
 * Повторно не списывает, если месяц уже оплачен (last_charged_at).
 */
async function issueVpnToDriver(driverId: string): Promise<Record<string, unknown>> {
  const p = await park();
  if (!p) throw new Error("park unavailable");
  const { data: d0 } = await sb.from("drivers").select("*").eq("id", driverId).maybeSingle();
  if (!d0) throw new Error("driver not found");
  if (String(d0.park_id) !== String(p.id)) throw new Error("driver not in MAIN park");
  const { data: linkRow } = await sb.from("i2_telegram")
    .select("telegram_id, driver_id, phone, path, is_existing")
    .eq("driver_id", driverId)
    .maybeSingle();
  if (!linkRow?.telegram_id) throw new Error("telegram_id not linked");
  const tgId = Number(linkRow.telegram_id);
  const chat = tgId;
  const t = await driverT(tgId);
  let d = { ...d0, balance: Number(d0.balance) } as Driver;
  const link = linkRow as Link;

  let vpn = await getVpn(d.id);
  if (vpn?.status === "active" && vpn.access_uri) {
    if (vpn.provider_user_id) {
      try { await vpnIssuer.syncPresentation?.(vpn.provider_user_id); } catch (e) {
        console.error("vpn syncPresentation:", e);
      }
      vpn = await wrapStoredVpnUri(vpn);
    }
    await send(chat, t("🔐 Ключ VPN отправлен повторно. Повторного списания нет."));
    await sendVpnKey(chat, vpn.access_uri!, { repaired: true, translate: t });
    return {
      ok: true,
      action: "resent",
      charged: false,
      telegram_id: tgId,
      status: "active",
      provider: vpn.provider,
      gateway: String(vpn.access_uri || "").includes("task=vpn_sub"),
    };
  }

  const alreadyPaid = Boolean(vpn?.last_charged_at);
  d = await refresh(p, d);
  if (!alreadyPaid && d.balance < VPN_PRICE) {
    await send(chat,
      t("❌ Недостаточно средств для VPN: нужно {0}, на балансе {1}.", money(VPN_PRICE), money(d.balance)),
      driverKb(false, t));
    return { ok: false, error: "insufficient_balance", balance: d.balance, telegram_id: tgId };
  }

  const creds = await vpnIssuer.createUser({
    driverId: d.id,
    telegramId: tgId,
    displayName: fullName(d),
  });
  if (creds.provider === "stub") {
    throw new Error("VPN provider is stub — key not issued");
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
  if (error || !row) throw new Error(error?.message || "vpn upsert failed");
  await sb.from("i2_vpn_ip_sightings").delete().eq("vpn_id", row.id);

  const now = new Date();
  let charged = false;
  if (!alreadyPaid) {
    try {
      await chargeDriver(
        p, d, VPN_PRICE,
        `VPN Интерсити 2 (бот), ${fmt(now.toISOString())}`,
        row.id,
      );
      charged = true;
    } catch (e) {
      try { await vpnIssuer.disableUser(creds.providerUserId); } catch { /* ignore */ }
      await sb.from("i2_vpn").update({
        status: "disabled", disabled_reason: "списание не прошло",
      }).eq("id", row.id);
      throw new Error(`vpn charge failed: ${String(e).slice(0, 180)}`);
    }
  }

  const next = new Date(now.getTime() + 30 * 86400_000);
  const balAfter = charged ? d.balance - VPN_PRICE : d.balance;
  await sb.from("i2_vpn").update({
    status: "active",
    started_at: now.toISOString(),
    last_charged_at: alreadyPaid ? vpn?.last_charged_at : now.toISOString(),
    next_charge_at: next.toISOString(),
    disabled_reason: null,
    telegram_id: tgId,
  }).eq("id", row.id);
  if (charged) {
    await sb.from("drivers").update({ balance: balAfter }).eq("id", d.id);
  }

  await send(chat,
    charged
      ? t("✅ VPN подключён. Списано <b>{0}</b> за месяц.\nБаланс после оплаты: <b>{1}</b>.\nСледующее списание: {2}.",
        money(VPN_PRICE), money(balAfter), fmt(next.toISOString()))
      : t("✅ VPN подключён. Месяц уже был оплачен, повторного списания нет."),
    driverKb(false, t));
  await sendVpnKey(chat, wrapped.accessUri, { translate: t });

  let panel: Record<string, unknown> | null = null;
  try {
    panel = vpnIssuer.getUserPresentation
      ? await vpnIssuer.getUserPresentation(creds.providerUserId)
      : null;
  } catch (e) {
    panel = { verify_error: String(e).slice(0, 160) };
  }

  return {
    ok: true,
    action: "issued",
    charged,
    price: VPN_PRICE,
    balance_after: balAfter,
    telegram_id: tgId,
    status: "active",
    provider: creds.provider,
    gateway: wrapped.accessUri.includes("task=vpn_sub"),
    next_charge_at: next.toISOString(),
    panel,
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
        const t = await driverT(Number(row.telegram_id));
        await send(Number(row.telegram_id),
          t("🔐 VPN отключён: на балансе {0}, нужно {1} для продления.", money(d.balance), money(price)));
      }
      continue;
    }
    const vpnDay = String(row.next_charge_at || now).slice(0, 10);
    const idem = fleetIdempotencyToken(`v${vpnDay}${row.id}`);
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
    const next = new Date(Date.now() + 30 * 86400_000).toISOString();
    if (row.provider_user_id) {
      try { await vpnIssuer.extendPackage?.(row.provider_user_id); } catch (e) {
        console.error("vpn extendPackage:", e);
      }
    }
    await sb.from("i2_vpn").update({
      last_charged_at: now, next_charge_at: next,
    }).eq("id", row.id);
    await sb.from("drivers").update({ balance: d.balance - price }).eq("id", d.id);
  }
}

// ---------- обработка ----------


// ---------- переписка водитель ↔ диспетчер ----------

async function beginDriverDispatchCompose(chat: number, tgId: number) {
  await setDialog(tgId, "dispatch_compose", {});
  await send(chat, composePromptDriver());
}

async function messagePartyLabel(row: {
  driver_telegram_id: number;
  driver_id?: string | null;
  application_id?: string | null;
}): Promise<string> {
  let who = `TG ${row.driver_telegram_id}`;
  if (row.driver_id) {
    const { data } = await sb.from("drivers")
      .select("last_name, first_name, middle_name, phone")
      .eq("id", row.driver_id).maybeSingle();
    if (data) {
      const name = [data.last_name, data.first_name, data.middle_name].filter(Boolean).join(" ") || "Без имени";
      who = data.phone ? `${name} · ${data.phone}` : name;
    }
  } else if (row.application_id) {
    const { data } = await sb.from("i2_park_applications")
      .select("full_name, yandex_phone")
      .eq("id", row.application_id).maybeSingle();
    if (data) who = `${data.full_name || "Заявка"} · ${data.yandex_phone || ""}`.trim();
  }
  return who;
}

type DispatchMedia = {
  fileId: string;
  uniqueId: string | null;
  mediaType: "photo" | "image_document";
};

function dispatchMediaFromMessage(msg: any): DispatchMedia | null {
  if (Array.isArray(msg?.photo) && msg.photo.length) {
    const best = msg.photo[msg.photo.length - 1];
    if (best?.file_id) {
      return {
        fileId: String(best.file_id),
        uniqueId: best.file_unique_id ? String(best.file_unique_id) : null,
        mediaType: "photo",
      };
    }
  }
  const doc = msg?.document;
  const mime = String(doc?.mime_type || "").toLowerCase();
  const name = String(doc?.file_name || "").toLowerCase();
  const imageDoc = mime.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(name);
  if (doc?.file_id && imageDoc) {
    return {
      fileId: String(doc.file_id),
      uniqueId: doc.file_unique_id ? String(doc.file_unique_id) : null,
      mediaType: "image_document",
    };
  }
  return null;
}

function unsupportedDispatchMedia(msg: any): boolean {
  return !!(msg?.video || msg?.voice || msg?.audio || msg?.video_note || msg?.sticker ||
    msg?.animation || (msg?.document && !dispatchMediaFromMessage(msg)));
}

const DISPATCH_ALBUM_MS = 20_000;

function dispatchAlbumStillOpen(dialog: { step?: string; payload?: Record<string, unknown> } | null): boolean {
  const until = Number(dialog?.payload?.album_until || 0);
  if (!until) return true;
  return until > Date.now();
}

async function sendDispatchMediaToChat(
  chat: number,
  fileId: string,
  mediaType: string | null | undefined,
  caption?: string,
  markup?: unknown,
  replyToMessageId?: number,
) {
  const asDocument = mediaType === "image_document";
  const params: Record<string, unknown> = {
    chat_id: chat,
    [asDocument ? "document" : "photo"]: fileId,
  };
  if (caption) {
    params.caption = caption.slice(0, 1024);
    params.parse_mode = "HTML";
  }
  if (markup != null) params.reply_markup = markup;
  if (replyToMessageId != null && Number.isFinite(replyToMessageId)) {
    params.reply_to_message_id = replyToMessageId;
    params.allow_sending_without_reply = true;
  }
  const sent = await tg(asDocument ? "sendDocument" : "sendPhoto", params);
  if (!sent?.ok && !asDocument) {
    const fallback: Record<string, unknown> = { ...params, document: fileId };
    delete fallback.photo;
    return tg("sendDocument", fallback);
  }
  if (!sent?.ok && asDocument) {
    const fallback: Record<string, unknown> = { ...params, photo: fileId };
    delete fallback.document;
    return tg("sendPhoto", fallback);
  }
  return sent;
}

async function sendPhotoRowsToStaff(
  chat: number,
  photos: Array<{
    direction: string;
    body: string;
    media_type?: string | null;
    telegram_file_id?: string | null;
  }>,
) {
  for (const m of photos) {
    if (!m.telegram_file_id) continue;
    const who = m.direction === "in" ? "водителя" : "диспетчера";
    const caption = `📷 Фото ${who}: ${esc(clipBody(m.body, 180))}`;
    try {
      await sendDispatchMediaToChat(chat, String(m.telegram_file_id), m.media_type, caption);
    } catch (e) {
      console.error("thread photo:", e);
    }
  }
}

async function sendThreadPhotosToStaff(chat: number, threadKey: string) {
  const thread = await listThreadMessages(sb, threadKey, 40);
  await sendPhotoRowsToStaff(chat, thread.filter((m) => m.telegram_file_id).slice(-8));
}

async function sendDriverPhotosToStaff(chat: number, driverId: string, telegramId?: number | null) {
  let q = sb.from("i2_messages")
    .select("direction, body, media_type, telegram_file_id, created_at, driver_id, driver_telegram_id")
    .not("telegram_file_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(8);
  if (telegramId) q = q.eq("driver_telegram_id", telegramId);
  else q = q.eq("driver_id", driverId);
  const { data, error } = await q;
  if (error) {
    console.error("driver thread photos:", error.message);
    return;
  }
  await sendPhotoRowsToStaff(chat, [...(data || [])].reverse());
}

async function notifyStaffDriverMessage(row: {
  id: string;
  thread_key: string;
  body: string;
  driver_telegram_id: number;
  driver_id?: string | null;
  application_id?: string | null;
  created_at?: string;
  answered_at?: string | null;
  answered_by?: string | null;
  agent_notified_at?: string | null;
  staff_id?: string | null;
  staff_telegram_id?: number | null;
  reply_to_id?: string | null;
  driver_tg_message_id?: number | null;
  staff_notify_tg_message_id?: number | null;
  direction?: "in" | "out";
  media_type?: string | null;
  telegram_file_id?: string | null;
  telegram_file_unique_id?: string | null;
}) {
  const who = await messagePartyLabel(row);
  // TP-108: important requests → staff Confirm/Reject before money/ops.
  const kinds = classifyDriverRequest(row.body);
  let approval: ApprovalRow | null = null;
  if (kinds.length) {
    try {
      approval = await insertApproval(sb, {
        message_id: row.id,
        thread_key: row.thread_key,
        driver_telegram_id: row.driver_telegram_id,
        driver_id: row.driver_id ?? null,
        application_id: row.application_id ?? null,
        kinds,
        body: row.body,
      });
    } catch (e) {
      console.error("insert staff approval:", e);
    }
  }

  const text = approval
    ? staffApprovalNotifyText(who, row.body, approval.kinds, { applicationId: row.application_id })
    : staffInboundNotifyText(who, row.body, { applicationId: row.application_id });
  const kb = approval
    ? staffApprovalNotifyKb(approval.id, row.id, {
      driverId: row.driver_id,
      applicationId: row.application_id,
    })
    : staffInboundNotifyKb(row.id, {
      driverId: row.driver_id,
      applicationId: row.application_id,
    });
  if (row.telegram_file_id) {
    kb.unshift([{ text: "📷 Показать фото", callback_data: `SMP|${row.id}` }]);
  }
  const ids = await listStaffTelegramIds(sb);
  let firstNotifyId: number | null = null;
  for (const id of ids) {
    try {
      if (row.telegram_file_id) {
        const photoCaption = `📷 Фото от водителя\n${esc(clipBody(row.body, 900))}`;
        await sendDispatchMediaToChat(
          id,
          row.telegram_file_id,
          row.media_type,
          photoCaption,
          { inline_keyboard: kb },
        );
      }
      const res = await send(id, text, { inline_keyboard: kb });
      const mid = Number(res?.result?.message_id);
      if (!firstNotifyId && Number.isFinite(mid)) firstNotifyId = mid;
    } catch (e) {
      console.error("notify staff message:", id, e);
    }
  }
  if (firstNotifyId) {
    try { await updateMessageNotifyId(sb, row.id, firstNotifyId); } catch { /* ignore */ }
  }
  // TP-102: wake Cursor Automation / Slack / ntfy (optional; kill-switch in settings).
  // TP-109: shift_off / pricing / contact → НЕ будить Automation на inbound.
  // First-ack + staff ⏳ Согласования; wake только после ✅ (staff_approval_confirmed),
  // и то преимущественно для pricing (класс/возврат). Edge сам гасит смену на Confirm.
  // Defer by classified kinds even if insertApproval failed (else agent promises without ⏳).
  const deferAgent = shouldDeferAgentWake(kinds);
  if (!deferAgent) {
    try {
      await notifyAgentWebhook(sb, {
        id: row.id,
        thread_key: row.thread_key,
        direction: "in",
        body: row.body,
        driver_telegram_id: row.driver_telegram_id,
        driver_id: row.driver_id ?? null,
        application_id: row.application_id ?? null,
        staff_id: row.staff_id ?? null,
        staff_telegram_id: row.staff_telegram_id ?? null,
        reply_to_id: row.reply_to_id ?? null,
        driver_tg_message_id: row.driver_tg_message_id ?? null,
        staff_notify_tg_message_id: row.staff_notify_tg_message_id ?? null,
        answered_at: row.answered_at ?? null,
        answered_by: row.answered_by ?? null,
        agent_notified_at: row.agent_notified_at ?? null,
        created_at: row.created_at || new Date().toISOString(),
      }, who, undefined);
    } catch (e) {
      console.error("notify agent webhook:", e);
    }
  }
  // TP-106: immediate first-ack as «от диспетчера» (does NOT mark answered).
  // Ordinary chat and approval-gated requests both get auto-ack.
  try {
    await sendDispatchFirstAck({
      id: row.id,
      thread_key: row.thread_key,
      driver_telegram_id: row.driver_telegram_id,
      driver_id: row.driver_id ?? null,
      application_id: row.application_id ?? null,
      driver_tg_message_id: row.driver_tg_message_id ?? null,
    });
  } catch (e) {
    console.error("dispatch first-ack:", e);
  }
}

/** Send dispatcher-style reply to driver and mark thread answered (TP-108 decisions). */
async function sendStaffDecisionToDriver(opts: {
  messageId: string;
  threadKey: string;
  driverTelegramId: number;
  driverId?: string | null;
  applicationId?: string | null;
  driverTgMessageId?: number | null;
  text: string;
  staff: Staff;
  staffTelegramId: number;
  byLabel: string;
}): Promise<void> {
  const targetTg = Number(opts.driverTelegramId);
  if (!Number.isFinite(targetTg) || targetTg <= 0) return;
  const out = await insertMessage(sb, {
    thread_key: opts.threadKey,
    direction: "out",
    body: opts.text,
    driver_telegram_id: targetTg,
    driver_id: opts.driverId ?? null,
    application_id: opts.applicationId ?? null,
    staff_id: opts.staff.id,
    staff_telegram_id: opts.staffTelegramId,
    reply_to_id: opts.messageId,
  });
  let replyTgMsg: number | undefined;
  if (opts.driverTgMessageId) {
    const n = Number(opts.driverTgMessageId);
    if (Number.isFinite(n)) replyTgMsg = n;
  }
  const driverText = await driverDispatchText(targetTg, opts.text);
  const res = await send(targetTg, driverText, undefined, replyTgMsg);
  const mid = Number(res?.result?.message_id);
  if (Number.isFinite(mid)) {
    try { await updateMessageDriverTgId(sb, out.id, mid); } catch { /* ignore */ }
  }
  try {
    await markThreadAnswered(sb, opts.threadKey, `staff:${opts.staff.id}`, opts.messageId);
  } catch (e) {
    console.error("mark answered after approval decision:", e);
  }
  try {
    await notifyStaffDispatcherReply(out, {
      by: opts.byLabel,
      skipTelegramId: opts.staffTelegramId,
    });
  } catch (e) {
    console.error("approval decision outbound notify:", e);
  }
}

async function executeApprovedShiftOff(
  p: Park,
  driverId: string | null | undefined,
): Promise<{ shiftEnded: boolean; shiftAlreadyOff: boolean; shiftError: string | null }> {
  if (!driverId) {
    return { shiftEnded: false, shiftAlreadyOff: true, shiftError: null };
  }
  try {
    const { data: shift } = await sb.from("shifts")
      .select("id")
      .eq("driver_id", driverId)
      .eq("status", "active")
      .maybeSingle();
    if (!shift?.id) {
      return { shiftEnded: false, shiftAlreadyOff: true, shiftError: null };
    }
    await sb.from("shifts").update({
      status: "ended",
      ended_at: new Date().toISOString(),
      ended_reason: "сотрудник подтвердил запрос водителя",
      next_charge_at: null,
      error: "согласование TP-108 (бот Интерсити 2)",
    }).eq("id", shift.id).eq("status", "active");
    try {
      await setDriverWorkPercent(sb, p, driverId, SHIFT_OFF_PARK_PERCENT, { preferShift: false });
    } catch (e) {
      console.error("approval shift off work rule:", driverId, e);
    }
    return { shiftEnded: true, shiftAlreadyOff: false, shiftError: null };
  } catch (e) {
    return { shiftEnded: false, shiftAlreadyOff: false, shiftError: String(e).slice(0, 160) };
  }
}

/** TP-136: staff ✅ on cash/payment-method → Fleet card-only + durable flag. */
async function executeApprovedCashless(
  p: Park,
  driverId: string | null | undefined,
): Promise<{ cashlessSet: boolean; cashlessError: string | null }> {
  if (!driverId) {
    return { cashlessSet: false, cashlessError: "нет driver_id" };
  }
  try {
    await ensureCashlessBalanceLimit(p, driverId);
    await markCashlessDriver(sb, driverId);
    return { cashlessSet: true, cashlessError: null };
  } catch (e) {
    return { cashlessSet: false, cashlessError: String(e).slice(0, 160) };
  }
}

/**
 * First-ack: driver gets a dispatcher-style TG message immediately.
 * Does not set answered_at — inbox stays open for Automation full reply.
 */
async function sendDispatchFirstAck(row: {
  id: string;
  thread_key: string;
  driver_telegram_id: number;
  driver_id?: string | null;
  application_id?: string | null;
  driver_tg_message_id?: number | null;
}): Promise<{ ok: boolean; skipped?: boolean; reply_id?: string }> {
  const cfg = await loadDispatchAutoAckConfig(sb);
  if (!cfg.enabled) return { ok: true, skipped: true };
  const targetTg = Number(row.driver_telegram_id);
  if (!Number.isFinite(targetTg) || targetTg <= 0) return { ok: true, skipped: true };
  if (await threadHasRecentFirstAck(sb, row.thread_key)) {
    return { ok: true, skipped: true };
  }
  const out = await insertMessage(sb, {
    thread_key: row.thread_key,
    direction: "out",
    body: DISPATCH_FIRST_ACK_TEXT,
    driver_telegram_id: targetTg,
    driver_id: row.driver_id ?? null,
    application_id: row.application_id ?? null,
    staff_id: null,
    staff_telegram_id: null,
    reply_to_id: row.id,
  });
  const driverText = await driverDispatchText(targetTg, DISPATCH_FIRST_ACK_TEXT);
  let replyTgMsg: number | undefined;
  if (row.driver_tg_message_id) {
    const n = Number(row.driver_tg_message_id);
    if (Number.isFinite(n)) replyTgMsg = n;
  }
  const res = await send(targetTg, driverText, undefined, replyTgMsg);
  const mid = Number(res?.result?.message_id);
  if (Number.isFinite(mid)) {
    try { await updateMessageDriverTgId(sb, out.id, mid); } catch { /* ignore */ }
  }
  return { ok: true, reply_id: out.id };
}

/**
 * TP-107: mirror «Сообщение от диспетчера» into staff admin chat
 * (same place as inbound «Сообщение от водителя»). Skip first-ack noise.
 */
async function notifyStaffDispatcherReply(
  row: {
    id: string;
    body: string;
    driver_telegram_id: number;
    driver_id?: string | null;
    application_id?: string | null;
    media_type?: string | null;
    telegram_file_id?: string | null;
  },
  opts?: { by?: string | null; skipTelegramId?: number | null },
): Promise<void> {
  if (!row.body?.trim()) return;
  if (row.body.includes(DISPATCH_FIRST_ACK_TEXT.slice(0, 40))) return;
  const who = await messagePartyLabel(row);
  const text = staffOutboundNotifyText(who, row.body, {
    by: opts?.by || null,
    applicationId: row.application_id,
  });
  const kb = staffOutboundNotifyKb(row.id, {
    driverId: row.driver_id,
    applicationId: row.application_id,
  });
  if (row.telegram_file_id) {
    kb.unshift([{ text: "📷 Показать фото", callback_data: `SMP|${row.id}` }]);
  }
  const ids = await listStaffTelegramIds(sb);
  const skip = opts?.skipTelegramId != null ? Number(opts.skipTelegramId) : null;
  for (const id of ids) {
    if (skip != null && Number(id) === skip) continue;
    try {
      if (row.telegram_file_id) {
        await sendDispatchMediaToChat(
          id,
          row.telegram_file_id,
          row.media_type,
          `📷 Фото от диспетчера\n${esc(clipBody(row.body, 900))}`,
          { inline_keyboard: kb },
        );
      }
      await send(id, text, { inline_keyboard: kb });
    } catch (e) {
      console.error("notify staff outbound:", id, e);
    }
  }
}

async function resolveDispatchApplicationId(tgId: number): Promise<string | null> {
  const { data: app } = await sb.from("i2_park_applications")
    .select("id")
    .eq("telegram_id", tgId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return app?.id ? String(app.id) : null;
}

async function acceptDriverDispatchPhoto(
  chat: number,
  tgId: number,
  msg: any,
  linkedDriverId?: string | null,
) {
  const media = dispatchMediaFromMessage(msg);
  if (!media) {
    await send(chat, t("Пришлите фото или текст. Отмена: /cancel."));
    return;
  }
  const body = dispatchPhotoBody(msg?.caption ? String(msg.caption) : "");
  const applicationId = await resolveDispatchApplicationId(tgId);
  const thread_key = applicationId
    ? threadKeyForApplication(applicationId)
    : threadKeyForDriverTg(tgId);
  const incomingId = Number(msg?.message_id);
  const row = await insertMessage(sb, {
    thread_key,
    direction: "in",
    body,
    driver_telegram_id: tgId,
    driver_id: linkedDriverId || null,
    application_id: applicationId,
    driver_tg_message_id: Number.isFinite(incomingId) ? incomingId : undefined,
    media_type: media.mediaType,
    telegram_file_id: media.fileId,
    telegram_file_unique_id: media.uniqueId,
  });
  // Keep compose open briefly so an album (several photos) still reaches the dispatcher.
  await setDialog(tgId, "dispatch_compose", { album_until: Date.now() + DISPATCH_ALBUM_MS });
  await notifyStaffDriverMessage(row);
  await send(chat,
    t("✅ Фото отправлено диспетчеру. Ответ придёт в этот чат."),
    driverKb(!!(await loadStaff(sb, tgId))));
}

async function acceptDriverDispatchText(chat: number, tgId: number, raw: string, linkedDriverId?: string | null) {
  const body = clipBody(raw);
  if (body.length < 2) {
    await send(chat, t("Слишком коротко. Напишите текст или /cancel."));
    return;
  }
  // если есть pending-заявка этого TG — привяжем к ней
  let applicationId: string | null = null;
  const { data: app } = await sb.from("i2_park_applications")
    .select("id")
    .eq("telegram_id", tgId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (app?.id) applicationId = String(app.id);

  const thread_key = applicationId
    ? threadKeyForApplication(applicationId)
    : threadKeyForDriverTg(tgId);
  const row = await insertMessage(sb, {
    thread_key,
    direction: "in",
    body,
    driver_telegram_id: tgId,
    driver_id: linkedDriverId || null,
    application_id: applicationId,
    driver_tg_message_id: undefined,
  });
  await clearDialog(tgId);
  await notifyStaffDriverMessage(row);
  await send(chat,
    t("✅ Сообщение отправлено диспетчеру. Ответ придёт в этот чат."),
    driverKb(!!(await loadStaff(sb, tgId))));
}

async function acceptStaffComposePhoto(
  chat: number,
  tgId: number,
  staff: Staff,
  payload: Record<string, unknown>,
  msg: any,
) {
  const media = dispatchMediaFromMessage(msg);
  if (!media) {
    await send(chat, t("Пришлите фото или текст. Отмена: /cancel."));
    return;
  }
  const body = dispatchPhotoBody(msg?.caption ? String(msg.caption) : "");
  const targetTg = Number(payload.target_tg);
  if (!Number.isFinite(targetTg) || targetTg <= 0) {
    await clearDialog(tgId);
    await send(chat, "❌ Нет telegram_id получателя.");
    return;
  }
  const replyToId = payload.reply_to_id ? String(payload.reply_to_id) : null;
  let replyTgMsg: number | undefined;
  let thread_key = payload.thread_key ? String(payload.thread_key) : threadKeyForDriverTg(targetTg);
  let driverId = payload.driver_id ? String(payload.driver_id) : null;
  let applicationId = payload.application_id ? String(payload.application_id) : null;
  if (replyToId) {
    const prev = await getMessage(sb, replyToId);
    if (prev) {
      thread_key = prev.thread_key;
      driverId = driverId || prev.driver_id;
      applicationId = applicationId || prev.application_id;
      if (prev.driver_tg_message_id) replyTgMsg = Number(prev.driver_tg_message_id);
    }
  }
  const row = await insertMessage(sb, {
    thread_key,
    direction: "out",
    body,
    driver_telegram_id: targetTg,
    driver_id: driverId,
    application_id: applicationId,
    staff_id: staff.id,
    staff_telegram_id: staff.telegram_id,
    reply_to_id: replyToId,
    media_type: media.mediaType,
    telegram_file_id: media.fileId,
    telegram_file_unique_id: media.uniqueId,
  });
  const driverCaption = await driverDispatchText(
    targetTg,
    body === "📷 Фото" ? "📷 Фото" : clipBody(body, 900),
  );
  const res = await sendDispatchMediaToChat(
    targetTg,
    media.fileId,
    media.mediaType,
    driverCaption,
    undefined,
    replyTgMsg,
  );
  if (body.length > 900) {
    await send(targetTg, `💬 <b>Сообщение от диспетчера</b>\n\n${esc(body)}`);
  }
  const mid = Number(res?.result?.message_id);
  if (Number.isFinite(mid)) {
    try { await updateMessageDriverTgId(sb, row.id, mid); } catch { /* ignore */ }
  }
  try {
    await markThreadAnswered(sb, thread_key, `staff:${staff.id}`, replyToId);
  } catch (e) {
    console.error("mark answered staff photo reply:", e);
  }
  try {
    await notifyStaffDispatcherReply(row, {
      by: staff.note || staff.phone || `staff:${staff.id}`,
      skipTelegramId: tgId,
    });
  } catch (e) {
    console.error("staff outbound photo notify:", e);
  }
  await setDialog(tgId, "staff_msg_compose", {
    ...payload,
    thread_key,
    driver_id: driverId,
    application_id: applicationId,
    album_until: Date.now() + DISPATCH_ALBUM_MS,
  });
  try {
    const [threadText, threadKb] = await staffMessageCard(sb, row.id);
    await send(chat, `✅ Фото отправлено водителю.\n\n${threadText}`, { inline_keyboard: threadKb });
  } catch (e) {
    console.error("staff photo thread card:", e);
    await send(chat, "✅ Фото отправлено водителю.");
  }
}

async function acceptStaffComposeText(
  chat: number,
  tgId: number,
  staff: Staff,
  payload: Record<string, unknown>,
  raw: string,
) {
  const body = clipBody(raw);
  if (body.length < 1) {
    await send(chat, "Пусто. Напишите текст или /cancel.");
    return;
  }
  const targetTg = Number(payload.target_tg);
  if (!Number.isFinite(targetTg) || targetTg <= 0) {
    await clearDialog(tgId);
    await send(chat, "❌ Нет telegram_id получателя.");
    return;
  }
  const replyToId = payload.reply_to_id ? String(payload.reply_to_id) : null;
  let replyTgMsg: number | undefined;
  let thread_key = payload.thread_key ? String(payload.thread_key) : threadKeyForDriverTg(targetTg);
  let driverId = payload.driver_id ? String(payload.driver_id) : null;
  let applicationId = payload.application_id ? String(payload.application_id) : null;
  if (replyToId) {
    const prev = await getMessage(sb, replyToId);
    if (prev) {
      thread_key = prev.thread_key;
      driverId = driverId || prev.driver_id;
      applicationId = applicationId || prev.application_id;
      if (prev.driver_tg_message_id) replyTgMsg = Number(prev.driver_tg_message_id);
    }
  }
  const row = await insertMessage(sb, {
    thread_key,
    direction: "out",
    body,
    driver_telegram_id: targetTg,
    driver_id: driverId,
    application_id: applicationId,
    staff_id: staff.id,
    staff_telegram_id: staff.telegram_id,
    reply_to_id: replyToId,
  });
  const driverText = await driverDispatchText(targetTg, body);
  const res = await send(
    targetTg,
    driverText,
    undefined,
    replyTgMsg,
  );
  const mid = Number(res?.result?.message_id);
  if (Number.isFinite(mid)) {
    try { await updateMessageDriverTgId(sb, row.id, mid); } catch { /* ignore */ }
  }
  try {
    await markThreadAnswered(sb, thread_key, `staff:${staff.id}`, replyToId);
  } catch (e) {
    console.error("mark answered staff reply:", e);
  }
  try {
    await notifyStaffDispatcherReply(row, {
      by: staff.note || staff.phone || `staff:${staff.id}`,
      skipTelegramId: tgId,
    });
  } catch (e) {
    console.error("staff outbound notify:", e);
  }
  await clearDialog(tgId);
  try {
    const [threadText, threadKb] = await staffMessageCard(sb, row.id);
    await send(chat, `✅ Отправлено водителю.\n\n${threadText}`, { inline_keyboard: threadKb });
  } catch (e) {
    console.error("staff reply thread card:", e);
    await send(chat, "✅ Отправлено водителю.");
  }
}

async function askPhone(chat: number) {
  await send(chat,
    t("👋 <b>Бот парка «Интерсити 2»</b>\n\nВыберите режим. Сотрудникам из whitelist достаточно /start (или отправить контакт)."),
    { remove_keyboard: true });
  const [text, kb] = pathChoiceText("Водитель");
  await send(chat, text, { inline_keyboard: kb });
}

async function beginNewDriver(chat: number, tgId: number) {
  const prev = await getDialog(tgId);
  const keep = referralFromPayload(prev?.payload);
  await setDialog(tgId, "new_fio", {
    ...(keep.referrer_staff_id ? { referrer_staff_id: keep.referrer_staff_id } : {}),
    ...(keep.referral_code_used ? { referral_code_used: keep.referral_code_used } : {}),
    ...(keep.start_payload ? { start_payload: keep.start_payload } : {}),
    ...keptInviteFields(prev?.payload),
  });
  const refHint = keep.referral_code_used
    ? "\n" + t("🎁 Приглашение: код <code>{0}</code>", esc(keep.referral_code_used)) + "\n"
    : "";
  await send(chat,
    t("🆕 <b>Новый водитель</b>") + "\n\n" +
    t("Заполните анкету → заявка уйдёт сотрудникам парка.") + "\n" +
    t("В парк добавим <b>только после подтверждения</b> админом или сотрудником.") + "\n" +
    t("После добавления спишется <b>3000 ₽</b> — плата за подключение.") + "\n" +
    t("Трудовой договор — по желанию позже.") + refHint + "\n" +
    t("Введите <b>ФИО</b> как в водительском удостоверении (Фамилия Имя Отчество):"),
    { remove_keyboard: true });
}

async function askCity(chat: number) {
  await send(chat,
    t("Выберите <b>город</b> работы."),
    {
      inline_keyboard: [
        [btn(`🏙 ${cityLabel("spb")}`, "NCY|spb")],
        [btn(`🏙 ${cityLabel("msk")}`, "NCY|msk")],
        [btn(cityLabel("other"), "NCY|other")],
      ],
    });
}

/** Город при «Включить смену»: СПб/другой → 6%, Москва → 8% (после оплаты). */
function shiftCityKeyboard(): Btn[][] {
  return [
    [btn(`🏙 ${cityLabel("spb")}`, "SCY|spb")],
    [btn(`🏙 ${cityLabel("msk")}`, "SCY|msk")],
    [btn(cityLabel("other"), "SCY|other")],
    [btn(t("⬅️ Назад"), "R")],
  ];
}

async function askShiftCity(
  chat: number,
  msgId?: number,
): Promise<void> {
  const text =
    t("🛒 <b>Включить смену</b>") + "\n\n" +
    t("Выберите <b>город</b> работы.") + "\n" +
    t("Если вы в другом городе — выбирайте Санкт-Петербург.");
  const kb = shiftCityKeyboard();
  if (msgId != null) {
    await edit(chat, msgId, text, kb);
    return;
  }
  await send(chat, text, { inline_keyboard: kb });
}

async function notifyStaffNewApplication(
  appId: string,
  fullName: string,
  phone: string,
  emp: string,
  city?: string | null,
  parkPercent?: number | null,
  carBrand?: string | null,
  carModel?: string | null,
  carClass?: string | null,
) {
  const ids = await listStaffTelegramIds(sb);
  const empLabel = EMP_LABEL[emp] || emp;
  const cityLabel = city && city in CITY_LABEL
    ? CITY_LABEL[city as keyof typeof CITY_LABEL]
    : city || "";
  const pct = parkPercent != null ? `${parkPercent}%` : "";
  const car = [carBrand, carModel].filter(Boolean).join(" ");
  const cls = carClass && CAR_CLASSES.includes(carClass as CarClass)
    ? formatCatalogClass(carClass as CarClass)
    : "";
  const text =
    `🆕 <b>Новая заявка в парк</b>\n` +
    `${esc(fullName)} · ${esc(phone)} · ${empLabel}` +
    (cityLabel || pct ? `\n${esc([cityLabel, pct].filter(Boolean).join(" · "))}` : "") +
    (car ? `\n🚗 ${esc(car)}${cls ? ` · ${esc(cls)}` : ""}` : "") +
    `\nОткройте «🆕 Заявки в парк» в админ-кабинете.`;
  for (const id of ids) {
    try {
      await send(id, text, {
        inline_keyboard: [[btn("ℹ️ Открыть заявку", `SAI|${appId}`)]],
      });
    } catch (e) {
      console.error("notify staff app:", id, e);
    }
  }
}

async function beginExistingDriver(chat: number, tgId: number) {
  await setDialog(tgId, "exist_yandex_phone", {});
  const smsHint = smsAuthDisabled()
    ? t("SMS-подтверждение временно отключено — после номера откроется кабинет.")
    : t("На этот номер придёт SMS с кодом подтверждения.");
  await send(chat,
    t("✅ <b>Уже работаю</b>") + "\n\n" +
    t("Введите <b>номер телефона из Яндекс Про</b> текстом (+7… / 8…).") + "\n" +
    t("Telegram может быть на другом номере — это нормально.") + "\n" + smsHint,
    { remove_keyboard: true });
}

async function finishParkAddAndOpenCabinet(
  chat: number,
  tgId: number,
  p: Park,
  driverId: string,
  phone: string,
) {
  const fleetPhone = toFleetPhone(phone) || phone;
  await sb.from("i2_telegram").upsert({
    telegram_id: tgId,
    driver_id: driverId,
    phone: fleetPhone,
    is_existing: false,
    path: "new",
    linked_at: new Date().toISOString(),
  });
  await clearDialog(tgId);
  const { data: d0 } = await sb.from("drivers").select("*").eq("id", driverId).maybeSingle();
  const d = { ...(d0 as Driver), balance: Number(d0?.balance || 0) };
  const staffMember = await loadStaff(sb, tgId);
  const t = await driverT(tgId);
  await send(chat,
    t("✅ <b>Вы в парке «Интерсити 2»</b>. Можно включать смену.\nТрудовой договор — кнопкой «📄 Трудовой договор», когда будете готовы."),
    driverKb(!!staffMember));
  const link: Link = {
    telegram_id: tgId, driver_id: driverId, phone: fleetPhone, is_existing: false, path: "new",
  };
  const [text, kb] = await cabinet(p, await refresh(p, d), link);
  await send(chat, text, { inline_keyboard: kb });
}

async function askYandexPhone(chat: number) {
  const smsHint = smsAuthDisabled()
    ? t("SMS-подтверждение временно отключено.")
    : t("На этот номер придёт SMS с кодом подтверждения.");
  await send(chat,
    t("Введите <b>номер телефона из Яндекс Про</b> текстом (+7… / 8…).") + "\n" +
    t("Если Telegram на другом номере — это нормально.") + "\n" + smsHint,
    { remove_keyboard: true });
}

async function askOtpCode(chat: number, phone: string, purpose: OtpPurpose) {
  const masked = phone.length >= 4 ? `***${phone.slice(-4)}` : phone;
  await send(chat,
    t("📨 На номер <b>{0}</b> отправили SMS с <b>4-значным</b> кодом.\nВведите код из сообщения:", esc(masked)),
    otpResendKb(purpose));
}

async function askEmploymentType(chat: number) {
  await send(chat,
    t("Выберите <b>тип занятости</b> (как в Яндекс Диспетчерской):") + "\n\n" +
    t("• <b>Штатный</b> — нет ИП и нет самозанятости (обычный водитель парка)") + "\n" +
    t("• <b>Самозанятый</b> — стоит на учёте «Мой налог»") + "\n" +
    t("• <b>ИП</b> — индивидуальный предприниматель"),
    {
      inline_keyboard: [
        [btn(t("👔 Штатный (без ИП/СМЗ)"), "NET|park_employee")],
        [btn(t("🧾 Самозанятый"), "NET|selfemployed")],
        [btn(t("🏢 ИП"), "NET|individual_entrepreneur")],
      ],
    });
}

/** После ручного ввода телефона Яндекс Про — шлём SMS-код, не шарим контакт TG.
 *  Временно: SMS_AUTH_DISABLED=1 → сразу в кабинет/анкету без OTP. */
async function handleYandexPhoneInput(
  chat: number,
  tgId: number,
  rawPhone: string,
  existingPath: boolean,
  staffByPhone: Staff | null,
  p: Park | null,
) {
  if (!p) return send(chat, t("Парк «Интерсити 2» не настроен."));
  const phone = toFleetPhone(rawPhone);
  if (!phone) {
    return send(chat, t("Не понял номер. Введите ещё раз, например <code>+79991234567</code>."));
  }

  if (smsAuthDisabled()) {
    console.warn("yandex phone: SMS_AUTH_DISABLED on — OTP skipped");
    return completeYandexPhoneAfterOtp(chat, tgId, phone, existingPath, staffByPhone, p);
  }

  if (!smsConfigured()) {
    return send(chat, "⚠️ " + t("SMS-подтверждение недоступно. Обратитесь к администратору."));
  }

  const purpose: OtpPurpose = existingPath ? "exist_yandex" : "new_yandex";
  const dialog = await getDialog(tgId);
  const payload = { ...(dialog?.payload || {}), yandex_phone: phone, otp_purpose: purpose };
  const issued = await issueOtp(sb, tgId, phone, purpose);
  if (!issued.ok) {
    await setDialog(tgId, existingPath ? "exist_yandex_phone" : "new_yandex_phone", payload);
    return send(chat, `❌ ${issued.error}`);
  }
  await setDialog(tgId, existingPath ? "exist_otp_code" : "new_otp_code", {
    ...payload,
    yandex_phone: issued.phone,
    otp_id: issued.otpId,
  });
  return askOtpCode(chat, issued.phone, purpose);
}

async function completeYandexPhoneAfterOtp(
  chat: number,
  tgId: number,
  phone: string,
  existingPath: boolean,
  staffByPhone: Staff | null,
  p: Park | null,
) {
  if (!p) return send(chat, t("Парк «Интерсити 2» не настроен."));

  if (existingPath) {
    const existing = await findInParkByPhone(sb, phone);
    if (existing) {
      const d = { ...existing, balance: Number(existing.balance) } as Driver;
      await sb.from("i2_telegram").upsert({
        telegram_id: tgId, driver_id: d.id, phone,
        is_existing: true, path: "existing", linked_at: new Date().toISOString(),
      });
      await clearDialog(tgId);
      const st = staffByPhone || await loadStaff(sb, tgId);
      await send(chat, t("✅ Привязали, <b>{0}</b>.", esc(d.first_name || fullName(d))), driverKb(!!st));
      const link: Link = {
        telegram_id: tgId, driver_id: d.id, phone, is_existing: true, path: "existing",
      };
      const [text, kb] = await cabinet(p, await refresh(p, d), link);
      await send(chat, text, { inline_keyboard: kb });
      return;
    }
    if (staffByPhone) {
      await clearDialog(tgId);
      await send(chat, "✅ Вход сотрудника (водитель в парке не найден).", staffKeyboard(false));
      return openStaffHome(chat, staffByPhone, false);
    }
    await setDialog(tgId, "exist_yandex_phone", {});
    return send(chat,
      t("😔 Номер <b>{0}</b> не найден в «Интерсити 2».\nПроверьте номер в Яндекс Про или /start → «🆕 Новый водитель».", esc(phone)));
  }

  const dialog = await getDialog(tgId);
  const payload = { ...(dialog?.payload || {}), yandex_phone: phone };
  const already = await findInParkByPhone(sb, phone);
  if (already) {
    const d = { ...already, balance: Number(already.balance) } as Driver;
    const inviteFields = payload as Record<string, unknown>;
    if (inviteFields.invite_code && d.work_status !== "fired") {
      try {
        await createDriverReferral(sb, {
          inviteeTelegramId: tgId,
          inviteeName: String(inviteFields.full_name || d.first_name || "водитель"),
          inviteePhone: phone,
          inviteeLicense: inviteFields.license_number ? String(inviteFields.license_number) : null,
          inviteeDriverId: String(d.id),
          applicationId: null,
          code: String(inviteFields.invite_code),
          source: inviteFields.invite_code_source === "link" ? "link" : "manual",
          staffReferrer: !!inviteFields.referrer_staff_id,
          alreadyInPark: true,
          lookupLicense: (id) => fleetDriverLicense(p, id),
        }, notifyDriverReferral);
      } catch (e) {
        console.error("driver referral already in park:", e);
      }
    }
    await sb.from("i2_telegram").upsert({
      telegram_id: tgId, driver_id: d.id, phone,
      is_existing: false, path: "new", linked_at: new Date().toISOString(),
    });
    await clearDialog(tgId);
    const st = staffByPhone || await loadStaff(sb, tgId);
    await send(chat,
      t("✅ Этот номер уже в парке, <b>{0}</b>. Открываю кабинет.", esc(d.first_name || fullName(d))),
      driverKb(!!st));
    const link: Link = {
      telegram_id: tgId, driver_id: d.id, phone, is_existing: false, path: "new",
    };
    const [text, kb] = await cabinet(p, await refresh(p, d), link);
    await send(chat, text, { inline_keyboard: kb });
    return;
  }
  await setDialog(tgId, "new_car_letter", payload);
  return askCarLetter(chat);
}

/** Шаг 1: буква марки из полного каталога СПб (без текстового ввода). */
async function askCarLetter(chat: number) {
  const meta = catalogMeta();
  const letters = catalogBrandLetters();
  const lines = [
    t("✅ Телефон Яндекс Про подтверждён."),
    "",
    t("🚗 Выберите <b>марку</b> из классификатора Яндекс Про (СПб)."),
    t("Каталог: <b>{0}</b> марок · <b>{1}</b> моделей", meta.brands, meta.models) +
      (meta.pageUpdated ? " · " + t("обновлён {0}", esc(meta.pageUpdated)) : "") + ".",
    "",
    t("Сначала буква марки:"),
  ];
  const kb: Btn[][] = [];
  for (let i = 0; i < letters.length; i += 6) {
    kb.push(letters.slice(i, i + 6).map((L) => btn(L, `NCLT|${L}`)));
  }
  await send(chat, lines.join("\n"), { inline_keyboard: kb, remove_keyboard: true });
}

/** Шаг 2: марки на выбранную букву, пагинация. */
async function askCarBrand(chat: number, letter: string, page = 0) {
  const brands = brandsForLetter(letter);
  const from = page * BRAND_PAGE;
  const slice = brands.slice(from, from + BRAND_PAGE);
  const totalPages = Math.max(1, Math.ceil(brands.length / BRAND_PAGE) || 1);
  const lines = [
    t("🚗 Марки на «<b>{0}</b>» · стр. {1}/{2} · {3} шт.", esc(letter), page + 1, totalPages, brands.length),
    t("Выберите марку кнопкой (текст не нужен):"),
  ];
  const kb: Btn[][] = [];
  for (let i = 0; i < slice.length; i++) {
    kb.push([btn(slice[i].slice(0, 64), `NCB|${letter}|${from + i}`)]);
  }
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `NCBL|${letter}|${page - 1}`));
  if (from + BRAND_PAGE < brands.length) nav.push(btn("➡️", `NCBL|${letter}|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([btn(t("↩️ К буквам"), "NCBR")]);
  await send(chat, lines.join("\n"), { inline_keyboard: kb });
}

/** Шаг 3: все модели марки, пагинация + класс на кнопке. */
async function askCarModel(chat: number, brand: string, page = 0) {
  const models = listModelsForBrand(brand);
  const from = page * MODEL_PAGE;
  const slice = models.slice(from, from + MODEL_PAGE);
  const totalPages = Math.max(1, Math.ceil(models.length / MODEL_PAGE));
  const lines = [
    t("🚗 Марка: <b>{0}</b> · стр. {1}/{2} · {3} моделей", esc(brand), page + 1, totalPages, models.length),
    t("Выберите <b>модель</b> кнопкой (класс из классификатора):"),
  ];
  const kb: Btn[][] = [];
  slice.forEach((m, i) => {
    const idx = from + i;
    const label = `${m.model} · ${classLabel(m.default_class)}`;
    kb.push([btn(label.slice(0, 64), `NCM|${idx}`)]);
  });
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `NCML|${page - 1}`));
  if (from + MODEL_PAGE < models.length) nav.push(btn("➡️", `NCML|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([btn(t("↩️ К маркам"), "NCBR")]);
  await send(chat, lines.join("\n"), { inline_keyboard: kb });
}

async function beginVuAfterCar(chat: number, tgId: number, payload: Record<string, unknown>) {
  await setDialog(tgId, "new_vu", payload);
  const cls = payload.car_class ? classLabel(payload.car_class as CarClass) : "—";
  await send(chat,
    t("✅ Авто: <b>{0} {1}</b>\nКласс/тариф: <b>{2}</b>\n\nВведите <b>номер водительского удостоверения</b>:",
      esc(String(payload.car_brand || "")), esc(String(payload.car_model || "")), esc(cls)),
    { remove_keyboard: true });
}

async function handleOtpCodeInput(
  chat: number,
  tgId: number,
  rawCode: string,
  existingPath: boolean,
  staffByPhone: Staff | null,
  p: Park | null,
) {
  // Stuck mid-OTP while kill-switch is on: finish with stored phone (or treat input as phone).
  if (smsAuthDisabled()) {
    const dialog = await getDialog(tgId);
    const stored = String(dialog?.payload?.yandex_phone || "");
    const asPhone = toFleetPhone(rawCode);
    const phone = stored || asPhone;
    if (!phone) {
      return send(chat,
        t("SMS временно отключено. Введите <b>номер телефона Яндекс Про</b> текстом (+7…)."),
        { remove_keyboard: true });
    }
    console.warn("otp step: SMS_AUTH_DISABLED on — completing without verify");
    return completeYandexPhoneAfterOtp(chat, tgId, phone, existingPath, staffByPhone, p);
  }

  const purpose: OtpPurpose = existingPath ? "exist_yandex" : "new_yandex";
  const result = await verifyOtp(sb, tgId, purpose, rawCode);
  if (!result.ok) {
    return send(chat, `❌ ${result.error}`, otpResendKb(purpose));
  }
  return completeYandexPhoneAfterOtp(chat, tgId, result.phone, existingPath, staffByPhone, p);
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

  // админ загружает подписанный договор (документ)
  if (msg.document) {
    const dialogUp = await getDialog(tgId);
    if (dialogUp?.step === "staff_contract_upload") {
      const staffUp = await loadStaff(sb, tgId);
      if (!staffUp) {
        await clearDialog(tgId);
        return send(chat, "Нет доступа сотрудника.");
      }
      const driverId = String(dialogUp.payload.driver_id || "");
      if (!driverId) {
        await clearDialog(tgId);
        return send(chat, "Сессия загрузки сброшена. Откройте договор снова.", staffKeyboard(false));
      }
      const fileId = String(msg.document.file_id || "");
      const fileName = msg.document.file_name ? String(msg.document.file_name) : "signed.pdf";
      const result = await markContractSignedWithFile(sb, driverId, fileId, fileName, tgId);
      if (!result.ok) {
        return send(chat, `❌ ${esc(result.error || "Ошибка")}`, staffKeyboard(true));
      }
      await clearDialog(tgId);
      await send(chat,
        `✅ Договор <b>${esc(result.name || "")}</b> подписан (файл принят).\n` +
        "Отправляю файл водителю…",
        staffKeyboard(true));
      if (result.telegramId) {
        try {
          await notifyDriverSigned(send, sb, driverId);
          const t = await driverT(result.telegramId);
          await tg("sendDocument", {
            chat_id: result.telegramId,
            document: fileId,
            caption: t("📄 Подписанный трудовой договор — {0}", result.name || ""),
          });
        } catch (e) {
          console.error("send signed to driver:", e);
          await send(chat, "⚠️ Файл принят, но не удалось отправить водителю в TG. Перешлите вручную.");
        }
      } else {
        await send(chat, "⚠️ У договора нет telegram_id водителя — перешлите файл вручную.");
      }
      const [text, kb] = await staffContractsPage(sb, "issued", 0);
      await send(chat, text, { inline_keyboard: kb });
      return;
    }
  }

  if (msg.contact) {
    if (msg.contact.user_id !== tgId) {
      await send(chat, t("⛔ Отправьте <b>свой</b> номер кнопкой «📱 Отправить номер телефона»."), PHONE_KB());
      return;
    }
    const phone = String(msg.contact.phone_number || "");
    const staffByPhone = await loadStaff(sb, tgId, phone);
    const p = await park();
    const dialog = await getDialog(tgId);
    const step = dialog?.step || "";

    // Яндекс Про — только ручной ввод + SMS; контакт TG не принимаем
    if (
      step === "new_yandex_phone" || step === "exist_yandex_phone" || step === "exist_wait_phone" ||
      step === "new_otp_code" || step === "exist_otp_code"
    ) {
      return send(chat,
        t("Номер Яндекс Про введите <b>текстом</b> (не кнопкой контакта) — на него придёт SMS-код."),
        { remove_keyboard: true });
    }
    if (step === "new_self_phone") {
      const fleet = toFleetPhone(phone);
      if (!fleet) return send(chat, t("Не понял номер. Введите ещё раз или кнопкой контакта."));
      await setDialog(tgId, "new_yandex_phone", { ...dialog!.payload, selfemployed_phone: fleet });
      return askYandexPhone(chat);
    }

    if (staffByPhone) {
      await clearDialog(tgId);
      await send(chat, "✅ Вход сотрудника по телефону из whitelist.", staffKeyboard(false));
      return openStaffHome(chat, staffByPhone, false);
    }
    if (needsLanguageChoice(await readLanguage(sb, tgId), !!(await linkedDriver(tgId)), false)) {
      await offerLanguage(chat, tgId, { ...(dialog?.payload || {}) }, dialog?.step || "start");
      return;
    }
    await send(chat,
      t("Сначала выберите режим на экране /start:\n«🆕 Новый водитель» или «✅ Уже работаю»."),
      { remove_keyboard: true });
    const [text, kb] = pathChoiceText(t("Водитель"));
    await send(chat, text, { inline_keyboard: kb });
    return;
  }

  const linked = await linkedDriver(tgId);
  // staff по TG или по телефону привязанного водителя (owner +996… и т.п.)
  let staff = await loadStaff(sb, tgId, linked?.link.phone || linked?.driver.phone);
  let dialog = await getDialog(tgId);
  if (
    dialog &&
    (dialog.step === "dispatch_compose" || dialog.step === "staff_msg_compose") &&
    Number(dialog.payload?.album_until || 0) > 0 &&
    !dispatchAlbumStillOpen(dialog)
  ) {
    await clearDialog(tgId);
    dialog = null;
  }

  const menuText = canonicalMenu(String(msg.text || ""));
  const isStart = msg.text === "/start" || String(msg.text || "").startsWith("/start ");
  // Language change is one tap and must not drop the open dialog, including dispatch compose.
  if (menuText === BTN_LANGUAGE) {
    await send(chat, languagePrompt, languageKeyboard());
    return;
  }
  if (!isStart && needsLanguageChoice(await readLanguage(sb, tgId), !!linked, !!(staff && !linked))) {
    const payload = { ...(dialog?.payload || {}) };
    const resume = dialog?.step && dialog.step !== "await_language"
      ? dialog.step
      : String(payload.resume_step || "start");
    if (dialog?.step !== "await_language") await offerLanguage(chat, tgId, payload, resume);
    else await send(chat, languagePrompt, languageKeyboard());
    return;
  }

  // --- переписка: cancel / compose / кнопка ---
  if (msg.text === "/cancel" && dialog?.step && (
    dialog.step === "dispatch_compose" || dialog.step === "staff_msg_compose"
  )) {
    await clearDialog(tgId);
    return send(chat, t("Ок, отменил."), linked ? driverKb(!!staff) : (staff ? staffKeyboard(false) : undefined));
  }
  if (dialog?.step === "dispatch_compose" && dispatchMediaFromMessage(msg)) {
    return acceptDriverDispatchPhoto(chat, tgId, msg, linked?.driver.id || null);
  }
  if (dialog?.step === "dispatch_compose" && unsupportedDispatchMedia(msg)) {
    return send(chat, t("В чат диспетчера можно отправить текст или фото. Отмена: /cancel."));
  }
  if (dialog?.step === "dispatch_compose" && msg.text && !msg.text.startsWith("/")) {
    // Кнопки меню не должны уходить диспетчеру, пока открыт чат.
    if (isDriverMenuButton(String(msg.text)) && menuText !== BTN_LANGUAGE) {
      await clearDialog(tgId);
    } else if (menuText !== BTN_LANGUAGE) {
      return acceptDriverDispatchText(chat, tgId, String(msg.text), linked?.driver.id || null);
    }
  }
  if (staff && dialog?.step === "staff_msg_compose" && dispatchMediaFromMessage(msg)) {
    return acceptStaffComposePhoto(chat, tgId, staff, dialog.payload || {}, msg);
  }
  if (staff && dialog?.step === "staff_msg_compose" && unsupportedDispatchMedia(msg)) {
    return send(chat, "Водителю можно отправить текст или фото. Отмена: /cancel.");
  }
  if (staff && dialog?.step === "staff_msg_compose" && msg.text && !msg.text.startsWith("/")) {
    return acceptStaffComposeText(chat, tgId, staff, dialog.payload || {}, String(msg.text));
  }
  if (menuText === BTN_DISPATCH || msg.text === "/dispatch") {
    return beginDriverDispatchCompose(chat, tgId);
  }

  if (isStart) {
    const startArg = String(msg.text || "").replace(/^\/start(?:@\w+)?\s*/i, "").trim();
    const refPayload = startArg ? await referralFromStartArg(startArg) : {};
    if (staff && !linked) {
      await clearDialog(tgId);
      return openStaffHome(chat, staff, false);
    }
    if (needsLanguageChoice(await readLanguage(sb, tgId), !!linked, false)) {
      await offerLanguage(chat, tgId, refPayload, "start");
      return;
    }
    await clearDialog(tgId);
    if (Object.keys(refPayload).length) {
      await setDialog(tgId, "path_choice", refPayload);
    }
    if (linked) {
      const p = await park();
      if (!p) return send(chat, t("Парк временно недоступен."), driverKb(!!staff));
      const d = await refresh(p, linked.driver);
      const greet = staff
        ? t("Главное меню 👇\nДоступны кабинет водителя и кнопка <b>🛠 Админ</b>.")
        : t("Главное меню бота «Интерсити 2» 👇");
      await send(chat, greet, driverKb(!!staff));
      const [text, kb] = await cabinet(p, d, linked.link);
      await send(chat, text, { inline_keyboard: kb });
      return;
    }
    return showUnlinkedEntry(chat, refPayload);
  }

  // --- уже работаю: телефон Яндекс Про текстом + OTP ---
  if (dialog?.step === "exist_yandex_phone" && msg.text && !msg.text.startsWith("/")) {
    const p = await park();
    return handleYandexPhoneInput(chat, tgId, String(msg.text), true, staff, p);
  }
  if (dialog?.step === "exist_otp_code" && msg.text && !msg.text.startsWith("/")) {
    const p = await park();
    return handleOtpCodeInput(chat, tgId, String(msg.text), true, staff, p);
  }

  // --- онбординг нового водителя ---
  if (dialog?.step?.startsWith("new_") && msg.text && !msg.text.startsWith("/")) {
    const p = await park();
    if (!p) return send(chat, t("Парк недоступен."));
    const payload = { ...dialog.payload };
    if (dialog.step === "new_fio") {
      payload.full_name = String(msg.text).trim();
      if (payload.full_name.split(/\s+/).length < 2) {
        return send(chat, t("Нужны минимум фамилия и имя. Введите ФИО полностью:"));
      }
      await setDialog(tgId, "new_invite_code", payload);
      const view = inviteStepView(payload);
      return send(chat, view.text, { inline_keyboard: view.keyboard });
    }
    if (dialog.step === "new_invite_code") {
      const accepted = await acceptTypedInviteCode(sb, tgId, String(msg.text), payload);
      if (!accepted.ok) {
        await setDialog(tgId, "new_invite_code", accepted.payload);
        return send(chat, accepted.message, { inline_keyboard: accepted.keyboard });
      }
      await setDialog(tgId, "new_city", accepted.payload);
      await send(chat, accepted.message);
      return askCity(chat);
    }
    if (dialog.step === "new_self_phone") {
      const fleet = toFleetPhone(String(msg.text));
      if (!fleet) return send(chat, t("Введите телефон для «Мой налог», например <code>+79991234567</code>."));
      payload.selfemployed_phone = fleet;
      await setDialog(tgId, "new_yandex_phone", payload);
      return askYandexPhone(chat);
    }
    if (dialog.step === "new_ie_address") {
      payload.id_doc_address = String(msg.text).trim();
      if (payload.id_doc_address.length < 5) return send(chat, t("Укажите адрес регистрации ИП полностью:"));
      const tax = String(payload.tax_system || "");
      if (tax === "USN" || tax === "USNP") {
        await setDialog(tgId, "new_ie_vat", payload);
        return send(chat, t("Работаете с НДС?"), {
          inline_keyboard: [[btn(t("Да, с НДС"), "NVAT|1"), btn(t("Без НДС"), "NVAT|0")]],
        });
      }
      await setDialog(tgId, "new_yandex_phone", payload);
      return askYandexPhone(chat);
    }
    if (dialog.step === "new_yandex_phone") {
      return handleYandexPhoneInput(chat, tgId, String(msg.text), false, staff, p);
    }
    if (dialog.step === "new_otp_code") {
      return handleOtpCodeInput(chat, tgId, String(msg.text), false, staff, p);
    }
    if (dialog.step === "new_car_letter") {
      await send(chat, t("Выберите букву марки <b>кнопкой</b> ниже (ввод текстом отключён)."));
      await setDialog(tgId, "new_car_letter", payload);
      return askCarLetter(chat);
    }
    if (dialog.step === "new_car_brand") {
      const letter = String(payload.car_letter || "A");
      await send(chat, t("Выберите марку <b>кнопкой</b> из списка (текст не принимается)."));
      await setDialog(tgId, "new_car_brand", payload);
      return askCarBrand(chat, letter, Number(payload.brand_page) || 0);
    }
    if (dialog.step === "new_car_model") {
      const brand = String(payload.car_brand || "");
      if (!brand) {
        await setDialog(tgId, "new_car_letter", payload);
        return askCarLetter(chat);
      }
      await send(chat, t("Выберите модель <b>кнопкой</b> из списка (текст не принимается)."));
      await setDialog(tgId, "new_car_model", payload);
      return askCarModel(chat, brand, Number(payload.model_page) || 0);
    }
    if (dialog.step === "new_vu") {
      payload.license_number = String(msg.text).trim();
      if (String(payload.license_number).replace(/\s/g, "").length < 5) {
        return send(chat, t("Слишком короткий номер ВУ. Введите ещё раз:"));
      }
      await setDialog(tgId, "new_vu_country", payload);
      return send(chat, t("Страна выдачи ВУ:"), {
        inline_keyboard: [[
          btn("🇰🇬 KGZ", "NVC|kgz"),
          btn("🇷🇺 RUS", "NVC|rus"),
          btn("🇺🇿 UZB", "NVC|uzb"),
        ], [btn("🇰🇿 KAZ", "NVC|kaz"), btn("🇹🇯 TJK", "NVC|tjk")]],
      });
    }
    if (dialog.step === "new_vu_issue") {
      const iso = parseRuDate(String(msg.text));
      if (!iso) return send(chat, t("Дата выдачи ВУ в формате <b>ДД.ММ.ГГГГ</b>:"));
      payload.license_issue = iso;
      await setDialog(tgId, "new_vu_expiry", payload);
      return send(chat, t("Срок действия ВУ <b>ДД.ММ.ГГГГ</b>:"));
    }
    if (dialog.step === "new_vu_expiry") {
      const iso = parseRuDate(String(msg.text));
      if (!iso) return send(chat, t("Срок действия ВУ в формате <b>ДД.ММ.ГГГГ</b>:"));
      payload.license_expiry = iso;
      const emp = String(payload.employment_type || "park_employee") as EmploymentType;
      const yandexPhone = String(payload.yandex_phone || "");
      // одна активная заявка на telegram
      try {
        await retireReplacedDriverReferrals(sb, tgId);
      } catch (e) {
        console.error("driver referral replace:", e);
      }
      await sb.from("i2_park_applications")
        .update({ status: "rejected", reject_reason: "заменена новой заявкой", reviewed_at: new Date().toISOString() })
        .eq("telegram_id", tgId).eq("status", "pending");
      const city = (payload.city === "msk" || payload.city === "other" || payload.city === "spb")
        ? payload.city
        : "spb";
      const parkPercent = Number(payload.park_percent) || NEW_DRIVER_PARK_PERCENT;
      const carBrand = payload.car_brand ? String(payload.car_brand) : null;
      const carModel = payload.car_model ? String(payload.car_model) : null;
      const carClass = payload.car_class && CAR_CLASSES.includes(payload.car_class as CarClass)
        ? String(payload.car_class)
        : null;
      const ref = referralFromPayload(payload);
      const { data: app, error } = await sb.from("i2_park_applications").insert({
        telegram_id: tgId,
        status: "pending",
        full_name: String(payload.full_name || ""),
        yandex_phone: yandexPhone,
        employment_type: emp,
        selfemployed_phone: payload.selfemployed_phone ? String(payload.selfemployed_phone) : null,
        tax_system: payload.tax_system ? String(payload.tax_system) : null,
        id_doc_address: payload.id_doc_address ? String(payload.id_doc_address) : null,
        value_added_tax: typeof payload.value_added_tax === "boolean" ? payload.value_added_tax : null,
        license_number: String(payload.license_number || ""),
        license_country: String(payload.license_country || "kgz"),
        license_issue: String(payload.license_issue || ""),
        license_expiry: iso,
        city,
        park_percent: parkPercent,
        car_brand: carBrand,
        car_model: carModel,
        car_class: carClass,
        referrer_staff_id: ref.referrer_staff_id,
        referral_code_used: ref.referral_code_used,
        start_payload: ref.start_payload,
        referrer_driver_id: payload.invite_driver_id ? String(payload.invite_driver_id) : null,
        invite_code_used: payload.invite_code ? String(payload.invite_code) : null,
        payload,
      }).select("id").single();
      if (error || !app) {
        console.error("app insert:", error);
        await setDialog(tgId, "new_vu_expiry", payload);
        return send(chat, t("❌ Не удалось сохранить заявку. Попробуйте ещё раз или /start."));
      }
      if (payload.invite_code) {
        try {
          await createDriverReferral(sb, {
            inviteeTelegramId: tgId,
            inviteeName: String(payload.full_name || ""),
            inviteePhone: yandexPhone,
            inviteeLicense: String(payload.license_number || ""),
            inviteeDriverId: null,
            applicationId: String(app.id),
            code: String(payload.invite_code),
            source: payload.invite_code_source === "link" ? "link" : "manual",
            staffReferrer: !!ref.referrer_staff_id,
            alreadyInPark: false,
            lookupLicense: (id) => fleetDriverLicense(p, id),
          }, notifyDriverReferral);
        } catch (e) {
          console.error("driver referral create:", e);
        }
      }
      await clearDialog(tgId);
      await notifyStaffNewApplication(
        app.id, String(payload.full_name || ""), yandexPhone, emp, city, parkPercent,
        carBrand, carModel, carClass,
      );
      const carLine = carBrand || carModel
        ? "\n" + t("Авто: <b>{0}</b>", esc([carBrand, carModel].filter(Boolean).join(" "))) +
          (carClass ? ` · ${esc(formatCatalogClass(carClass as CarClass))}` : "")
        : "";
      return send(chat,
        t("✅ <b>Заявка отправлена</b> сотрудникам парка.") + carLine + "\n\n" +
        t("Когда админ или сотрудник подтвердит — вас добавят в «Интерсити 2» и откроется кабинет.") + "\n" +
        t("Пока ждёте, можно написать /start."),
        { remove_keyboard: true });
    }
  }

  if (!linked && !staff) {
    if (dialog?.step?.startsWith("new_") || dialog?.step?.startsWith("exist_")) {
      if (dialog.step === "new_fio") return beginNewDriver(chat, tgId);
      if (dialog.step === "new_invite_code") {
        const view = inviteStepView(dialog.payload || {});
        return send(chat, view.text, { inline_keyboard: view.keyboard });
      }
      if (dialog.step === "exist_yandex_phone" || dialog.step === "exist_wait_phone") {
        return beginExistingDriver(chat, tgId);
      }
      if (dialog.step === "exist_otp_code" || dialog.step === "new_otp_code") {
        return send(chat, t("Введите 4-значный код из SMS или нажмите «Отправить код ещё раз»."),
          otpResendKb(dialog.step.startsWith("exist") ? "exist_yandex" : "new_yandex"));
      }
      return send(chat, t("Продолжите ввод или нажмите /start."));
    }
    return askPhone(chat);
  }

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
  if (staff && dialog?.step?.startsWith("staff_price|") && msg.text && !msg.text.startsWith("/")) {
    const carClass = dialog.step.slice("staff_price|".length) as CarClass;
    const raw = String(msg.text).replace(/\s/g, "").replace(",", ".");
    const price = Number(raw);
    await clearDialog(tgId);
    if (!CAR_CLASSES.includes(carClass)) {
      await send(chat, "❌ Неизвестный класс.", staffKeyboard(!!linked));
      return;
    }
    const result = await setClassPrice(sb, carClass, price, tgId);
    if (!result.ok) {
      await send(chat, `❌ ${esc(result.error)}`, staffKeyboard(!!linked));
      return;
    }
    await send(chat,
      `✅ Цена для «${CAR_CLASS_LABEL[carClass]}»: <b>${money(price)}</b>`,
      staffKeyboard(!!linked));
    const [text, kb] = await staffPricesPage(sb);
    await send(chat, text, { inline_keyboard: kb });
    return;
  }
  if (staff && dialog?.step === "staff_bulk_amount" && msg.text && !msg.text.startsWith("/")) {
    const pOk = await park();
    if (!pOk) {
      await clearDialog(tgId);
      return send(chat, "Парк недоступен.", staffKeyboard(!!linked));
    }
    const parkPercent = Number(dialog.payload.park_percent);
    if (!PARK_PERCENTS.includes(parkPercent as typeof PARK_PERCENTS[number])) {
      await clearDialog(tgId);
      return send(chat,
        "Сначала выберите процент условий (3 / 4 / 6 / 8).",
        staffKeyboard(!!linked));
    }
    const raw = String(msg.text).replace(/\s/g, "").replace(",", ".");
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      return send(chat, "Введите сумму числом, например <b>500</b> (от 0.01 до 1 000 000 ₽):");
    }
    const total = await countChargeableDrivers(pOk.id, parkPercent);
    await setDialog(tgId, "staff_bulk_confirm", { amount, park_percent: parkPercent });
    return send(chat,
      `💸 <b>Подтверждение разового списания</b>\n\n` +
      `Фильтр условий: <b>${parkPercent}%</b>\n` +
      `Сумма с каждого: <b>${money(amount)}</b>\n` +
      `К списанию: <b>${total}</b> (не уволены, park_percent=${parkPercent})\n` +
      `Итого ориентир: <b>${money(amount * total)}</b>\n` +
      `Категория Fleet: <code>partner_service_manual</code>\n\n` +
      (total === 0
        ? "⚠️ Никого с таким % в CRM. Сначала «🔄 Синк водителей».\n\n"
        : "") +
      `Списать сейчас?`,
      {
        inline_keyboard: [
          total
            ? [btn(`✅ Списать ${money(amount)} × ${total}`, "SBY"), btn("❌ Отмена", "SBN")]
            : [btn("❌ Отмена", "SBN")],
        ],
      });
  }
  if (
    linked &&
    (dialog?.step === "shift_car_search" || dialog?.step === "add_car_plate") &&
    msg.text && !msg.text.startsWith("/")
  ) {
    const pOk = await park();
    if (!pOk) {
      await clearDialog(tgId);
      return send(chat, t("Парк недоступен."), driverKb(!!staff));
    }
    const plate = normalizePlate(String(msg.text).trim());
    const forAdd = dialog!.step === "add_car_plate";
    const purpose: "add" | "shift" = forAdd ? "add" : "shift";
    if (plate.length < 3) {
      return send(chat, t("Госномер слишком короткий. Пример: <code>А123ВС777</code>"), driverKb(!!staff));
    }
    try {
      const cars = await findCarsByPlate(pOk, plate);
      if (!cars.length) {
        await setDialog(tgId, "add_car_create", {
          plate,
          purpose,
          ...(purpose === "shift"
            ? { city: parseCityCode(String(dialog!.payload?.city || linked.driver.city || "spb")) }
            : {}),
        });
        return send(chat,
          t("По «{0}» в парке ничего не найдено.", esc(plate)) + "\n\n" +
          t("Можно <b>завести новое авто</b> в Яндекс Про — бот спросит марку, год, цвет, VIN, СТС, КПП и топливо, создаст машину, привяжет к вам и назначит класс из каталога."),
          { inline_keyboard: plateNotFoundKb(plate, purpose) });
      }
      await clearDialog(tgId);
      const [text, kb] = await plateSearchResultsKb(
        plate,
        cars,
        forAdd ? "AC" : "BC",
        forAdd ? "CA" : "BS",
        forAdd ? "R" : "B",
      );
      return send(chat, text, { inline_keyboard: kb });
    } catch (e) {
      console.error("car search:", e);
      return send(chat, t("❌ Поиск не удался. Попробуйте ещё раз."), driverKb(!!staff));
    }
  }
  if (
    linked &&
    (dialog?.step === "add_car_year" || dialog?.step === "add_car_vin" || dialog?.step === "add_car_sts") &&
    msg.text && !msg.text.startsWith("/")
  ) {
    const payload = { ...(dialog!.payload || {}) };
    if (dialog!.step === "add_car_year") {
      const year = parseCarYear(String(msg.text));
      if (!year) {
        return send(chat, t("Введите <b>год выпуска</b> числом, например <code>2018</code> (1985–текущий+1):"));
      }
      payload.year = year;
      // класс с учётом года из каталога
      if (payload.car_brand && payload.car_model) {
        const models = listModelsForBrand(String(payload.car_brand));
        const want = normalizeCarToken(String(payload.car_model));
        const row = models.find((m) => m.model === payload.car_model) ||
          models.find((m) => normalizeCarToken(m.model) === want);
        if (row) payload.car_class = classForYear(row, year);
      }
      await setDialog(tgId, "add_car_color", payload);
      return askCreateCarColor(chat);
    }
    if (dialog!.step === "add_car_vin") {
      const vin = normalizeVin(String(msg.text));
      if (!isValidVin(vin)) {
        return send(chat,
          t("VIN: 11–17 символов (латиница/цифры, без I/O/Q). Пример: <code>XW8ZZZ61ZHG012345</code>"));
      }
      payload.vin = vin;
      await setDialog(tgId, "add_car_sts", payload);
      return send(chat,
        t("📄 Введите номер <b>СТС</b> (свидетельство о регистрации, без пробелов), например <code>77АА123456</code>:"));
    }
    // add_car_sts
    const sts = normalizeSts(String(msg.text));
    if (!isValidSts(sts)) {
      return send(chat, t("СТС: 8–15 символов (серия и номер без пробелов). Попробуйте ещё раз:"));
    }
    payload.sts = sts;
    await setDialog(tgId, "add_car_transmission", payload);
    return askCreateCarTransmission(chat);
  }
  if (staff && dialog?.step === "staff_driver_search" && msg.text && !msg.text.startsWith("/")) {
    const pOk = await park();
    if (!pOk) {
      await clearDialog(tgId);
      return send(chat, "Парк недоступен.", staffKeyboard(!!linked));
    }
    await clearDialog(tgId);
    const [text, kb] = await staffDriverSearch(sb, pOk.id, String(msg.text));
    return send(chat, text, { inline_keyboard: kb });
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
    if (menuText === BTN_LOGOUT) {
      await clearDialog(tgId);
      await send(chat, "👋 Вы вышли из меню сотрудника. Напишите /start, чтобы снова войти.", { remove_keyboard: true });
      return;
    }
    return openStaffHome(chat, staff!, false);
  }

  const { link, driver: d0 } = linked;
  const p = await park();
  if (!p) return send(chat, t("Парк временно недоступен."));
  const parkOk = p;
  let d = d0;
  staff = staff || await loadStaff(sb, tgId);

  if (dialog?.step?.startsWith("f") && msg.text && !msg.text.startsWith("/")) {
    const idx = Number(dialog.step.slice(1));
    const step = FIELD_STEPS[idx];
    if (!step) {
      await clearDialog(tgId);
      return send(chat, t("Сессия регистрации сброшена. Нажмите «{0}».", t(BTN_CONTRACT)), driverKb(!!staff));
    }
    let value = String(msg.text).trim();
    if (step.key.endsWith("_date") || step.key.includes("issued") || step.key.includes("expires") || step.key === "birth_date") {
      const iso = parseRuDate(value);
      if (!iso) {
        await send(chat, t("Не понял дату. Введите в формате <b>ДД.ММ.ГГГГ</b>."));
        return;
      }
      value = iso;
    }
    const payload = { ...dialog.payload, [step.key]: value };
    const next = idx + 1;
    if (next < FIELD_STEPS.length) {
      await setDialog(tgId, `f${next}`, payload);
      await send(chat, t("✅ Сохранил.\n\n{0}", FIELD_STEPS[next].prompt()));
      return;
    }
    await setDialog(tgId, "confirm", payload);
    const dates = defaultContractDates();
    await send(chat,
      t("Проверьте данные:\n\nФИО: <b>{0}</b>\nГражданство: {1}\nДата рождения: {2}\nПаспорт: {3}\nИНН: {4} · СНИЛС: {5}\nАдрес: {6}\nСрок договора: {7} — {8}\nРаботодатель: ООО «АВТОСИЛА» · оклад 40 000 ₽",
        esc(payload.full_name), esc(payload.citizenship), esc(payload.birth_date), esc(payload.passport_number),
        esc(payload.inn), esc(payload.snils), esc(payload.address),
        esc(payload.contract_start || dates.contract_start), esc(payload.contract_end || dates.contract_end)),
      { inline_keyboard: [[btn(t("✅ Сформировать договор"), "COK"), btn(t("❌ Заново"), "C")]] });
    return;
  }

  if (menuText === BTN_LOGOUT) {
    await sb.from("i2_telegram").delete().eq("telegram_id", tgId);
    await clearDialog(tgId);
    await send(chat, t("👋 Вы вышли."), { remove_keyboard: true });
    return askPhone(chat);
  }

  if (!link.path) {
    await send(chat, t("Главное меню бота «Интерсити 2» 👇"), driverKb(!!staff));
    const [text, kb] = pathChoiceText(d.first_name || fullName(d));
    await send(chat, text, { inline_keyboard: kb });
    return;
  }

  if (menuText === BTN_CONTRACT || msg.text === "/contract") {
    return startContract(chat, tgId, d);
  }
  if (menuText === BTN_VPN || msg.text === "/vpn") {
    return askVpnPaymentConfirm(chat, parkOk, d, link);
  }
  // любая кнопка reply-меню / неизвестный текст → кабинет + постоянная reply-клава
  await send(chat,
    menuText === BTN_DRIVER || menuText === BTN_CABINET
      ? t("Кабинет водителя 👇")
      : t("Главное меню бота «Интерсити 2» 👇"),
    driverKb(!!staff));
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
  if (data.startsWith("SM|")) {
    const section = data.slice(3) as StaffSection;
    if (!["q", "d", "f", "s", "t"].includes(section)) {
      return answer(cq.id, "Неизвестный раздел", true);
    }
    await answer(cq.id);
    const [text, kb] = await staffSection(sb, p.id, staff, section);
    return edit(chat, msgId, text, kb);
  }
  // --- переписка (TP-94) ---
  if (data.startsWith("SMG|")) {
    await answer(cq.id);
    const page = Number(data.split("|")[1] || 0);
    const [text, kb] = await staffMessagesPage(sb, page);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SMI|")) {
    await answer(cq.id);
    const messageId = data.slice(4);
    const [text, kb] = await staffMessageCard(sb, messageId);
    await edit(chat, msgId, text, kb);
    const opened = await getMessage(sb, messageId);
    if (opened?.thread_key) await sendThreadPhotosToStaff(chat, opened.thread_key);
    return;
  }
  if (data.startsWith("SMT|")) {
    await answer(cq.id);
    const driverId = data.slice(4);
    const [text, kb] = await staffDriverThreadCard(sb, driverId);
    await edit(chat, msgId, text, kb);
    const link = await resolveDriverTelegram(sb, driverId);
    await sendDriverPhotosToStaff(chat, driverId, link?.telegram_id ?? null);
    return;
  }
  if (data.startsWith("SMP|")) {
    const photoRow = await getMessage(sb, data.slice(4));
    if (!photoRow?.telegram_file_id) return answer(cq.id, "Фото не найдено", true);
    await answer(cq.id);
    const who = photoRow.direction === "in" ? "водителя" : "диспетчера";
    await sendDispatchMediaToChat(
      chat,
      photoRow.telegram_file_id,
      photoRow.media_type,
      `📷 Фото ${who}: ${esc(clipBody(photoRow.body, 180))}`,
    );
    return;
  }
  if (data.startsWith("MSR|")) {
    const msgRow = await getMessage(sb, data.slice(4));
    if (!msgRow) return answer(cq.id, "Сообщение не найдено", true);
    await answer(cq.id);
    await setDialog(cq.from.id, "staff_msg_compose", {
      target_tg: msgRow.driver_telegram_id,
      driver_id: msgRow.driver_id,
      application_id: msgRow.application_id,
      reply_to_id: msgRow.id,
      thread_key: msgRow.thread_key,
    });
    return send(chat, composePromptStaff(`TG ${msgRow.driver_telegram_id}`));
  }
  if (data.startsWith("MSA|")) {
    const appId = data.slice(4);
    const target = await resolveApplicationTarget(sb, appId);
    if (!target) return answer(cq.id, "Заявка не найдена", true);
    await answer(cq.id);
    await setDialog(cq.from.id, "staff_msg_compose", {
      target_tg: target.telegram_id,
      driver_id: target.driver_id,
      application_id: appId,
      thread_key: threadKeyForApplication(appId),
    });
    return send(chat, composePromptStaff(`${target.full_name} · заявка`));
  }
  if (data.startsWith("MSD|")) {
    const driverId = data.slice(4);
    const tgLink = await resolveDriverTelegram(sb, driverId);
    if (!tgLink) return answer(cq.id, "У водителя нет привязки Telegram", true);
    await answer(cq.id);
    await setDialog(cq.from.id, "staff_msg_compose", {
      target_tg: tgLink.telegram_id,
      driver_id: driverId,
      thread_key: threadKeyForDriverTg(tgLink.telegram_id),
    });
    return send(chat, composePromptStaff(`TG ${tgLink.telegram_id}`));
  }
  // --- согласования (TP-108) ---
  if (data.startsWith("SAP|")) {
    await answer(cq.id);
    const page = Number(data.split("|")[1] || 0);
    const [text, kb] = await staffApprovalsPage(sb, page);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SAPI|")) {
    await answer(cq.id);
    const [text, kb] = await staffApprovalCard(sb, data.slice(5));
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SAPC|")) {
    const approvalId = data.slice(5);
    const pending = await getApproval(sb, approvalId);
    if (!pending || pending.status !== "pending") {
      return answer(cq.id, "Запрос уже обработан", true);
    }
    await answer(cq.id, "Подтверждаю…");
    const msgRow = await getMessage(sb, pending.message_id);
    const kinds = pending.kinds as ApprovalKind[];
    const bodyForKind = msgRow?.body || pending.body_preview || "";
    const cashRequest = isCashPaymentRequest(bodyForKind);
    let shiftExec = {
      shiftEnded: false,
      shiftAlreadyOff: false,
      shiftError: null as string | null,
    };
    let cashExec = {
      cashlessSet: false,
      cashlessError: null as string | null,
      cashRequest,
    };
    if (kinds.includes("shift_off")) {
      shiftExec = await executeApprovedShiftOff(p, pending.driver_id);
    }
    // TP-136: cash/payment-method → Edge sets Fleet card-only on ✅ (no silent pre-Confirm ops).
    if (kinds.includes("pricing") && cashRequest) {
      cashExec = { ...cashExec, ...(await executeApprovedCashless(p, pending.driver_id)) };
    }
    const decided = await decideApproval(sb, approvalId, {
      status: "confirmed",
      staffId: staff.id,
      telegramId: cq.from.id,
      note: "confirmed via staff TG",
      executionResult: {
        kinds,
        shift: shiftExec,
        cashless: cashExec,
        decided_at: new Date().toISOString(),
      },
    });
    if (!decided) {
      return answer(cq.id, "Уже обработан другим", true);
    }
    const driverText = driverConfirmText(kinds, { ...shiftExec, ...cashExec });
    try {
      await sendStaffDecisionToDriver({
        messageId: pending.message_id,
        threadKey: pending.thread_key,
        driverTelegramId: pending.driver_telegram_id,
        driverId: pending.driver_id,
        applicationId: pending.application_id,
        driverTgMessageId: msgRow?.driver_tg_message_id ?? null,
        text: driverText,
        staff,
        staffTelegramId: Number(cq.from.id),
        byLabel: staff.note || staff.phone || `staff:${staff.id}`,
      });
    } catch (e) {
      console.error("approval confirm driver reply:", e);
    }
    // TP-109: wake Automation after ✅ only when pricing/class/money still needs agent.
    // shift_off / contact / cash-only Edge уже закрыл текстом (+ ops на Confirm).
    if (shouldWakeAgentAfterConfirm(kinds, bodyForKind)) {
      try {
        const who = await messagePartyLabel({
          driver_telegram_id: pending.driver_telegram_id,
          driver_id: pending.driver_id,
          application_id: pending.application_id,
        });
        await notifyApprovalConfirmedWebhook(
          sb,
          decided,
          who,
          msgRow?.body || pending.body_preview,
        );
      } catch (e) {
        console.error("approval confirmed webhook:", e);
      }
    }
    const [text, kb] = await staffApprovalCard(sb, approvalId);
    return edit(chat, msgId, `✅ <b>Подтверждено</b>\n\n${text}`, kb);
  }
  if (data.startsWith("SAPR|")) {
    const approvalId = data.slice(5);
    const pending = await getApproval(sb, approvalId);
    if (!pending || pending.status !== "pending") {
      return answer(cq.id, "Запрос уже обработан", true);
    }
    const decided = await decideApproval(sb, approvalId, {
      status: "rejected",
      staffId: staff.id,
      telegramId: cq.from.id,
      note: "rejected via staff TG",
    });
    if (!decided) {
      return answer(cq.id, "Уже обработан другим", true);
    }
    await answer(cq.id, "Отклонено");
    const msgRow = await getMessage(sb, pending.message_id);
    try {
      await sendStaffDecisionToDriver({
        messageId: pending.message_id,
        threadKey: pending.thread_key,
        driverTelegramId: pending.driver_telegram_id,
        driverId: pending.driver_id,
        applicationId: pending.application_id,
        driverTgMessageId: msgRow?.driver_tg_message_id ?? null,
        text: APPROVAL_REJECT_DRIVER_TEXT,
        staff,
        staffTelegramId: Number(cq.from.id),
        byLabel: staff.note || staff.phone || `staff:${staff.id}`,
      });
    } catch (e) {
      console.error("approval reject driver reply:", e);
    }
    const [text, kb] = await staffApprovalCard(sb, approvalId);
    return edit(chat, msgId, `❌ <b>Отклонено</b>\n\n${text}`, kb);
  }
  if (data.startsWith("SA|")) {
    await answer(cq.id);
    const page = Number(data.split("|")[1] || 0);
    const [text, kb] = await staffAppsPage(sb, page);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SAI|")) {
    await answer(cq.id);
    const [text, kb] = await staffAppCard(sb, data.slice(4));
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SAA|")) {
    const appId = data.slice(4);
    const { data: app } = await sb.from("i2_park_applications").select("*").eq("id", appId).maybeSingle();
    if (!app || app.status !== "pending") {
      return answer(cq.id, "Заявка уже обработана", true);
    }
    await answer(cq.id, "Добавляю в парк…");
    try {
      const city = (app.city === "msk" || app.city === "other" || app.city === "spb")
        ? app.city
        : "spb";
      // Все новые водители — 3% (смена потом поднимает до 6%).
      const parkPercent = NEW_DRIVER_PARK_PERCENT;
      const createInput = {
        phone: String(app.yandex_phone),
        fullName: String(app.full_name),
        licenseNumber: String(app.license_number),
        licenseCountry: String(app.license_country || "kgz"),
        licenseIssue: String(app.license_issue).slice(0, 10),
        licenseExpiry: String(app.license_expiry).slice(0, 10),
        telegramId: Number(app.telegram_id),
        employmentType: app.employment_type as EmploymentType,
        selfemployedPhone: app.selfemployed_phone ? String(app.selfemployed_phone) : undefined,
        taxSystem: app.tax_system as TaxSystem | undefined,
        idDocAddress: app.id_doc_address ? String(app.id_doc_address) : undefined,
        valueAddedTax: typeof app.value_added_tax === "boolean" ? app.value_added_tax : undefined,
        city,
        parkPercent,
        carBrand: app.car_brand ? String(app.car_brand) : undefined,
        carModel: app.car_model ? String(app.car_model) : undefined,
        carClass: app.car_class ? String(app.car_class) : undefined,
        carClassSource: (app.car_class ? "catalog" : undefined) as "catalog" | undefined,
      };
      let driverId = "";
      let linkNote = "";
      let linkedExistingNotFired = false;
      try {
        ({ driverId } = await createDriverInPark(sb, p, createInput));
      } catch (createErr) {
        const errText = String(createErr);
        const emp = createInput.employmentType;
        // СМЗ без регистрации в «Мой налог» / адрес — fallback на штатного.
        const seFallback = emp === "selfemployed" &&
          /missing_required_field_address|taxpayer_unregistred|taxpayer_unregistered/i.test(errText);
        if (seFallback) {
          console.warn("approve SE→park_employee fallback:", errText.slice(0, 200));
          ({ driverId } = await createDriverInPark(sb, p, {
            ...createInput,
            employmentType: "park_employee",
            selfemployedPhone: undefined,
          }));
          linkNote = " (СМЗ недоступен → штатный)";
        } else if (/duplicate_driver_license/i.test(errText)) {
          const existing = await findInFleetByLicense(p, createInput.licenseNumber);
          if (!existing?.driverId) throw createErr;
          driverId = existing.driverId;
          await upsertCrmDriverFromFleet(sb, p, driverId, {
            fullName: createInput.fullName,
            phone: createInput.phone,
            city,
            parkPercent,
            carBrand: createInput.carBrand || null,
            carModel: createInput.carModel || null,
            carClass: createInput.carClass || null,
          });
          linkNote = " (уже был в Fleet → привязали)";
          linkedExistingNotFired = existing.workStatus !== "fired";
          console.warn("approve link existing by license:", driverId, existing.workStatus);
        } else {
          throw createErr;
        }
      }
      await sb.from("i2_park_applications").update({
        status: "approved",
        driver_id: driverId,
        reviewed_by_telegram_id: cq.from.id,
        reviewed_at: new Date().toISOString(),
      }).eq("id", appId);
      await finishParkAddAndOpenCabinet(
        Number(app.telegram_id),
        Number(app.telegram_id),
        p,
        driverId,
        String(app.yandex_phone),
      );

      // Плата 3000 ₽ только для новых (этот флоу = path=new). Existing сюда не попадает.
      const { data: dRow } = await sb.from("drivers").select("*").eq("id", driverId).maybeSingle();
      let feeLine = "";
      if (dRow) {
        const fee = await chargeConnectFeeAndMaybeBonus(p, {
          ...(dRow as Driver),
          balance: Number(dRow.balance || 0),
        }, {
          id: appId,
          referrer_staff_id: app.referrer_staff_id ? String(app.referrer_staff_id) : null,
          referral_code_used: app.referral_code_used ? String(app.referral_code_used) : null,
        });
        if (fee.charged) {
          const bonusHint = fee.bonus
            ? " · реф. бонус зачислен"
            : (fee.bonusPending ? " · реф. бонус «в ожидании» (пока баланс водителя &lt; 0)" : "");
          feeLine = `\n💳 Списано <b>${CONNECT_FEE} ₽</b> за подключение` + bonusHint;
          try {
            await send(Number(app.telegram_id),
              `💳 С баланса списано <b>${CONNECT_FEE} ₽</b> — плата за подключение к парку «Интерсити 2».`);
          } catch { /* ignore */ }
        } else {
          feeLine = `\n⚠️ Плата ${CONNECT_FEE} ₽ не списалась: ${esc((fee.error || "?").slice(0, 160))}`;
        }
        try {
          const { data: dAfter } = await sb.from("drivers")
            .select("balance, work_status")
            .eq("id", driverId)
            .maybeSingle();
          await markDriverReferralApproved(sb, {
            applicationId: appId,
            driverId,
            balance: Number(dAfter?.balance ?? 0),
            workStatus: dAfter?.work_status ? String(dAfter.work_status) : null,
            feeCharged: fee.charged,
            linkedExistingNotFired,
            lookupLicense: (id) => fleetDriverLicense(p, id),
          }, notifyDriverReferral, (args) => creditDriverReferralFleet(p, args));
        } catch (e) {
          console.error("driver referral approve:", e);
        }
      }

      // finishParkAdd sends to driver chat; also confirm to staff
      const [text, kb] = await staffAppsPage(sb, 0);
      return edit(chat, msgId,
        `✅ <b>${esc(app.full_name)}</b> добавлен в парк${esc(linkNote)}.${feeLine}\n\n` + text, kb);
    } catch (e) {
      console.error("approve app:", e);
      return send(chat, `❌ Не удалось добавить в Fleet: ${esc(String(e).slice(0, 280))}`);
    }
  }
  if (data.startsWith("SAR|")) {
    const appId = data.slice(4);
    const { data: app } = await sb.from("i2_park_applications").select("*").eq("id", appId).maybeSingle();
    if (!app || app.status !== "pending") {
      return answer(cq.id, "Заявка уже обработана", true);
    }
    await sb.from("i2_park_applications").update({
      status: "rejected",
      reviewed_by_telegram_id: cq.from.id,
      reviewed_at: new Date().toISOString(),
      reject_reason: "отклонено сотрудником",
    }).eq("id", appId);
    try {
      await rejectDriverReferralForApplication(sb, appId, notifyDriverReferral);
    } catch (e) {
      console.error("driver referral reject app:", e);
    }
    await answer(cq.id, "Отклонено");
    try {
      await send(Number(app.telegram_id),
        "❌ Заявку в парк «Интерсити 2» отклонили.\nНапишите /start, чтобы подать снова или связаться с диспетчером.");
    } catch { /* ignore */ }
    const [text, kb] = await staffAppsPage(sb, 0);
    return edit(chat, msgId, `Отклонено: ${esc(app.full_name)}.\n\n` + text, kb);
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
  if (data.startsWith("SCU|")) {
    const driverId = data.slice(4);
    await answer(cq.id);
    await setDialog(cq.from.id, "staff_contract_upload", { driver_id: driverId });
    return send(chat,
      "📤 Пришлите <b>подписанный файл</b> договора (PDF/DOC) одним сообщением-документом.\n" +
      "После приёма файла статус станет «подписан» и <b>этот же файл</b> уйдёт водителю.\n" +
      "Без загрузки файла водитель договор не получит.",
      staffKeyboard(alsoDriver));
  }
  // старая кнопка «отметить подписанным» без файла — больше не действует
  if (data.startsWith("SCS|")) {
    return answer(cq.id, "Нужна загрузка файла: «📤 Загрузить подписанный»", true);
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
  if (data === "SHRF") {
    await answer(cq.id, "Обновляю статусы…");
    const { data: active } = await sb.from("shifts")
      .select("driver_id")
      .eq("park_id", p.id)
      .eq("status", "active");
    const ids = [...new Set((active || []).map((r) => String(r.driver_id)))];
    let ok = 0;
    for (const id of ids) {
      const { data: d0 } = await sb.from("drivers").select("*").eq("id", id).maybeSingle();
      if (!d0) continue;
      await refresh(p, { ...d0, balance: Number(d0.balance) } as Driver);
      ok++;
    }
    const [text, kb] = await staffShiftsPage(sb, p.id, 0);
    return edit(chat, msgId,
      `🔄 Обновлены статусы Fleet для <b>${ok}</b> водителей с активной сменой бота.\n\n` + text,
      kb);
  }
  if (data.startsWith("SW|") || data.startsWith("SWL|")) {
    const page = Number(data.split("|")[1] || 0);
    await answer(cq.id, "Live Fleet…");
    try {
      const live = await refreshOnlineFromFleet(p);
      const [text, kb] = await staffWorkingPage(sb, p.id, page, live);
      return edit(chat, msgId, text, kb);
    } catch (e) {
      console.error("online live:", e);
      const [text, kb] = await staffWorkingPage(sb, p.id, page, null);
      return edit(chat, msgId,
        `⚠️ Live Fleet не удался: ${esc(String(e).slice(0, 200))}\n` +
        "Показан снимок CRM.\n\n" + text,
        kb);
    }
  }
  if (data.startsWith("SHE|")) {
    // Legacy button from old messages → open confirm (SDE) by shift → driver.
    const shiftId = data.slice(4);
    const { data: sh } = await sb.from("shifts")
      .select("driver_id, charge_count")
      .eq("id", shiftId)
      .maybeSingle();
    if (!sh?.driver_id) return answer(cq.id, "Смена не найдена", true);
    await answer(cq.id);
    const [text, kb] = await staffDriverEndShiftConfirm(sb, p.id, String(sh.driver_id));
    return edit(chat, msgId, text, kb);
  }
  if (data === "SP") {
    await answer(cq.id);
    const [text, kb] = await staffPricesPage(sb);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SPE|")) {
    const carClass = data.slice(4) as CarClass;
    if (!CAR_CLASSES.includes(carClass)) return answer(cq.id, "Неизвестный класс", true);
    await answer(cq.id);
    await setDialog(cq.from.id, `staff_price|${carClass}`, {});
    return send(chat,
      `💰 Введите стоимость смены для класса <b>${CAR_CLASS_LABEL[carClass]}</b> (числом, ₽):`,
      staffKeyboard(alsoDriver));
  }
  if (data.startsWith("SD|")) {
    await answer(cq.id);
    const page = Number(data.split("|")[1] || 0);
    const [text, kb] = await staffDriversPage(sb, p.id, page);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SRN|") || data.startsWith("SRE|") || data.startsWith("SR|")) {
    await answer(cq.id);
    const path: "new" | "existing" = data.startsWith("SRE|") ? "existing" : "new";
    const page = Number(data.split("|")[1] || 0);
    try {
      const [text, kb] = await staffBotRegsPage(sb, p.id, page, path);
      return edit(chat, msgId, text, kb);
    } catch (e) {
      console.error("bot regs page:", e);
      return send(chat, `❌ Регистрации: ${esc(String(e).slice(0, 280))}`);
    }
  }
  if (data === "SREF") {
    await answer(cq.id);
    const username = await getBotUsername();
    const [text, kb] = await staffReferralPage(sb, staff, username);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDRV|") || data.startsWith("SDRI|") || data.startsWith("SDRP|") || data.startsWith("SDRX|")) {
    await answer(cq.id);
    try {
      if (data.startsWith("SDRI|")) {
        const [text, kb] = await staffDriverInviteCard(sb, data.slice(5));
        return edit(chat, msgId, text, kb);
      }
      if (data.startsWith("SDRP|") || data.startsWith("SDRX|")) {
        const id = data.slice(5);
        const decision = await staffDecideDriverInvite(
          sb,
          id,
          Number(cq.from.id),
          data.startsWith("SDRP|"),
          notifyDriverReferral,
          (args) => creditDriverReferralFleet(p, args),
        );
        const [text, kb] = await staffDriverInviteCard(sb, id);
        return edit(chat, msgId, `${decision.ok ? "✅" : "⚠️"} ${esc(decision.text)}\n\n${text}`, kb);
      }
      const parts = data.split("|");
      const filter = parts[1] === "h" ? "h" : "a";
      const page = Number(parts[2] || 0);
      const [text, kb] = await staffDriverInvitesPage(sb, filter, page);
      return edit(chat, msgId, text, kb);
    } catch (e) {
      console.error("driver invites staff:", e);
      return send(chat, `❌ Приглашения водителей: ${esc(String(e).slice(0, 200))}`);
    }
  }
  if (data === "SX") {
    await answer(cq.id);
    const [text, kb] = staffReportsHome();
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SX|")) {
    await answer(cq.id);
    const kind = data.slice(3);
    const [text, kb] = staffReportPeriodPage(kind);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SXP|")) {
    const parts = data.split("|");
    const kind = parts[1] as ReportKind;
    const period = parts[2] as ReportPeriod;
    const allowedKinds: ReportKind[] = ["drivers", "shifts", "regs_new", "regs_existing", "referrals"];
    const allowedPeriods: ReportPeriod[] = ["1", "7", "30"];
    if (!allowedKinds.includes(kind) || !allowedPeriods.includes(period)) {
      return answer(cq.id, "Неизвестный отчёт", true);
    }
    await answer(cq.id, "Готовлю xlsx…");
    try {
      const report = await buildReportXlsx(sb, p.id, kind, period);
      const asBlobPart = (u: Uint8Array) =>
        u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
      const form = new FormData();
      form.append("chat_id", String(chat));
      form.append(
        "document",
        new Blob([asBlobPart(report.bytes)], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        report.filename,
      );
      form.append(
        "caption",
        `📊 ${REPORT_KIND_LABEL[kind]} · ${REPORT_PERIOD_LABEL[period]} · строк: ${report.rows}`,
      );
      await tgForm("sendDocument", form);
      return;
    } catch (e) {
      console.error("xlsx report:", e);
      return send(chat, `❌ Отчёт: ${esc(String(e).slice(0, 280))}`);
    }
  }
  if (data === "SDS") {
    await answer(cq.id);
    await setDialog(cq.from.id, "staff_driver_search", {});
    return send(chat,
      "🔎 Введите <b>ФИО</b> или <b>телефон</b> (фрагмент) для поиска водителя в CRM:",
      staffKeyboard(alsoDriver));
  }
  if (data.startsWith("SDI|")) {
    await answer(cq.id);
    const [text, kb] = await staffDriverCard(sb, p.id, data.slice(4));
    return edit(chat, msgId, text, kb);
  }
  // Staff driver card: end shift confirm → execute (force OK if charge_count < 6).
  if (data.startsWith("SDE|")) {
    await answer(cq.id);
    const driverId = data.slice(4);
    const [text, kb] = await staffDriverEndShiftConfirm(sb, p.id, driverId);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDEX|")) {
    const driverId = data.slice(5);
    const result = await staffEndShiftByDriver(sb, p.id, driverId);
    if (!result.ok) return answer(cq.id, result.error || "Ошибка", true);
    try {
      await setDriverWorkPercent(sb, p, driverId, SHIFT_OFF_PARK_PERCENT, {
        preferShift: false,
      });
    } catch (e) {
      console.error("staff card end shift work rule:", driverId, e);
    }
    await answer(cq.id, result.forced ? "Смена снята (force)" : "Смена снята");
    const [text, kb] = await staffDriverCard(sb, p.id, driverId);
    const forceNote = result.forced
      ? ` (force, оплачено ${result.charge_count ?? "?"}/${SHIFT_MIN_PAID_DAYS})`
      : "";
    return edit(
      chat,
      msgId,
      `✅ Смена снята сотрудником${forceNote}. Условия: <b>${SHIFT_OFF_PARK_PERCENT}%</b>.\n\n` + text,
      kb,
    );
  }
  // Staff driver card: enable shift — city → confirm → charge day 1 + source=bot.
  if (data.startsWith("SDON|")) {
    await answer(cq.id);
    const driverId = data.slice(5);
    const [text, kb] = staffDriverEnableShiftCity(driverId);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDC|")) {
    const parts = data.split("|");
    const driverId = parts[1] || "";
    const cityRaw = parts[2] || "";
    const city = parseCityCode(cityRaw);
    if (!driverId) return answer(cq.id, "Нет driver_id", true);
    const { data: d0 } = await sb.from("drivers").select("*").eq("id", driverId).eq("park_id", p.id)
      .maybeSingle();
    if (!d0) return answer(cq.id, "Водитель не найден", true);
    if (await activeShift(driverId)) {
      return answer(cq.id, "Смена уже активна", true);
    }
    let d = { ...d0, balance: Number(d0.balance) } as Driver;
    d = await refresh(p, d);
    const offer = await resolveShiftOffer(p, driverId, d);
    if (!offer.car || !offer.carClass || !(offer.price && offer.price > 0)) {
      await answer(cq.id, "Нужны авто + класс + цена смены", true);
      const [text, kb] = await staffDriverCard(sb, p.id, driverId);
      return edit(
        chat,
        msgId,
        `⚠️ Нельзя включить смену: ${
          !offer.car
            ? "нет привязанного авто в Fleet"
            : !offer.carClass
            ? "класс авто не определён"
            : "цена класса не задана в «Цены смен»"
        }.\n\n` + text,
        kb,
      );
    }
    if (!canAffordShiftCharge(d.balance, offer.price)) {
      return answer(
        cq.id,
        `Баланс ${money(d.balance)} · смена ${money(offer.price)} · лимит ${money(SHIFT_BALANCE_FLOOR)}`,
        true,
      );
    }
    const parkPercent = parkPercentForCity(city);
    await answer(cq.id);
    const name = [d.last_name, d.first_name, d.middle_name].filter(Boolean).join(" ") || "—";
    const [text, kb] = staffDriverEnableShiftConfirm({
      driverId,
      name,
      city,
      cityLabel: CITY_LABEL[city],
      parkPercent,
      carLabel: carLabel(offer.car),
      classLabel: offer.label,
      price: offer.price,
      balance: d.balance,
    });
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDOX|")) {
    const parts = data.split("|");
    const driverId = parts[1] || "";
    const city = parseCityCode(parts[2] || "");
    if (!driverId) return answer(cq.id, "Нет driver_id", true);
    if (await activeShift(driverId)) {
      return answer(cq.id, "Смена уже активна", true);
    }
    const { data: d0 } = await sb.from("drivers").select("*").eq("id", driverId).eq("park_id", p.id)
      .maybeSingle();
    if (!d0) return answer(cq.id, "Водитель не найден", true);
    let d = { ...d0, balance: Number(d0.balance) } as Driver;
    d = await refresh(p, d);
    const offer = await resolveShiftOffer(p, driverId, d);
    if (!offer.car || !offer.carClass || !(offer.price && offer.price > 0)) {
      return answer(cq.id, "Нужны авто + класс + цена", true);
    }
    const price = offer.price;
    const carClass = offer.carClass;
    const label = offer.label;
    if (!canAffordShiftCharge(d.balance, price)) {
      return answer(cq.id, "Недостаточно баланса с учётом лимита −8000", true);
    }
    await answer(cq.id, "⏳ Включаю смену…");
    const now = new Date();
    const nextCharge = nextShiftChargeAt(now);
    const { data: tgLink } = await sb.from("i2_telegram")
      .select("telegram_id")
      .eq("driver_id", driverId)
      .maybeSingle();
    await sb.from("shifts").update({
      status: "failed",
      ended_at: now.toISOString(),
      ended_reason: "зависшая покупка",
      error: "auto-fail stale pending before staff enable",
      next_charge_at: null,
    }).eq("driver_id", driverId).eq("status", "pending");

    const { data: shift, error: shiftErr } = await sb.from("shifts").insert({
      driver_id: driverId,
      park_id: p.id,
      price,
      status: "pending",
      telegram_id: tgLink?.telegram_id ? Number(tgLink.telegram_id) : null,
      started_at: now.toISOString(),
      min_end_at: new Date(now.getTime() + MIN_DAYS * 86400_000).toISOString(),
      charge_count: 0,
      last_charged_at: null,
      next_charge_at: nextCharge.toISOString(),
      source: "bot",
    }).select().single();
    if (shiftErr || !shift) {
      console.error("staff enable shift insert:", shiftErr);
      return answer(cq.id, `Не удалось создать смену: ${String(shiftErr?.message || "").slice(0, 120)}`, true);
    }
    try {
      await bindCarToDriver(p, driverId, offer.car.id);
    } catch (e) {
      console.error("staff enable bind car:", e);
      const bound = await driverBoundCar(p, driverId);
      if (!bound || bound.id !== offer.car.id) {
        await sb.from("shifts").update({
          status: "failed",
          error: `bind: ${String(e).slice(0, 400)}`,
        }).eq("id", shift.id);
        return edit(chat, msgId, "❌ Не удалось привязать авто. Смена не включена.",
          [[btn("⬅️ К карточке", `SDI|${driverId}`)]]);
      }
    }
    try {
      try {
        await ensureShiftBalanceLimit(p, driverId);
      } catch (e) {
        console.error("staff enable balance_limit:", driverId, e);
      }
      await chargeDriver(
        p,
        d,
        price,
        `Смена Интерсити 2 (${label}), день 1, staff, ${fmt(now.toISOString())}`,
        shiftChargeIdempotency(shift.id, now),
      );
      try {
        await restoreCashlessBalanceLimitIfNeeded(sb, p, driverId);
      } catch (e) {
        console.error("restore cashless after staff enable charge:", driverId, e);
      }
    } catch (e) {
      console.error("staff enable charge:", e);
      await sb.from("shifts").update({
        status: "failed",
        error: String(e).slice(0, 500),
      }).eq("id", shift.id);
      return edit(
        chat,
        msgId,
        `❌ Не удалось списать смену: ${esc(String(e).slice(0, 180))}`,
        [[btn("⬅️ К карточке", `SDI|${driverId}`)]],
      );
    }
    await sb.from("shifts").update({
      status: "active",
      charge_count: 1,
      last_charged_at: now.toISOString(),
      next_charge_at: nextCharge.toISOString(),
      source: "bot",
    }).eq("id", shift.id);
    const shiftPct = parkPercentForCity(city);
    await sb.from("drivers").update({
      balance: d.balance - price,
      city,
      updated_at: now.toISOString(),
    }).eq("id", driverId);
    let workPctNote = `${shiftPct}%`;
    try {
      await setDriverWorkPercent(sb, p, driverId, shiftPct, { preferShift: true });
      try {
        await restoreCashlessBalanceLimitIfNeeded(sb, p, driverId);
      } catch (e) {
        console.error("restore cashless after staff enable work rule:", driverId, e);
      }
    } catch (e) {
      console.error("staff enable work rule:", driverId, e);
      workPctNote = `${shiftPct}% (Fleet ошибка — проверьте вручную)`;
    }
    const [text, kb] = await staffDriverCard(sb, p.id, driverId);
    return edit(
      chat,
      msgId,
      `✅ Смена включена сотрудником. Списано ${money(price)}; условия <b>${esc(workPctNote)}</b>.\n\n` +
        text,
      kb,
    );
  }
  // Staff driver card: change work rule 3/6/8% with confirm.
  if (data.startsWith("SDW|")) {
    const parts = data.split("|");
    const driverId = parts[1] || "";
    const percent = Number(parts[2]);
    if (!driverId || !(STAFF_WORK_RULE_PERCENTS as readonly number[]).includes(percent)) {
      return answer(cq.id, "Некорректный %", true);
    }
    await answer(cq.id);
    const [text, kb] = await staffDriverWorkRuleConfirm(sb, p.id, driverId, percent);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDWX|")) {
    const parts = data.split("|");
    const driverId = parts[1] || "";
    const percent = Number(parts[2]);
    if (!driverId || !(STAFF_WORK_RULE_PERCENTS as readonly number[]).includes(percent)) {
      return answer(cq.id, "Некорректный %", true);
    }
    const { data: d0 } = await sb.from("drivers").select("id").eq("id", driverId).eq("park_id", p.id)
      .maybeSingle();
    if (!d0) return answer(cq.id, "Водитель не найден", true);
    await answer(cq.id, `Ставлю ${percent}%…`);
    try {
      const preferShift = percent === 6 || percent === 8;
      const result = await setDriverWorkPercent(sb, p, driverId, percent, { preferShift });
      const [text, kb] = await staffDriverCard(sb, p.id, driverId);
      return edit(
        chat,
        msgId,
        `✅ Условия: <b>${result.percent}%</b>` +
          (result.workRuleName ? ` · ${esc(result.workRuleName)}` : "") +
          `\n\n` + text,
        kb,
      );
    } catch (e) {
      console.error("staff work rule:", driverId, e);
      return answer(cq.id, `Ошибка Fleet: ${String(e).slice(0, 140)}`, true);
    }
  }
  // Staff driver card: car class / tariff (Эконом…Ультима) — Fleet + CRM + shift price.
  if (data.startsWith("SDT|")) {
    await answer(cq.id);
    const driverId = data.slice(4);
    if (!driverId) return answer(cq.id, "Нет водителя", true);
    const [text, kb] = await staffDriverCarClassPicker(sb, p.id, driverId);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDTC|")) {
    const parts = data.split("|");
    const driverId = parts[1] || "";
    const carClass = parts[2] as CarClass;
    if (!driverId || !CAR_CLASSES.includes(carClass)) {
      return answer(cq.id, "Некорректный класс", true);
    }
    await answer(cq.id);
    const [text, kb] = await staffDriverCarClassConfirm(sb, p.id, driverId, carClass);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDTX|")) {
    const parts = data.split("|");
    const driverId = parts[1] || "";
    const carClass = parts[2] as CarClass;
    if (!driverId || !CAR_CLASSES.includes(carClass)) {
      return answer(cq.id, "Некорректный класс", true);
    }
    const { data: d0 } = await sb.from("drivers").select("id").eq("id", driverId).eq("park_id", p.id)
      .maybeSingle();
    if (!d0) return answer(cq.id, "Водитель не найден", true);
    await answer(cq.id, `Ставлю ${CAR_CLASS_LABEL[carClass]}…`);
    try {
      const result = await setDriverCarClass(sb, p, driverId, carClass);
      const [text, kb] = await staffDriverCard(sb, p.id, driverId);
      const shiftNote = result.shiftUpdated && result.shiftPrice != null
        ? ` · смена ${Math.round(result.shiftPrice)} ₽/день`
        : "";
      return edit(
        chat,
        msgId,
        `✅ Класс/тариф: <b>${esc(result.label)}</b>${shiftNote}\n\n` + text,
        kb,
      );
    } catch (e) {
      console.error("staff car class:", driverId, e);
      return answer(cq.id, `Ошибка: ${String(e).slice(0, 140)}`, true);
    }
  }
  if (data === "SSY") {
    await answer(cq.id, "Синхронизирую…");
    try {
      let catalogRows = 0;
      try {
        catalogRows = (await seedCarCatalog(sb)).rows;
      } catch (e) {
        console.error("catalog seed:", e);
      }
      const result = await syncParkDriversFromFleet(p);
      // sync не пишет car_class; чиним только незалоченные (fleet/business → catalog)
      const repaired = await repairUnlockedCatalogClasses(p.id);
      const [text, kb] = await staffSection(sb, p.id, staff, "s");
      const catMeta = catalogMeta();
      return edit(chat, msgId,
        `🔄 Синк из Fleet: загружено <b>${result.count}</b> (это «всего» в CRM, включая уволенных).\n` +
        `🟢 На линии: <b>${result.online}</b> ` +
        `(своб. ${result.byStatus.free} · занят ${result.byStatus.busy} · заказ ${result.byStatus.in_order}).\n` +
        `🏷 Класс: catalog lock — sync <b>не перезаписывает</b> car_class.\n` +
        `🔧 Починено незалоченных: <b>${repaired}</b> (Kia Rio → эконом и т.п.).\n` +
        `📚 Классификатор СПб: ${catMeta.models} моделей` +
        (catalogRows ? ` · seed ${catalogRows} строк` : " · уже в БД") + ".\n" +
        `Списание идёт только с <b>активных</b> (не fired).\n` +
        `(TG-привязки не трогаем — они при /start.)\n\n` + text,
        kb);
    } catch (e) {
      console.error("staff sync:", e);
      return send(chat, `❌ Синк не удался: ${esc(String(e).slice(0, 280))}`);
    }
  }
  if (data === "SIS" || data === "SISY") {
    const apply = data === "SISY";
    await answer(cq.id, apply ? "Импортирую…" : "Считаю dry-run…");
    try {
      // CRM work_rule_id уже после «Синк водителей»; полный re-sync здесь не делаем.
      const result = await processImportActiveShifts(p, !apply);
      const kb: Btn[][] = [];
      if (!apply && result.create > 0) {
        kb.push([btn(`✅ Применить create (${result.create})`, "SISY")]);
      }
      kb.push([btn("🔄 Dry-run ещё раз", "SIS")], [btn("⬅️ Синк", "SM|s")]);
      return edit(chat, msgId, formatImportReport(result), kb);
    } catch (e) {
      console.error("import shifts:", e);
      return send(chat, `❌ Импорт смен: ${esc(String(e).slice(0, 280))}`);
    }
  }
  if (data === "SF") {
    await answer(cq.id, "Считаю тарифы…");
    try {
      const rules = await loadTariffRules(p);
      const [text, kb] = await staffTariffsHome(sb, p.id, rules);
      return edit(chat, msgId, text, kb);
    } catch (e) {
      console.error("tariffs home:", e);
      return send(chat, `❌ Тарифы: ${esc(String(e).slice(0, 280))}`);
    }
  }
  if (data.startsWith("SF0|")) {
    const page = Number(data.split("|")[1] || 0);
    await answer(cq.id);
    try {
      const [text, kb] = await staffTariffDriversPage(sb, p.id, null, "Без work_rule", page);
      return edit(chat, msgId, text, kb);
    } catch (e) {
      console.error("tariff none page:", e);
      return send(chat, `❌ Список: ${esc(String(e).slice(0, 280))}`);
    }
  }
  if (data.startsWith("SF|")) {
    const parts = data.split("|");
    const ruleId = String(parts[1] || "");
    const page = Number(parts[2] || 0);
    if (!ruleId) return answer(cq.id, "Нет work_rule_id", true);
    await answer(cq.id);
    try {
      const rules = await loadTariffRules(p);
      const rule = rules.find((r) => r.id === ruleId);
      const label = rule
        ? `${rule.name}${rule.percent != null ? ` · ${rule.percent}%` : ""}`
        : `work_rule ${ruleId.slice(0, 8)}`;
      const [text, kb] = await staffTariffDriversPage(sb, p.id, ruleId, label, page);
      return edit(chat, msgId, text, kb);
    } catch (e) {
      console.error("tariff drivers page:", e);
      return send(chat, `❌ Список тарифа: ${esc(String(e).slice(0, 280))}`);
    }
  }
  if (data === "SB") {
    await answer(cq.id);
    let counts: Map<number, number>;
    try {
      counts = await countDriversByPercent(p.id);
    } catch (e) {
      console.error("percent counts:", e);
      counts = new Map();
    }
    const lines = [
      "💸 <b>Разовое списание</b>",
      "Сначала выберите <b>условия работы %</b> — без фильтра списание всем запрещено.",
      "",
      "В CRM сейчас (не уволены):",
    ];
    for (const pct of PARK_PERCENTS) {
      lines.push(`• <b>${pct}%</b> — ${counts.get(pct) || 0} чел.`);
    }
    lines.push("", "Перед списанием лучше «🔄 Синк водителей» (подтянет %).");
    const kb: Btn[][] = [
      PARK_PERCENTS.slice(0, 2).map((pct) => btn(`${pct}% · ${counts.get(pct) || 0}`, `SB%|${pct}`)),
      PARK_PERCENTS.slice(2).map((pct) => btn(`${pct}% · ${counts.get(pct) || 0}`, `SB%|${pct}`)),
      [btn("⬅️ Админ", "S")],
    ];
    return edit(chat, msgId, lines.join("\n"), kb);
  }
  if (data.startsWith("SB%|") || data.startsWith("SBL|")) {
    const parts = data.split("|");
    const parkPercent = Number(parts[1]);
    const page = data.startsWith("SBL|") ? Number(parts[2] || 0) : 0;
    if (!PARK_PERCENTS.includes(parkPercent as typeof PARK_PERCENTS[number])) {
      return answer(cq.id, "Неизвестный процент", true);
    }
    await answer(cq.id);
    try {
      const [text, kb] = await staffBulkDriversPage(sb, p.id, parkPercent, page);
      return edit(chat, msgId, text, kb);
    } catch (e) {
      console.error("bulk drivers page:", e);
      return send(chat, `❌ Не удалось загрузить список: ${esc(String(e).slice(0, 280))}`);
    }
  }
  if (data.startsWith("SBA|")) {
    const parkPercent = Number(data.split("|")[1]);
    if (!PARK_PERCENTS.includes(parkPercent as typeof PARK_PERCENTS[number])) {
      return answer(cq.id, "Неизвестный процент", true);
    }
    await answer(cq.id);
    await setDialog(cq.from.id, "staff_bulk_amount", { park_percent: parkPercent });
    return send(chat,
      `💸 <b>Разовое списание · ${parkPercent}%</b>\n\n` +
      `Введите сумму в ₽ для списания с каждого водителя с условиями <b>${parkPercent}%</b> ` +
      `(не уволенные). Остальные % не трогаем.`,
      staffKeyboard(alsoDriver));
  }
  if (data === "SBN") {
    await clearDialog(cq.from.id);
    await answer(cq.id, "Отменено");
    const [text, kb] = await staffHome(sb, p.id, staff);
    return edit(chat, msgId, "❌ Разовое списание отменено.\n\n" + text, kb);
  }
  if (data === "SBY") {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "staff_bulk_confirm") {
      return answer(cq.id, "Сначала выберите % и сумму заново", true);
    }
    const amount = Number(dialog.payload.amount);
    const parkPercent = Number(dialog.payload.park_percent);
    if (!Number.isFinite(amount) || amount <= 0) {
      await clearDialog(cq.from.id);
      return answer(cq.id, "Сумма устарела", true);
    }
    if (!PARK_PERCENTS.includes(parkPercent as typeof PARK_PERCENTS[number])) {
      await clearDialog(cq.from.id);
      return answer(cq.id, "Сначала выберите процент", true);
    }
    await answer(cq.id, "Списываю…");
    await edit(chat, msgId,
      `⏳ Списываю <b>${money(amount)}</b> с водителей <b>${parkPercent}%</b>…\nЭто может занять минуту.`,
      []);
    try {
      const report = await bulkChargeParkDrivers(p, amount, parkPercent, cq.from.id);
      await clearDialog(cq.from.id);
      const errBlock = report.errors.length
        ? "\n\nОшибки (до 15):\n" + report.errors.map((e) => `• ${esc(e)}`).join("\n")
        : "";
      const [text, kb] = await staffHome(sb, p.id, staff);
      return edit(chat, msgId,
        `💸 <b>Разовое списание ${money(amount)} · ${parkPercent}%</b>\n` +
        `К обработке: <b>${report.total}</b>\n` +
        `✅ Успех: <b>${report.ok}</b>\n` +
        `❌ Ошибки: <b>${report.fail}</b>` +
        errBlock + `\n\n` + text,
        kb);
    } catch (e) {
      console.error("bulk charge run:", e);
      await clearDialog(cq.from.id);
      return send(chat, `❌ Сбой разового списания: ${esc(String(e).slice(0, 280))}`);
    }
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

async function onLanguageChoice(cq: any, linked: { link: Link; driver: Driver } | null, staff: Staff | null) {
  const chat = cq.message.chat.id as number;
  const msgId = cq.message.message_id as number;
  const data = String(cq.data || "");
  if (data === "LANG") {
    await answer(cq.id);
    return edit(chat, msgId, languagePrompt, languageKeyboard().inline_keyboard);
  }
  const code = data.slice("LANG|".length);
  if (!isLanguage(code)) return answer(cq.id, "?", true);
  const saved = await saveLanguage(sb, cq.from.id, code);
  if (!saved) {
    return answer(cq.id, translator(code)("Не удалось сохранить язык. Попробуйте ещё раз."), true);
  }
  await answer(cq.id, translator(code)("✅ Язык сохранён"));
  const dialog = await getDialog(cq.from.id);
  return withLanguage(code, async () => {
    if (!linked && dialog?.step === "await_language") {
      const payload = { ...(dialog.payload || {}) };
      const resume = String(payload.resume_step || "start");
      delete payload.resume_step;
      if (resume === "start" || resume === "path_choice" || resume === "await_language") {
        if (Object.keys(payload).length) await setDialog(cq.from.id, "path_choice", payload);
        else await clearDialog(cq.from.id);
        return showUnlinkedEntry(chat, payload);
      }
      await setDialog(cq.from.id, resume, payload);
      return send(chat, t("✅ Язык изменён. Продолжайте с текущего шага."));
    }
    if (linked) {
      const p = await park();
      if (!p) return send(chat, t("Парк временно недоступен."), driverKb(!!staff));
      const fresh = await refresh(p, linked.driver);
      const [text, kb] = await cabinet(p, fresh, linked.link);
      await edit(chat, msgId, text, kb);
      return send(chat, t("✅ Язык изменён. Продолжайте с текущего шага."), driverKb(!!staff));
    }
    return send(chat, t("✅ Язык изменён. Продолжайте с текущего шага."));
  });
}

async function onCallback(cq: any) {
  const chat = cq.message.chat.id as number;
  const msgId = cq.message.message_id as number;
  const data = String(cq.data || "");
  const linked = await linkedDriver(cq.from.id);
  const staff = await loadStaff(sb, cq.from.id, linked?.link.phone || linked?.driver.phone);

  // админ-колбэки (S…) — только сотрудникам, профиль водителя не обязателен.
  // Не ловить SCY| (выбор города при «Включить смену» у обычного водителя).
  if (data === "S" || data.startsWith("SM|") ||
      data.startsWith("SC|") || data.startsWith("SCR|") || data.startsWith("SCI|") || data.startsWith("SCU|") ||
      data.startsWith("SV") || data.startsWith("SH") ||
      data === "SHRF" || data.startsWith("SW") ||
      data === "SP" || data.startsWith("SPE") || data.startsWith("SA") || data.startsWith("SD") ||
      data.startsWith("SR|") || data.startsWith("SRN|") || data.startsWith("SRE|") ||
      data === "SREF" || data === "SX" || data.startsWith("SX|") || data.startsWith("SXP|") ||
      data === "SSY" || data === "SIS" || data === "SISY" ||
      data === "SF" || data.startsWith("SF|") || data.startsWith("SF0|") ||
      data === "SB" || data.startsWith("SB%") || data.startsWith("SBL|") ||
      data.startsWith("SBA|") || data === "SBY" || data === "SBN" ||
      data === "ST" || data.startsWith("STA") || data.startsWith("STR") ||
      data.startsWith("SMG|") || data.startsWith("SMI|") || data.startsWith("SMT|") ||
      data.startsWith("MSR|") ||
      data.startsWith("MSA|") || data.startsWith("MSD|")) {
    if (!staff) return answer(cq.id, "Нет доступа сотрудника", true);
    return onStaffCallback(cq, staff, !!linked);
  }

  if (data === "LANG" || data.startsWith("LANG|")) {
    return onLanguageChoice(cq, linked, staff);
  }

  // повторная отправка SMS-кода
  if (data.startsWith("OTP|")) {
    const purpose = data.slice(4) as OtpPurpose;
    if (purpose !== "new_yandex" && purpose !== "exist_yandex") {
      return answer(cq.id, t("Неизвестно"), true);
    }
    const dialog = await getDialog(cq.from.id);
    const expectStep = purpose === "exist_yandex" ? "exist_otp_code" : "new_otp_code";
    const phoneStep = purpose === "exist_yandex" ? "exist_yandex_phone" : "new_yandex_phone";
    if (!dialog || (dialog.step !== expectStep && dialog.step !== phoneStep)) {
      return answer(cq.id, t("Сначала введите номер"), true);
    }
    const phone = String(dialog.payload.yandex_phone || "");
    if (!phone) {
      await setDialog(cq.from.id, phoneStep, dialog.payload);
      await answer(cq.id, t("Сначала номер"));
      return askYandexPhone(chat);
    }
    if (smsAuthDisabled()) {
      await answer(cq.id, t("SMS отключено"));
      return completeYandexPhoneAfterOtp(
        chat,
        cq.from.id,
        phone,
        purpose === "exist_yandex",
        staff,
        await park(),
      );
    }
    const issued = await issueOtp(sb, cq.from.id, phone, purpose);
    if (!issued.ok) {
      return answer(cq.id, issued.error.replace(/<[^>]+>/g, ""), true);
    }
    await setDialog(cq.from.id, expectStep, {
      ...dialog.payload,
      yandex_phone: issued.phone,
      otp_id: issued.otpId,
    });
    await answer(cq.id, t("Код отправлен"));
    return askOtpCode(chat, issued.phone, purpose);
  }

  // выбор авто из каталога: буква → марка → модель (только кнопки)
  if (data === "NCBR") {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || !String(dialog.step || "").startsWith("new_car")) {
      return answer(cq.id, t("Начните с /start"), true);
    }
    await answer(cq.id);
    const payload = { ...dialog.payload };
    delete payload.car_brand;
    delete payload.car_model;
    delete payload.car_class;
    delete payload.car_letter;
    delete payload.brand_page;
    delete payload.model_page;
    delete payload.model_choices;
    delete payload.brand_choices;
    await setDialog(cq.from.id, "new_car_letter", payload);
    return askCarLetter(chat);
  }
  if (data.startsWith("NCLT|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || (dialog.step !== "new_car_letter" && dialog.step !== "new_car_brand")) {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const letter = data.slice(5).slice(0, 1).toUpperCase();
    if (!letter) return answer(cq.id, t("Буква?"), true);
    await answer(cq.id, letter);
    const payload = { ...dialog.payload, car_letter: letter, brand_page: 0 };
    await setDialog(cq.from.id, "new_car_brand", payload);
    return askCarBrand(chat, letter, 0);
  }
  if (data.startsWith("NCBL|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_car_brand") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const parts = data.split("|");
    const letter = String(parts[1] || dialog.payload.car_letter || "A").toUpperCase();
    const page = Math.max(0, Number(parts[2]) || 0);
    await answer(cq.id);
    const payload = { ...dialog.payload, car_letter: letter, brand_page: page };
    await setDialog(cq.from.id, "new_car_brand", payload);
    return askCarBrand(chat, letter, page);
  }
  if (data.startsWith("NCB|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_car_brand") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const parts = data.split("|");
    const letter = String(parts[1] || dialog.payload.car_letter || "").toUpperCase();
    const idx = Number(parts[2]);
    const brands = brandsForLetter(letter);
    const brand = brands[idx];
    if (!brand) return answer(cq.id, t("Марка не найдена"), true);
    await answer(cq.id, brand);
    const payload = {
      ...dialog.payload,
      car_letter: letter,
      car_brand: brand,
      model_page: 0,
      model_choices: listModelsForBrand(brand),
    };
    await setDialog(cq.from.id, "new_car_model", payload);
    return askCarModel(chat, brand, 0);
  }
  if (data.startsWith("NCML|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_car_model") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const brand = String(dialog.payload.car_brand || "");
    if (!brand) return answer(cq.id, t("Сначала марка"), true);
    const page = Math.max(0, Number(data.slice(5)) || 0);
    await answer(cq.id);
    const payload = {
      ...dialog.payload,
      model_page: page,
      model_choices: listModelsForBrand(brand),
    };
    await setDialog(cq.from.id, "new_car_model", payload);
    return askCarModel(chat, brand, page);
  }
  if (data.startsWith("NCM|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_car_model") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const brand = String(dialog.payload.car_brand || "");
    const idx = Number(data.slice(4));
    const choices = listModelsForBrand(brand);
    const row = choices[idx];
    if (!row) return answer(cq.id, t("Модель не найдена"), true);
    await answer(cq.id, `${row.brand} ${row.model}`);
    const payload = {
      ...dialog.payload,
      car_brand: row.brand,
      car_model: row.model,
      car_class: classForYear(row),
    };
    return beginVuAfterCar(chat, cq.from.id, payload);
  }

  // город регистрации нового водителя
  if (data.startsWith("NCY|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_city") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const cityRaw = data.slice(4);
    const city = (cityRaw === "msk" || cityRaw === "other" || cityRaw === "spb") ? cityRaw : "spb";
    const parkPercent = NEW_DRIVER_PARK_PERCENT;
    await answer(cq.id, t(CITY_LABEL[city]));
    await setDialog(cq.from.id, "new_employment", {
      ...dialog.payload,
      city,
      park_percent: parkPercent,
    });
    return askEmploymentType(chat);
  }

  // тип занятости
  if (data.startsWith("NET|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_employment") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const emp = data.slice(4) as EmploymentType;
    await answer(cq.id);
    const payload = { ...dialog.payload, employment_type: emp };
    if (emp === "selfemployed") {
      await setDialog(cq.from.id, "new_self_phone", payload);
      return send(chat,
        t("🧾 Самозанятый.\nВведите телефон для «Мой налог» (часто тот же, что в Яндекс Про),\nили отправьте контактом:"),
        PHONE_KB());
    }
    if (emp === "individual_entrepreneur") {
      await setDialog(cq.from.id, "new_tax_system", payload);
      return send(chat, t("Система налогообложения ИП:"), {
        inline_keyboard: [
          [btn("ОСН", "NTS|OSN"), btn("УСН", "NTS|USN"), btn("АУСН", "NTS|AUSN")],
          [btn("ОСНП", "NTS|OSNP"), btn("УСНП", "NTS|USNP")],
        ],
      });
    }
    await setDialog(cq.from.id, "new_yandex_phone", payload);
    return askYandexPhone(chat);
  }

  if (data.startsWith("NTS|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_tax_system") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const tax = data.slice(4) as TaxSystem;
    await answer(cq.id, tax);
    await setDialog(cq.from.id, "new_ie_address", { ...dialog.payload, tax_system: tax });
    return send(chat, t("Введите <b>адрес регистрации ИП</b> (как в документах):"));
  }

  if (data.startsWith("NVAT|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_ie_vat") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const vat = data.slice(5) === "1";
    await answer(cq.id, vat ? t("с НДС") : t("без НДС"));
    await setDialog(cq.from.id, "new_yandex_phone", { ...dialog.payload, value_added_tax: vat });
    return askYandexPhone(chat);
  }

  // выбор страны ВУ на онбординге
  if (data.startsWith("NVC|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_vu_country") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const country = data.slice(4);
    await answer(cq.id, country.toUpperCase());
    await setDialog(cq.from.id, "new_vu_issue", { ...dialog.payload, license_country: country });
    return send(chat, t("Дата выдачи ВУ в формате <b>ДД.ММ.ГГГГ</b>:"));
  }

  // выбор режима — можно без привязки к парку
  if (data === "MSG") {
    await answer(cq.id);
    return beginDriverDispatchCompose(chat, cq.from.id);
  }

  if (data === "P" || data === "P|new" || data === "P|existing") {
    if (data === "P") {
      await answer(cq.id);
      const name = linked ? (linked.driver.first_name || fullName(linked.driver)) : t("Водитель");
      const [text, kb] = pathChoiceText(name);
      return edit(chat, msgId, text, kb);
    }
    await answer(cq.id, data === "P|existing" ? t("Уже работаю") : t("Новый водитель"));
    if (data === "P|new") {
      if (linked) {
        await setDriverPath(cq.from.id, "new");
        const p = await park();
        if (!p) return send(chat, t("Парк недоступен."));
        const d = await refresh(p, linked.driver);
        const freshLink: Link = { ...linked.link, path: "new", is_existing: false };
        const [text, kb] = await cabinet(p, d, freshLink);
        return edit(chat, msgId, t("Кабинет (договор можно оформить позже):") + "\n\n" + text, kb);
      }
      return beginNewDriver(chat, cq.from.id);
    }
    if (linked) {
      await setDriverPath(cq.from.id, "existing");
      const p = await park();
      if (!p) return send(chat, t("Парк недоступен."));
      const d = await refresh(p, linked.driver);
      const freshLink: Link = { ...linked.link, path: "existing", is_existing: true };
      const [text, kb] = await cabinet(p, d, freshLink);
      return edit(chat, msgId, t("✅ Кабинет смены:") + "\n\n" + text, kb);
    }
    return beginExistingDriver(chat, cq.from.id);
  }

  if (data === "DIC|k" || data === "DIC|c" || data === "DIC|s") {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_invite_code") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    await answer(cq.id);
    if (data === "DIC|s") {
      const payload = clearInviteChoice({ ...dialog.payload });
      delete payload.invite_from_link;
      delete payload.invite_code_prefill;
      delete payload.invite_enter_other;
      await setDialog(cq.from.id, "new_city", payload);
      return askCity(chat);
    }
    if (data === "DIC|c") {
      const payload = { ...dialog.payload, invite_enter_other: true };
      await setDialog(cq.from.id, "new_invite_code", payload);
      const view = inviteStepView(payload);
      return send(chat, view.text, { inline_keyboard: view.keyboard });
    }
    const accepted = await keepLinkedInviteCode(sb, cq.from.id, dialog.payload);
    if (!accepted.ok) {
      await setDialog(cq.from.id, "new_invite_code", accepted.payload);
      return send(chat, accepted.message, { inline_keyboard: accepted.keyboard });
    }
    await setDialog(cq.from.id, "new_city", accepted.payload);
    await send(chat, accepted.message);
    return askCity(chat);
  }

  if (!linked) {
    if (staff) {
      await answer(cq.id);
      return openStaffHome(chat, staff, false);
    }
    await answer(cq.id, t("Выберите режим"));
    return askPhone(chat);
  }
  const { link } = linked;
  let d = linked.driver;
  const p = await park();
  if (!p) return answer(cq.id, t("Парк недоступен"));

  if (!link.path) {
    await answer(cq.id);
    const [text, kb] = pathChoiceText(d.first_name || fullName(d));
    return edit(chat, msgId, text, kb);
  }

  if (data === "R") {
    await answer(cq.id, t("🔄 Обновляю…"));
    d = await refresh(p, d);
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId, text, kb);
  }

  if (data === "DINV" || data === "DINV|r" || data === "DINV|t") {
    await answer(cq.id);
    try {
      if (data === "DINV|t") {
        const code = await ensureDriverInviteCode(sb, d.id, link.telegram_id);
        if (!code) return send(chat, t("Код приглашения сейчас недоступен."));
        return send(chat, inviteShareText(code));
      }
      const username = await getBotUsername();
      const [text, kb] = await driverInviteScreen(sb, d.id, link.telegram_id, username);
      return edit(chat, msgId, text, kb);
    } catch (e) {
      console.error("driver invite screen:", e);
      return send(chat, t("Не удалось открыть приглашение. Попробуйте ещё раз."));
    }
  }

  if (data === "C") {
    await answer(cq.id);
    return startContract(chat, cq.from.id, d);
  }

  if (data === "COK") {
    const dialog = await getDialog(cq.from.id);
    await answer(cq.id);
    if (!dialog || dialog.step !== "confirm") {
      return send(chat, t("Данные устарели. Начните договор заново."), driverKb(!!staff));
    }
    return finishContract(chat, cq.from.id, d, dialog.payload);
  }

  if (data === "V" || data === "VSHOW" || data === "VOK") {
    await answer(cq.id);
    const vpnDialog = await getDialog(cq.from.id);
    if (vpnDialog?.step === "dispatch_compose") await clearDialog(cq.from.id);
    if (data === "VSHOW") {
      let vpn = await getVpn(d.id);
      if (vpn?.access_uri) {
        if (vpn.provider_user_id) {
          try { await vpnIssuer.syncPresentation?.(vpn.provider_user_id); } catch (e) {
            console.error("vpn syncPresentation:", e);
          }
          vpn = await wrapStoredVpnUri(vpn);
        }
        return sendVpnKey(chat, vpn.access_uri!);
      }
      return send(chat, t("Ключ не найден. Нажмите «Получить VPN»."), driverKb(!!staff));
    }
    if (data === "V") {
      return askVpnPaymentConfirm(chat, p, d, link);
    }
    // VOK — подтвердили оплату
    return issueVpn(chat, cq.from.id, p, d, link);
  }

  if (data === "B") {
    const contract = await getContract(d.id);
    if (!unlocked(link, contract)) {
      return answer(cq.id, t("Сначала нужен подписанный договор"), true);
    }
    await answer(cq.id);
    // Город и 6%/8% — только в этом флоу, не при «Уже работаю».
    return askShiftCity(chat, msgId);
  }

  // город при «Включить смену» → далее выбор авто; % применится после оплаты
  if (data.startsWith("SCY|")) {
    const contract = await getContract(d.id);
    if (!unlocked(link, contract)) {
      return answer(cq.id, t("Сначала нужен подписанный договор"), true);
    }
    const city = parseCityCode(data.slice(4));
    await answer(cq.id, cityLabel(city));
    await sb.from("drivers").update({
      city,
      updated_at: new Date().toISOString(),
    }).eq("id", d.id);
    d = { ...d, city };
    await setDialog(cq.from.id, "shift_city", { city });
    const [text, kb] = await shiftCarPickScreen(p, d);
    return edit(chat, msgId, text, kb);
  }

  if (data === "BS") {
    await answer(cq.id);
    await setDialog(cq.from.id, "shift_car_search", {
      city: parseCityCode(d.city),
    });
    return send(chat, plateSearchPrompt(), driverKb(!!staff));
  }

  if (data === "CA") {
    await answer(cq.id);
    await setDialog(cq.from.id, "add_car_plate", {});
    return send(chat, plateSearchPrompt(), driverKb(!!staff));
  }

  // --- создание авто в Fleet (если номера нет в парке) ---
  if (data.startsWith("CCN|") || data === "CCBR" || data.startsWith("CCLT|") ||
      data.startsWith("CCBL|") || data.startsWith("CCB|") || data.startsWith("CCML|") ||
      data.startsWith("CCM|") || data.startsWith("CCCOL|") || data.startsWith("CCTR|") ||
      data.startsWith("CCFU|") || data === "CCY") {
    return onCreateCarCallback(cq, p, d, link, staff);
  }

  if (data.startsWith("BC|")) {
    const carId = data.slice(3);
    await answer(cq.id);
    let car: FleetCar | null = null;
    try {
      car = await getCarById(p, carId);
    } catch (e) {
      console.error("get car:", e);
    }
    if (!car) {
      return edit(chat, msgId, t("❌ Авто не найдено. Выберите снова."), [[btn(t("⬅️ Назад"), "B")]]);
    }
    const screen = await shiftConfirmScreen(p, d, car);
    if ("error" in screen) {
      return edit(chat, msgId, `💳 ${esc(screen.error)}`, [[btn(t("⬅️ Назад"), "B")]]);
    }
    const offer = await resolveShiftOfferForCar(car, d);
    if (offer.carClass) {
      await persistCatalogClass(d.id, {
        carClass: offer.carClass,
        brand: car.brand || d.car_brand,
        model: car.model || d.car_model,
        car: [car.brand, car.model].filter(Boolean).join(" ") || d.car,
        carNumber: car.number || d.car_number,
      });
    }
    await setDialog(cq.from.id, "shift_confirm", {
      car_id: car.id,
      car_class: offer.carClass,
      price: offer.price,
      car_label: carLabel(car),
      city: parseCityCode(d.city),
    });
    const [text, kb] = screen;
    return edit(chat, msgId, text, kb);
  }

  if (data.startsWith("AC|")) {
    const carId = data.slice(3);
    await answer(cq.id);
    let car: FleetCar | null = null;
    try {
      car = await getCarById(p, carId);
    } catch (e) {
      console.error("get car for add:", e);
    }
    if (!car) {
      return edit(chat, msgId, t("❌ Авто не найдено. Выберите снова."), [[btn(t("⬅️ Назад"), "CA")]]);
    }
    const screen = await addCarConfirmScreen(car);
    if ("error" in screen) {
      return edit(chat, msgId, `❌ ${esc(screen.error)}`, [
        [btn(t("🔍 Другой номер"), "CA")],
        [btn(t("⬅️ В кабинет"), "R")],
      ]);
    }
    const resolved = resolveClassFromCar(
      car.brand, car.model, undefined, undefined, carLabel(car),
    );
    await setDialog(cq.from.id, "add_car_confirm", {
      car_id: car.id,
      car_class: resolved.carClass,
      car_label: carLabel(car),
    });
    const [text, kb] = screen;
    return edit(chat, msgId, text, kb);
  }

  if (data === "ACY") {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "add_car_confirm") {
      return answer(cq.id, t("Сначала найдите авто по номеру"), true);
    }
    const carId = String(dialog.payload.car_id || "");
    const carClass = dialog.payload.car_class as CarClass | undefined;
    if (!carId || !carClass || !CAR_CLASSES.includes(carClass)) {
      await clearDialog(cq.from.id);
      return answer(cq.id, t("Данные устарели — найдите авто снова"), true);
    }
    await answer(cq.id, t("⏳ Привязываю авто…"));
    let car: FleetCar | null = null;
    try {
      car = await getCarById(p, carId);
    } catch (e) {
      console.error("get car before add:", e);
    }
    if (!car) {
      await clearDialog(cq.from.id);
      return edit(chat, msgId, t("❌ Авто не найдено в парке."), [[btn(t("⬅️ В кабинет"), "R")]]);
    }
    try {
      await bindCarToDriver(p, d.id, carId);
    } catch (e) {
      console.error("bind car add:", e);
      const bound = await driverBoundCar(p, d.id);
      if (!bound || bound.id !== carId) {
        await clearDialog(cq.from.id);
        return edit(
          chat,
          msgId,
          t("❌ Не удалось привязать авто. Обратитесь к диспетчеру."),
          [[btn(t("🔍 Другой номер"), "CA")], [btn(t("⬅️ В кабинет"), "R")]],
        );
      }
    }
    try {
      await persistDriverCarFromFleet(d.id, car, carClass);
    } catch (e) {
      console.error("persist car add:", e);
    }
    await clearDialog(cq.from.id);
    d = await refresh(p, d);
    const [text, kb] = await cabinet(p, d, link);
    return edit(
      chat,
      msgId,
      t("✅ Авто добавлено: <b>{0}</b> · класс <b>{1}</b>", esc(carLabel(car)), esc(classLabel(carClass))) +
        "\n\n" + text,
      kb,
    );
  }

  if (data === "Y") return buyShift(cq, p, d, link);

  if (data === "X") {
    const contract = await getContract(d.id);
    if (!unlocked(link, contract)) return answer(cq.id, t("Нет доступа к смене"), true);
    const shift = await activeShift(d.id);
    if (!shift) {
      await answer(cq.id, t("Смена не подключена"));
    } else if (Date.now() < Date.parse(shift.min_end_at)) {
      return answer(cq.id, t("🔒 Отключить можно с {0}", fmt(shift.min_end_at)), true);
    } else {
      await answer(cq.id);
      return edit(chat, msgId, t("⛔ <b>Отключить смену?</b>\n\nДеньги за смену не возвращаются."),
        [[btn(t("✅ Отключить"), "XY"), btn(t("❌ Отмена"), "R")]]);
    }
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId, text, kb);
  }

  if (data === "XY") {
    const shift = await activeShift(d.id);
    if (shift && Date.now() < Date.parse(shift.min_end_at)) {
      return answer(cq.id, t("🔒 Отключить можно с {0}", fmt(shift.min_end_at)), true);
    }
    if (shift) {
      await sb.from("shifts").update({
        status: "ended",
        ended_at: new Date().toISOString(),
        ended_reason: "водитель отключил",
        next_charge_at: null,
      }).eq("id", shift.id);
      try {
        await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, { preferShift: false });
      } catch (e) {
        console.error("shift off work rule:", d.id, e);
      }
    }
    await answer(cq.id, t("Смена отключена"));
    const [text, kb] = await cabinet(p, d, link);
    return edit(
      chat,
      msgId,
      t("✅ <b>Смена отключена.</b> Условия работы: <b>{0}%</b>.", SHIFT_OFF_PARK_PERCENT) + "\n\n" + text,
      kb,
    );
  }

  await answer(cq.id);
}

async function onCreateCarCallback(
  cq: any,
  p: Park,
  d: Driver,
  link: Link,
  staff: Staff | null,
) {
  const chat = cq.message.chat.id as number;
  const msgId = cq.message.message_id as number;
  const data = String(cq.data || "");
  const dialog = await getDialog(cq.from.id);
  const payload = { ...(dialog?.payload || {}) } as Record<string, unknown>;

  if (data.startsWith("CCN|")) {
    const purpose = data.slice(4) === "shift" ? "shift" : "add";
    const plate = normalizePlate(String(payload.plate || ""));
    if (!plate) {
      await answer(cq.id, t("Сначала введите госномер"), true);
      await setDialog(
        cq.from.id,
        purpose === "shift" ? "shift_car_search" : "add_car_plate",
        purpose === "shift"
          ? { city: parseCityCode(String(payload.city || d.city || "spb")) }
          : {},
      );
      return send(chat, plateSearchPrompt(), driverKb(!!staff));
    }
    payload.purpose = purpose;
    payload.plate = plate;
    await answer(cq.id);
    await setDialog(cq.from.id, "add_car_create_letter", payload);
    return askCreateCarLetter(chat, plate);
  }

  if (!dialog || !String(dialog.step || "").startsWith("add_car")) {
    return answer(cq.id, t("Начните с поиска по номеру"), true);
  }

  if (data === "CCBR") {
    await answer(cq.id);
    delete payload.car_brand;
    delete payload.car_model;
    delete payload.car_class;
    delete payload.brand_letter;
    await setDialog(cq.from.id, "add_car_create_letter", payload);
    return askCreateCarLetter(chat, String(payload.plate || ""));
  }

  if (data.startsWith("CCLT|")) {
    const letter = data.slice(5);
    await answer(cq.id);
    payload.brand_letter = letter;
    await setDialog(cq.from.id, "add_car_create_brand", payload);
    return askCreateCarBrand(chat, letter, 0);
  }

  if (data.startsWith("CCBL|")) {
    const parts = data.split("|");
    const letter = parts[1] || String(payload.brand_letter || "");
    const page = Number(parts[2] || 0) || 0;
    await answer(cq.id);
    await setDialog(cq.from.id, "add_car_create_brand", { ...payload, brand_letter: letter });
    return askCreateCarBrand(chat, letter, page);
  }

  if (data.startsWith("CCB|")) {
    const parts = data.split("|");
    const letter = parts[1] || "";
    const idx = Number(parts[2]);
    const brands = brandsForLetter(letter);
    const brand = brands[idx];
    if (!brand) return answer(cq.id, t("Марка не найдена"), true);
    await answer(cq.id, brand);
    payload.brand_letter = letter;
    payload.car_brand = brand;
    delete payload.car_model;
    delete payload.car_class;
    await setDialog(cq.from.id, "add_car_create_model", payload);
    return askCreateCarModel(chat, brand, 0);
  }

  if (data.startsWith("CCML|")) {
    const page = Number(data.slice(5)) || 0;
    const brand = String(payload.car_brand || "");
    if (!brand) return answer(cq.id, t("Сначала марка"), true);
    await answer(cq.id);
    return askCreateCarModel(chat, brand, page);
  }

  if (data.startsWith("CCM|")) {
    const idx = Number(data.slice(4));
    const brand = String(payload.car_brand || "");
    const models = listModelsForBrand(brand);
    const row = models[idx];
    if (!row) return answer(cq.id, t("Модель не найдена"), true);
    await answer(cq.id, row.model);
    payload.car_brand = row.brand;
    payload.car_model = row.model;
    payload.car_class = row.default_class;
    await setDialog(cq.from.id, "add_car_year", payload);
    return send(chat,
      `✅ ${esc(row.brand)} ${esc(row.model)} · ${esc(classLabel(row.default_class))}\n\n` +
      t("📅 Введите <b>год выпуска</b> (как в СТС), например <code>2018</code>:"));
  }

  if (data.startsWith("CCCOL|")) {
    const idx = Number(data.slice(6));
    const color = CAR_COLORS[idx];
    if (!color) return answer(cq.id, t("Цвет не найден"), true);
    await answer(cq.id, t(color));
    payload.color = color;
    await setDialog(cq.from.id, "add_car_vin", payload);
    return send(chat,
      t("🔢 Введите <b>VIN</b> (11–17 символов, латиница/цифры):\nПример: <code>XW8ZZZ61ZHG012345</code>"));
  }

  if (data.startsWith("CCTR|")) {
    const code = data.slice(5) as Transmission;
    if (!TRANSMISSIONS.some((t) => t.code === code)) {
      return answer(cq.id, t("Неизвестная КПП"), true);
    }
    await answer(cq.id, t(transmissionLabel(code)));
    payload.transmission = code;
    await setDialog(cq.from.id, "add_car_fuel", payload);
    return askCreateCarFuel(chat);
  }

  if (data.startsWith("CCFU|")) {
    const code = data.slice(5) as FuelType;
    if (!FUEL_TYPES.some((t) => t.code === code)) {
      return answer(cq.id, t("Неизвестное топливо"), true);
    }
    await answer(cq.id, t(fuelLabel(code)));
    payload.fuel_type = code;
    await setDialog(cq.from.id, "add_car_create_confirm", payload);
    return edit(chat, msgId, createCarSummary(payload), [
      [btn(t("✅ Создать и привязать"), "CCY"), btn(t("❌ Отмена"), "R")],
    ]);
  }

  if (data === "CCY") {
    if (!dialog || dialog.step !== "add_car_create_confirm") {
      return answer(cq.id, t("Сначала заполните данные авто"), true);
    }
    const plate = normalizePlate(String(payload.plate || ""));
    const brand = String(payload.car_brand || "");
    const model = String(payload.car_model || "");
    const color = String(payload.color || "");
    const year = Number(payload.year);
    const vin = normalizeVin(String(payload.vin || ""));
    const sts = normalizeSts(String(payload.sts || ""));
    const transmission = String(payload.transmission || "") as Transmission;
    const fuelType = String(payload.fuel_type || "") as FuelType;
    const carClass = payload.car_class as CarClass | undefined;
    if (
      !plate || !brand || !model || !color || !year || !vin || !sts ||
      !TRANSMISSIONS.some((t) => t.code === transmission) ||
      !FUEL_TYPES.some((t) => t.code === fuelType) ||
      !carClass || !CAR_CLASSES.includes(carClass)
    ) {
      await clearDialog(cq.from.id);
      return answer(cq.id, t("Данные неполные — начните снова"), true);
    }
    await answer(cq.id, t("⏳ Создаю авто в Яндекс Про…"));
    let vehicleId = "";
    try {
      // если успели завести вручную — переиспользуем
      const existing = await findCarsByPlate(p, plate);
      const exact = existing.find((c) => normalizePlate(c.number || "") === plate) || existing[0];
      if (exact) {
        vehicleId = exact.id;
      } else {
        const created = await createCarInFleet(p, {
          plate,
          brand,
          model,
          color,
          year,
          vin,
          registrationCertificate: sts,
          transmission,
          fuelType,
          carClass,
        });
        vehicleId = created.vehicle_id;
      }
    } catch (e) {
      console.error("create car:", e);
      return edit(chat, msgId,
        t("❌ Не удалось создать авто в Fleet.") + "\n\n" +
        t("Проверьте VIN/СТС/цвет или обратитесь к диспетчеру."),
        [[btn(t("🔍 Другой номер"), "CA")], [btn(t("⬅️ В кабинет"), "R")]]);
    }

    try {
      await bindCarToDriver(p, d.id, vehicleId);
    } catch (e) {
      console.error("bind after create:", e);
      const bound = await driverBoundCar(p, d.id);
      if (!bound || bound.id !== vehicleId) {
        await clearDialog(cq.from.id);
        return edit(chat, msgId,
          t("Авто создано, но привязка не удалась. Обратитесь к диспетчеру."),
          [[btn(t("⬅️ В кабинет"), "R")]]);
      }
    }

    const car: FleetCar = {
      id: vehicleId,
      brand,
      model,
      number: plate,
      category: [carClass],
    };
    try {
      await persistDriverCarFromFleet(d.id, car, carClass);
    } catch (e) {
      console.error("persist after create:", e);
    }
    await clearDialog(cq.from.id);

    const purpose = String(payload.purpose || "add");
    if (purpose === "shift") {
      const screen = await shiftConfirmScreen(p, d, car);
      if ("error" in screen) {
        d = await refresh(p, d);
        const [text, kb] = await cabinet(p, d, link);
        return edit(chat, msgId,
          t("✅ Авто создано и привязано: <b>{0}</b> · {1}", esc(carLabel(car)), esc(classLabel(carClass))) + "\n" +
          t("⚠️ Смена: {0}", esc(screen.error)) + "\n\n" + text,
          kb);
      }
      const offer = await resolveShiftOfferForCar(car);
      await setDialog(cq.from.id, "shift_confirm", {
        car_id: car.id,
        car_class: offer.carClass,
        price: offer.price,
        car_label: carLabel(car),
        city: parseCityCode(String(payload.city || d.city || "spb")),
      });
      const [text, kb] = screen;
      return edit(chat, msgId,
        t("✅ Авто создано и привязано.") + "\n\n" + text,
        kb);
    }

    d = await refresh(p, d);
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId,
      t("✅ Авто создано в парке и привязано: <b>{0}</b> · класс <b>{1}</b>", esc(carLabel(car)), esc(classLabel(carClass))) +
      "\n\n" + text,
      kb);
  }

  return answer(cq.id);
}

async function buyShift(cq: any, p: Park, d: Driver, link: Link) {
  const chat = cq.message.chat.id as number;
  const msgId = cq.message.message_id as number;
  const contract = await getContract(d.id);
  if (!unlocked(link, contract)) return answer(cq.id, t("Нужен подписанный договор"), true);

  const dialog = await getDialog(cq.from.id);
  if (!dialog || dialog.step !== "shift_confirm") {
    return answer(cq.id, t("Сначала выберите авто"), true);
  }
  const carId = String(dialog.payload.car_id || "");
  let carClass = dialog.payload.car_class as CarClass | undefined;
  let price = Number(dialog.payload.price);
  if (!carId || !carClass || !CAR_CLASSES.includes(carClass) || !(price > 0)) {
    await clearDialog(cq.from.id);
    return answer(cq.id, t("Данные устарели — выберите авто снова"), true);
  }

  if (await activeShift(d.id)) {
    await clearDialog(cq.from.id);
    await answer(cq.id, t("Смена уже подключена"));
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId, text, kb);
  }
  d = await refresh(p, d);
  if (isCatalogLocked(d)) {
    const catalog = await classShiftPrice(d.car_class);
    if (catalog != null && catalog > 0) {
      carClass = d.car_class;
      price = catalog;
    }
  }
  if (!carClass || !CAR_CLASSES.includes(carClass)) {
    await clearDialog(cq.from.id);
    return answer(cq.id, t("Данные устарели — выберите авто снова"), true);
  }
  const fleetLabel = CAR_CLASS_LABEL[carClass];
  if (!canAffordShiftCharge(d.balance, price)) {
    if (isBelowShiftBalanceFloor(d.balance)) {
      try {
        await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, { preferShift: false });
      } catch (e) {
        console.error("below floor work rule on buy:", d.id, e);
      }
      return answer(
        cq.id,
        t("Пополните баланс: на счёте {0}, лимит смены {1}. Условия переключены на {2}%.",
          money(d.balance), money(SHIFT_BALANCE_FLOOR), SHIFT_OFF_PARK_PERCENT),
        true,
      );
    }
    return answer(
      cq.id,
      t("Недостаточно средств с учётом лимита {0}: баланс {1}, смена {2}. Пополните баланс.",
        money(SHIFT_BALANCE_FLOOR), money(d.balance), money(price)),
      true,
    );
  }

  const now = new Date();
  const nextCharge = nextShiftChargeAt(now);
  // Снять зависшие pending (падение Edge / таймаут до failed), иначе unique shifts_one_open.
  await sb.from("shifts").update({
    status: "failed",
    ended_at: now.toISOString(),
    ended_reason: "зависшая покупка",
    error: "auto-fail stale pending before retry",
    next_charge_at: null,
  }).eq("driver_id", d.id).eq("status", "pending");

  const { data: shift, error } = await sb.from("shifts").insert({
    driver_id: d.id, park_id: p.id, price, status: "pending", telegram_id: cq.from.id,
    started_at: now.toISOString(),
    min_end_at: new Date(now.getTime() + MIN_DAYS * 86400_000).toISOString(),
    charge_count: 0,
    last_charged_at: null,
    next_charge_at: nextCharge.toISOString(),
  }).select().single();
  if (error || !shift) {
    console.error("shift insert:", error);
    const msg = String(error?.message || error?.code || "unknown");
    const isBusy = /shifts_one_open|duplicate key|unique/i.test(msg);
    return answer(
      cq.id,
      isBusy
        ? t("Покупка уже обрабатывается или смена уже активна. Обновите кабинет.")
        : t("Не удалось создать смену. Обратитесь к диспетчеру."),
      true,
    );
  }
  await answer(cq.id, t("⏳ Включаю смену…"));

  try {
    await bindCarToDriver(p, d.id, carId);
  } catch (e) {
    console.error("bind car before shift:", e);
    // если уже привязано к этому водителю — ок; иначе отменим
    const bound = await driverBoundCar(p, d.id);
    if (!bound || bound.id !== carId) {
      await sb.from("shifts").update({
        status: "failed", error: `bind: ${String(e).slice(0, 400)}`,
      }).eq("id", shift.id);
      await clearDialog(cq.from.id);
      return edit(chat, msgId,
        t("❌ Не удалось привязать авто к профилю. Выберите другое или обратитесь к диспетчеру."),
        [[btn(t("⬅️ Выбрать авто"), "B")]]);
    }
  }
  try {
    const boundCar = await getCarById(p, carId);
    if (boundCar) await persistDriverCarFromFleet(d.id, boundCar, carClass);
  } catch (e) {
    console.error("persist car on shift buy:", e);
  }

  try {
    try {
      await ensureShiftBalanceLimit(p, d.id);
    } catch (e) {
      console.error("shift balance_limit before charge:", d.id, e);
    }
    await chargeDriver(
      p, d, price,
      `Смена Интерсити 2 (${fleetLabel}), день 1/${MIN_DAYS}, ${fmt(now.toISOString())}`,
      shiftChargeIdempotency(shift.id, now),
    );
    try {
      await restoreCashlessBalanceLimitIfNeeded(sb, p, d.id);
    } catch (e) {
      console.error("restore cashless after shift buy charge:", d.id, e);
    }
  } catch (e) {
    console.error("списание смены:", e);
    await sb.from("shifts").update({ status: "failed", error: String(e).slice(0, 500) }).eq("id", shift.id);
    await clearDialog(cq.from.id);
    return edit(
      chat,
      msgId,
      t("❌ Не удалось оплатить смену. Обратитесь к диспетчеру."),
      [[btn(t("⬅️ В кабинет"), "R")]],
    );
  }
  await sb.from("shifts").update({
    status: "active",
    charge_count: 1,
    last_charged_at: now.toISOString(),
    next_charge_at: nextCharge.toISOString(),
  }).eq("id", shift.id);
  d = { ...d, balance: d.balance - price };
  const carMeta = await getCarById(p, carId).catch(() => null);
  const driverPatch: Record<string, unknown> = { balance: d.balance };
  if (carMeta) {
    driverPatch.car = [carMeta.brand, carMeta.model].filter(Boolean).join(" ") || null;
    driverPatch.car_number = carMeta.number ?? null;
    driverPatch.car_brand = carMeta.brand ?? d.car_brand ?? null;
    driverPatch.car_model = carMeta.model ?? d.car_model ?? null;
  }
  // класс смены из dialog (catalog) — фиксируем, sync не сможет перебить
  if (carClass && CAR_CLASSES.includes(carClass)) {
    driverPatch.car_class = carClass;
    driverPatch.car_class_source = "catalog";
  }
  // Город мог выбрать на шаге SCY|; fallback — уже сохранённый drivers.city.
  const dialogCity = parseCityCode(
    String(dialog.payload.city || d.city || "spb"),
  );
  if (d.city !== dialogCity) {
    driverPatch.city = dialogCity;
  }
  await sb.from("drivers").update(driverPatch).eq("id", d.id);
  d = { ...d, city: dialogCity };
  // Москва → 8% («8 смена»), СПб/другой → 6% («6 смена»). Только после оплаты смены.
  const shiftPct = parkPercentForCity(dialogCity);
  let workPctNote = `${shiftPct}%`;
  try {
    await setDriverWorkPercent(sb, p, d.id, shiftPct, { preferShift: true });
    try {
      await restoreCashlessBalanceLimitIfNeeded(sb, p, d.id);
    } catch (e) {
      console.error("restore cashless after shift buy work rule:", d.id, e);
    }
  } catch (e) {
    console.error("shift on work rule:", d.id, e);
    workPctNote = t("{0}% (не удалось сменить в Fleet — диспетчер)", shiftPct);
  }
  await clearDialog(cq.from.id);
  const [text, kb] = await cabinet(p, d, link);
  const carName = carMeta ? carLabel(carMeta) : String(dialog.payload.car_label || "");
  return edit(chat, msgId,
    t("✅ <b>Смена включена</b> ({0}).", esc([classLabel(carClass), carName].filter(Boolean).join(" · "))) + "\n" +
    t("Списано сегодня {0}; дальше — ежедневно с 23:58 МСК до {1} дней.", money(price), MIN_DAYS) + "\n" +
    t("Условия работы: <b>{0}</b>.", esc(workPctNote)) + "\n\n" + text,
    kb);
}

async function ensureBotSettings() {
  if (settings) return;
  const { data, error } = await sb.rpc("i2_bot_settings").single();
  if (error || !data) throw new Error("not configured");
  settings = data as { token: string; webhook_secret: string };
}

function taskSecretOk(secret: string): boolean {
  const billing = Deno.env.get("INTERCITY2_BILLING_SECRET") || "";
  const webhook = settings?.webhook_secret || "";
  return !!secret && (secret === billing || (!!webhook && secret === webhook));
}

async function processShiftReport() {
  const p = await park();
  if (!p) throw new Error("no park");
  const text = await buildShiftReport(sb, p.id, 12);
  const ids = await listStaffTelegramIds(sb);
  for (const chatId of ids) {
    try {
      await send(chatId, text);
    } catch (e) {
      console.error("shift report send:", chatId, e);
    }
  }
  return { staff: ids.length };
}

async function processImportActiveShifts(p: Park, dryRun: boolean): Promise<ImportResult> {
  return importActiveFleetShifts({
    sb,
    park: p,
    helpers: { nextMoscowMidnight, moscowDateKey },
    fleetPost: fleet,
    resolveClassPrice: async (driverId) => {
      try {
        const offer = await resolveShiftOffer(p, driverId);
        if (offer.price && offer.carClass) {
          return { price: offer.price, carClass: offer.carClass, label: offer.label };
        }
        // fallback: разбор CRM car «Brand Model» через каталог (без колонки car_class)
        const { data: d } = await sb.from("drivers")
          .select("car")
          .eq("id", driverId)
          .maybeSingle();
        const resolved = resolveClassFromCar(null, null, undefined, undefined, d?.car || "");
        if (resolved.carClass) {
          const price = await classShiftPrice(resolved.carClass);
          return {
            price,
            carClass: resolved.carClass,
            label: CAR_CLASS_LABEL[resolved.carClass],
          };
        }
        return { price: offer.price, carClass: offer.carClass, label: offer.label };
      } catch (e) {
        console.error("resolveClassPrice import:", driverId, e);
        return { price: null, carClass: null, label: "—" };
      }
    },
    dryRun,
    sampleLimit: 20,
  });
}

/** Keep next_charge_at visible while paused (schedule listed, no charge). */
async function isShiftBillingPaused(): Promise<boolean> {
  const { data, error } = await sb.rpc("i2_shift_billing_paused");
  if (error) {
    console.error("i2_shift_billing_paused:", error.message);
    return false;
  }
  return data === true;
}

/**
 * Ежедневные списания смен (cron с 23:58 МСК): только source=bot, пока status=active.
 * Лимита 6 дней нет — после 6 водитель может выключить; ended не биллим.
 * source=import никогда не биллим. Пауза: intercity2_shift_billing_paused=1.
 * Пачка SHIFT_BILLING_BATCH + self-continue: большой .limit(100/500) либо
 * режет хвост, либо валит isolate (WORKER_RESOURCE_LIMIT).
 */
const SHIFT_BILLING_BATCH = 20;

async function processShiftBilling(
  p: Park,
  limit = SHIFT_BILLING_BATCH,
): Promise<{ charged: number; ended: number; skipped: number; left: number }> {
  if (await isShiftBillingPaused()) {
    return { charged: 0, ended: 0, skipped: 0, left: 0 };
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const batch = Math.max(1, Math.min(40, limit));
  const { data: due } = await sb.from("shifts")
    .select("*")
    .eq("status", "active")
    .eq("park_id", p.id)
    .eq("source", "bot")
    .lte("next_charge_at", shiftBillingDueBefore(now))
    .order("next_charge_at", { ascending: true })
    .limit(batch);

  // Claim each due row before charging so a parallel cron/continue cannot take it.
  // Lease expires if this isolate dies; the next run retries with the day idempotency key.
  const leaseUntil = new Date(now.getTime() + 6 * 60_000).toISOString();
  const claimed: NonNullable<typeof due> = [];
  for (const row of due || []) {
    const { data: got } = await sb.from("shifts")
      .update({ next_charge_at: leaseUntil })
      .eq("id", row.id)
      .eq("status", "active")
      .eq("park_id", p.id)
      .eq("next_charge_at", row.next_charge_at)
      .select("*")
      .maybeSingle();
    if (got) claimed.push({ ...got, next_charge_at: row.next_charge_at });
  }

  let charged = 0;
  let ended = 0;
  let skipped = 0;

  // Safety net: снять next_charge_at у импортированных (диспетчер), если ещё не очищено.
  const { data: importedDue } = await sb.from("shifts")
    .select("id")
    .eq("status", "active")
    .eq("park_id", p.id)
    .eq("source", "import")
    .not("next_charge_at", "is", null)
    .limit(1000);
  for (const row of importedDue || []) {
    await sb.from("shifts").update({ next_charge_at: null }).eq("id", row.id);
    skipped++;
  }

  for (const row of claimed) {
    if (String(row.source || "") !== "bot") {
      await sb.from("shifts").update({ next_charge_at: null }).eq("id", row.id);
      skipped++;
      continue;
    }
    let price = Number(row.price);
    const count = Number(row.charge_count || 0);

    const { data: d0 } = await sb.from("drivers").select("*").eq("id", row.driver_id).maybeSingle();
    if (!d0) {
      skipped++;
      continue;
    }
    let d = { ...d0, balance: Number(d0.balance) } as Driver;
    d = await refresh(p, d);
    if (isCatalogLocked(d)) {
      const catalog = await classShiftPrice(d.car_class);
      if (catalog != null && catalog > 0) price = catalog;
    }
    if (!(price > 0)) {
      skipped++;
      continue;
    }
    if (Math.abs(price - Number(row.price)) > 0.01) {
      await sb.from("shifts").update({ price })
        .eq("id", row.id)
        .eq("status", "active")
        .eq("park_id", p.id)
        .eq("source", "bot");
    }

    const dayNum = count + 1;
    const endShift = async (reason: string, notify: (translate: typeof t) => string) => {
      await sb.from("shifts").update({
        status: "ended",
        ended_at: nowIso,
        ended_reason: reason,
        next_charge_at: null,
        error: reason.slice(0, 500),
      }).eq("id", row.id);
      ended++;
      const tgId = row.telegram_id ? Number(row.telegram_id) : null;
      if (tgId) {
        try {
          const t = await driverT(tgId);
          await send(tgId, notify(t));
        } catch (e) {
          console.error("shift billing notify:", row.id, e);
        }
      }
    };

    if (isBelowShiftBalanceFloor(d.balance) || !canAffordShiftCharge(d.balance, price)) {
      await endShift(
        "баланс ниже лимита −8000",
        (t) => t("💰 Пополните баланс: на счёте {0}, лимит смены {1}. Смена отключена; условия работы: <b>{2}%</b>.",
          money(d.balance), money(SHIFT_BALANCE_FLOOR), SHIFT_OFF_PARK_PERCENT),
      );
      try {
        await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, { preferShift: false });
      } catch (e) {
        console.error("shift billing floor work rule:", d.id, e);
      }
      continue;
    }

    const idem = shiftChargeIdempotency(String(row.id), now);
    try {
      try {
        await ensureShiftBalanceLimit(p, d.id);
      } catch (e) {
        console.error("shift billing balance_limit:", d.id, e);
      }
      await chargeDriver(
        p, d, price,
        `Смена Интерсити 2 (ежедневно), день ${dayNum}, ${fmt(nowIso)}`,
        idem,
      );
      try {
        await restoreCashlessBalanceLimitIfNeeded(sb, p, d.id);
      } catch (e) {
        console.error("restore cashless after shift billing:", d.id, e);
      }
    } catch (e) {
      console.error("shift billing charge:", row.id, e);
      await endShift(
        "ошибка списания",
        (t) => t("🕐 Смена отключена: не удалось списать {0} (день {1}). Условия: <b>{2}%</b>. Обратитесь к диспетчеру.",
          money(price), dayNum, SHIFT_OFF_PARK_PERCENT),
      );
      try {
        await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, { preferShift: false });
      } catch (e2) {
        console.error("shift billing charge-fail work rule:", d.id, e2);
      }
      continue;
    }

    const newCount = count + 1;
    const next = nextShiftChargeAt(now).toISOString();
    await sb.from("shifts").update({
      charge_count: newCount,
      last_charged_at: nowIso,
      next_charge_at: next,
    }).eq("id", row.id);
    await sb.from("drivers").update({ balance: d.balance - price }).eq("id", d.id);
    charged++;

    const tgId = row.telegram_id ? Number(row.telegram_id) : null;
    if (tgId) {
      try {
        const t = await driverT(tgId);
        const canEnd = newCount >= MIN_DAYS
          ? "\n" + t("✅ Смену можно отключить в кабинете.")
          : "";
        await send(
          tgId,
          t("💳 Списание смены: <b>{0}</b> (день {1}).", money(price), newCount) + "\n" +
            t("Следующее: {0} (с 23:58 МСК).", fmt(next)) +
            canEnd,
        );
      } catch (e) {
        console.error("shift billing receipt:", row.id, e);
      }
    }
  }

  const { count: left } = await sb.from("shifts")
    .select("id", { count: "exact", head: true })
    .eq("status", "active")
    .eq("park_id", p.id)
    .eq("source", "bot")
    .lte("next_charge_at", shiftBillingDueBefore());
  return { charged, ended, skipped, left: left ?? 0 };
}

async function processShiftBillingRun(
  p: Park,
): Promise<{ charged: number; ended: number; skipped: number; left: number }> {
  const started = Date.now();
  let charged = 0;
  let ended = 0;
  let skipped = 0;
  let left = 0;
  let prevLeft = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 12; i++) {
    const one = await processShiftBilling(p, SHIFT_BILLING_BATCH);
    charged += one.charged;
    ended += one.ended;
    skipped += one.skipped;
    left = one.left;
    if (left <= 0) break;
    if (left >= prevLeft && one.charged + one.ended === 0) break;
    prevLeft = left;
    if (Date.now() - started > 70_000) break;
  }
  return { charged, ended, skipped, left };
}

async function continueShiftBillingIfLeft(left: number) {
  if (!(left > 0)) return;
  // enqueue_shift_billing uses the same pg_net path as cron. Self-fetch from the
  // isolate did not arrive, so the tail stayed unpaid after the first batch.
  const { error } = await sb.rpc("enqueue_shift_billing", { p_bot: "i2" });
  if (error) console.error("enqueue_shift_billing:", error.message);
}


// ---------- TP-102 agent dispatch inbox / reply (MAIN only) ----------

async function processDispatchInbox(url: URL) {
  const limit = Number(url.searchParams.get("limit") || "20");
  const olderThan = url.searchParams.get("older_than");
  const { items, total } = await listUnansweredInbox(sb, {
    limit: Number.isFinite(limit) ? limit : 20,
    olderThan: olderThan || null,
  });
  const enriched = [];
  for (const row of items) {
    enriched.push(await inboxItemWithWho(sb, row));
  }
  return { total, count: enriched.length, items: enriched };
}

async function processDispatchThread(url: URL) {
  const messageId = url.searchParams.get("message_id") || "";
  const threadKeyParam = url.searchParams.get("thread_key") || "";
  let threadKey = threadKeyParam;
  let anchor = null as Awaited<ReturnType<typeof getMessage>>;
  if (messageId) {
    anchor = await getMessage(sb, messageId);
    if (!anchor) throw new Error("message not found");
    threadKey = anchor.thread_key;
  }
  if (!threadKey) throw new Error("thread_key or message_id required");
  const messages = await listThreadMessages(sb, threadKey);
  const unanswered = messages.filter((m) => m.direction === "in" && !m.answered_at).length;
  return {
    thread_key: threadKey,
    unanswered,
    messages: messages.map((m) => ({
      id: m.id,
      direction: m.direction,
      body: m.body,
      driver_telegram_id: m.driver_telegram_id,
      driver_id: m.driver_id,
      application_id: m.application_id,
      answered_at: m.answered_at,
      answered_by: m.answered_by,
      created_at: m.created_at,
      media_type: m.media_type ?? null,
      has_photo: !!m.telegram_file_id,
    })),
  };
}

async function processDispatchReply(
  url: URL,
  body: Record<string, unknown>,
) {
  const messageId = String(body.message_id || url.searchParams.get("message_id") || "");
  let text = clipBody(String(body.text || body.body || url.searchParams.get("text") || ""));
  if (!messageId) throw new Error("message_id required");
  if (text.length < 1) throw new Error("text required");

  const prev = await getMessage(sb, messageId);
  if (!prev) throw new Error("message not found");
  if (prev.direction !== "in") {
    // Allow reply anchored on any row in the thread — resolve last inbound if needed.
  }
  const targetTg = Number(prev.driver_telegram_id);
  if (!Number.isFinite(targetTg) || targetTg <= 0) {
    throw new Error("no driver telegram_id");
  }
  // TP-109: Automation may only address the driver of this message_id.
  if (body.driver_telegram_id != null && body.driver_telegram_id !== "") {
    const claimed = Number(body.driver_telegram_id);
    if (Number.isFinite(claimed) && claimed !== targetTg) {
      throw new Error(
        "driver_telegram_id mismatch: reply only to message_id's driver",
      );
    }
  }
  if (body.driver_id != null && body.driver_id !== "" && prev.driver_id) {
    if (String(body.driver_id) !== String(prev.driver_id)) {
      throw new Error("driver_id mismatch: reply only to message_id's driver");
    }
  }

  // TP-109 hard gate: pending approval → never claim shift_off / refund / class.
  let rewrittenForApprovalGate = false;
  let approvalGate: {
    approval_id: string;
    status: string;
    kinds: ApprovalKind[];
  } | null = null;
  try {
    const approval = await getApprovalByMessageId(sb, replyAnchorMessageId(prev));
    if (approval) {
      approvalGate = {
        approval_id: approval.id,
        status: approval.status,
        kinds: approval.kinds,
      };
      if (approval.status === "pending" && textClaimsPrematureOps(text)) {
        text = APPROVAL_PENDING_SAFE_REPLY;
        rewrittenForApprovalGate = true;
      }
      if (
        approval.status !== "confirmed" &&
        shouldDeferAgentWake(approval.kinds) &&
        textClaimsPrematureOps(text)
      ) {
        text = APPROVAL_PENDING_SAFE_REPLY;
        rewrittenForApprovalGate = true;
      }
    } else {
      // No row yet, but inbound itself looks gated — still block premature claims.
      const kinds = classifyDriverRequest(prev.body || "");
      if (shouldDeferAgentWake(kinds) && textClaimsPrematureOps(text)) {
        text = APPROVAL_PENDING_SAFE_REPLY;
        rewrittenForApprovalGate = true;
        approvalGate = {
          approval_id: "",
          status: "pending",
          kinds,
        };
      }
    }
  } catch (e) {
    console.error("dispatch_reply approval gate:", e);
  }

  // Free 6th-day claim: driver gets Alexey's sentence only, whatever the agent drafted.
  let rewrittenForDay6Reply = false;
  try {
    let claimBody = prev.direction === "in" ? (prev.body || "") : "";
    if (!driverClaimsFreeSixthDay(claimBody)) {
      const anchorId = replyAnchorMessageId(prev);
      if (anchorId && anchorId !== prev.id) {
        const anchor = await getMessage(sb, anchorId);
        if (anchor?.direction === "in") claimBody = anchor.body || "";
      }
    }
    if (driverClaimsFreeSixthDay(claimBody)) {
      text = DAY6_FREE_CLAIM_REPLY;
      rewrittenForDay6Reply = true;
    }
  } catch (e) {
    console.error("dispatch_reply day6 wording:", e);
  }

  const replyToId = prev.direction === "in" ? prev.id : (prev.reply_to_id || prev.id);
  let replyTgMsg: number | undefined;
  if (prev.direction === "in" && prev.driver_tg_message_id) {
    replyTgMsg = Number(prev.driver_tg_message_id);
  } else if (prev.driver_tg_message_id) {
    replyTgMsg = Number(prev.driver_tg_message_id);
  }

  const row = await insertMessage(sb, {
    thread_key: prev.thread_key,
    direction: "out",
    body: text,
    driver_telegram_id: targetTg,
    driver_id: prev.driver_id,
    application_id: prev.application_id,
    staff_id: null,
    staff_telegram_id: null,
    reply_to_id: replyToId,
  });

  const driverText = await driverDispatchText(targetTg, text);
  const res = await send(targetTg, driverText, undefined, replyTgMsg);
  const mid = Number(res?.result?.message_id);
  if (Number.isFinite(mid)) {
    try { await updateMessageDriverTgId(sb, row.id, mid); } catch { /* ignore */ }
  }

  const marked = await markThreadAnswered(sb, prev.thread_key, "agent", replyToId);
  try {
    await notifyStaffDispatcherReply(row, { by: "agent" });
  } catch (e) {
    console.error("agent outbound staff notify:", e);
  }
  return {
    reply_id: row.id,
    thread_key: prev.thread_key,
    driver_telegram_id: targetTg,
    marked_answered: marked,
    rewritten_for_approval_gate: rewrittenForApprovalGate || undefined,
    rewritten_for_day6_reply: rewrittenForDay6Reply || undefined,
    approval: approvalGate || undefined,
    execute_allowed: approvalGate
      ? approvalGate.status === "confirmed"
      : true,
    // Guardrail reminder for agents consuming the API.
    guardrails:
      "MAIN only; scope=message_id driver only; " +
      "shift_off/pricing/class/refund ONLY after i2_staff_approvals status=confirmed",
  };
}

/** Anchor inbound UUID for approval lookup (reply may be tied to out-row). */
function replyAnchorMessageId(prev: { id: string; direction: string; reply_to_id?: string | null }): string {
  if (prev.direction === "in") return prev.id;
  return prev.reply_to_id || prev.id;
}

async function processDispatchMark(
  url: URL,
  body: Record<string, unknown>,
) {
  const messageId = String(body.message_id || url.searchParams.get("message_id") || "");
  const threadKeyParam = String(body.thread_key || url.searchParams.get("thread_key") || "");
  const answeredBy = String(body.answered_by || "agent").slice(0, 120);
  let threadKey = threadKeyParam;
  if (messageId) {
    const prev = await getMessage(sb, messageId);
    if (!prev) throw new Error("message not found");
    threadKey = prev.thread_key;
  }
  if (!threadKey) throw new Error("thread_key or message_id required");
  const marked = await markThreadAnswered(sb, threadKey, answeredBy || "agent", messageId || null);
  return { thread_key: threadKey, marked_answered: marked };
}

// ---------- HTTP ----------

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const task = url.searchParams.get("task");

  // Gateway подписки для INCY (без Telegram secret — авторизация HMAC ?t=).
  if (task === "vpn_sub") {
    return handleVpnSub(req, url);
  }

  // Внутренние задачи (cron / ручной вызов / agent inbox TP-102).
  if (
    task === "vpn_billing" || task === "vpn_ip_guard" || task === "vpn_repair" ||
    task === "vpn_issue" || task === "shift_report" || task === "shift_billing" ||
    task === "import_active_shifts" || task === "referral_settle" ||
    task === "driver_referral_settle" ||
    task === "dispatch_inbox" || task === "dispatch_thread" ||
    task === "dispatch_reply" || task === "dispatch_mark" ||
    task === "dispatch_stale_ack"
  ) {
    try {
      await ensureBotSettings();
    } catch {
      return new Response("not configured", { status: 500 });
    }
    const secret = req.headers.get("x-i2-secret") || "";
    if (!taskSecretOk(secret)) return new Response("forbidden", { status: 403 });
    try {
      if (task === "vpn_billing") {
        const p = await park();
        if (!p) return new Response("no park", { status: 500 });
        await processVpnBilling(p);
        return new Response("ok");
      }
      if (task === "vpn_ip_guard") {
        const out = await processVpnIpGuard();
        return new Response(JSON.stringify(out), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (task === "vpn_repair") {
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
            await vpnIssuer.syncPresentation?.(pid);
            const panelUri = String(row.panel_access_uri || row.access_uri || "");
            if (panelUri && !panelUri.includes("task=vpn_sub")) {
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
      }
      if (task === "vpn_issue") {
        const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
        const driverId = String(body.driver_id || url.searchParams.get("driver_id") || "").trim();
        if (!driverId) {
          return new Response(JSON.stringify({ ok: false, error: "driver_id required" }), {
            status: 400,
            headers: { "Content-Type": "application/json" },
          });
        }
        const result = await issueVpnToDriver(driverId);
        return new Response(JSON.stringify(result), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (task === "shift_billing") {
        const p = await park();
        if (!p) return new Response("no park", { status: 500 });
        const result = await processShiftBillingRun(p);
        // Continue through pg_net (same path as cron). Isolate self-fetch did not run.
        if (result.left > 0) await continueShiftBillingIfLeft(result.left);
        return new Response(JSON.stringify({ ok: true, ...result }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (task === "referral_settle") {
        const p = await park();
        if (!p) return new Response("no park", { status: 500 });
        const result = await processReferralSettle(p);
        return new Response(JSON.stringify({ ok: true, ...result }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (task === "driver_referral_settle") {
        const p = await park();
        if (!p) return new Response("no park", { status: 500 });
        const result = await processDriverReferralCron(sb, {
          refresh: async (driverId) => {
            const { data: d0 } = await sb.from("drivers").select("*").eq("id", driverId).maybeSingle();
            if (!d0) return null;
            const fresh = await refresh(p, { ...(d0 as Driver), balance: Number(d0.balance || 0) });
            return { balance: fresh.balance, workStatus: fresh.work_status ?? null };
          },
          notify: notifyDriverReferral,
          credit: (args) => creditDriverReferralFleet(p, args),
          lookupLicense: (id) => fleetDriverLicense(p, id),
        });
        return new Response(JSON.stringify({ ok: true, ...result }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (task === "import_active_shifts") {
        const p = await park();
        if (!p) return new Response("no park", { status: 500 });
        const dryRun = url.searchParams.get("dry_run") !== "0";
        // sync=1 — точечно обновить work_rule_id/% (медленно на всём парке).
        if (url.searchParams.get("sync") === "1") {
          try {
            await syncDriverWorkRulesFromFleet(p);
          } catch (e) {
            console.error("import pre-sync work rules:", e);
          }
        }
        const result = await processImportActiveShifts(p, dryRun);
        return new Response(JSON.stringify(result), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (task === "dispatch_inbox") {
        const result = await processDispatchInbox(url);
        return new Response(JSON.stringify({ ok: true, park: "intercity2", ...result }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (task === "dispatch_thread") {
        const result = await processDispatchThread(url);
        return new Response(JSON.stringify({ ok: true, park: "intercity2", ...result }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (task === "dispatch_reply") {
        const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
        const result = await processDispatchReply(url, body);
        return new Response(JSON.stringify({ ok: true, park: "intercity2", ...result }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (task === "dispatch_mark") {
        const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
        const result = await processDispatchMark(url, body);
        return new Response(JSON.stringify({ ok: true, park: "intercity2", ...result }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (task === "dispatch_stale_ack") {
        // Backup: unanswered inbound older than ~30s with no out → first-ack.
        const olderThanSec = Number(url.searchParams.get("older_than_sec") || "30");
        const limit = Number(url.searchParams.get("limit") || "20");
        const stale = await listStaleUnansweredNeedingAck(sb, {
          olderThanSec: Number.isFinite(olderThanSec) ? olderThanSec : 30,
          limit: Number.isFinite(limit) ? limit : 20,
        });
        const results: Array<{ message_id: string; ok: boolean; skipped?: boolean; reply_id?: string }> = [];
        for (const row of stale) {
          try {
            const r = await sendDispatchFirstAck({
              id: row.id,
              thread_key: row.thread_key,
              driver_telegram_id: row.driver_telegram_id,
              driver_id: row.driver_id,
              application_id: row.application_id,
              driver_tg_message_id: row.driver_tg_message_id,
            });
            results.push({ message_id: row.id, ...r });
          } catch (e) {
            console.error("dispatch_stale_ack:", row.id, e);
            results.push({ message_id: row.id, ok: false });
          }
        }
        return new Response(JSON.stringify({
          ok: true,
          park: "intercity2",
          scanned: stale.length,
          results,
        }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      const result = await processShiftReport();
      return new Response(JSON.stringify({ ok: true, ...result }), {
        headers: { "Content-Type": "application/json" },
      });
    } catch (e) {
      console.error(`${task}:`, e);
      return new Response(JSON.stringify({
        ok: false,
        error: String(e?.message || e).slice(0, 500),
      }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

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
    const from = update.callback_query?.from || update.message?.from;
    const tgId = Number(from?.id);
    const language = Number.isFinite(tgId) ? await readLanguage(sb, tgId) : null;
    await withLanguage(language, async () => {
      if (update.callback_query) await onCallback(update.callback_query);
      else if (update.message) await onMessage(update.message);
    });
  } catch (e) {
    console.error("ошибка обработки:", e);
  }
  return new Response("ok");
});
