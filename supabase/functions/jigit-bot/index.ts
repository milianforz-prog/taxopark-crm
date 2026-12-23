import { answerMatchesLanguage, askDispatcherGrok, buildDecision, cashlessDoneNotice, detectReplyLanguage, needsStaff, photoBurstSkip, waitNotice } from "./dispatcher.ts";
import { factAnswer, factTopic } from "./dispatcher_facts.ts";
import { refundDuplicateCharge } from "./refund.ts";
import { checkPrice } from "./price_check.ts";
import { isPriceCheck } from "./approval_actions.ts";
import { askGrok, config as grokConfig } from "./bridge.ts";
import { safeQuestion } from "./protocol.ts";
import { approvalIntent, receipt } from "./approval_actions.ts";
// Telegram-бот парка «Джигит» (отдельный от driver-bot).
// Смена · регистрация с трудовым договором · VPN 249 ₽/мес.
// Деплой/setWebhook не входят в эту задачу — только код.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { defaultContractDates } from "./contract/employer.ts";
import { generateContractFiles } from "./contract/generate.ts";
import { addStaffMember, buildShiftReport, BTN_ADMIN, BTN_DRIVER, BTN_STAFF_HOME, BTN_STAFF_TEAM, CAR_CLASS_LABEL, CAR_CLASSES, CITY_LABEL, contractInfo, EMP_LABEL, listStaffTelegramIds, loadStaff, markContractSignedWithFile, notifyDriverSigned, PARK_PERCENTS, parseWorkRulePercent, removeStaffMember, SB_ROW_PAGE, setClassPrice, staffAppCard, staffAppsPage, staffBotRegsPage, staffBulkDriversPage, staffContractsPage, staffDriverCard, staffDriverCarClassConfirm, staffDriverCarClassPicker, staffDriverEndShiftConfirm, staffDriverEnableShiftCity, staffDriverEnableShiftConfirm, staffDriverWorkRuleConfirm, staffEndShiftByDriver, SHIFT_MIN_PAID_DAYS, STAFF_WORK_RULE_PERCENTS, staffDriverSearch, staffDriversPage, staffHome, staffKeyboard, staffPricesPage, staffReferralPage, staffReportPeriodPage, staffReportsHome, staffSection, staffShiftRosterPage, staffShiftsPage, staffTariffDriversPage, staffTariffsHome, staffTeamPage, staffVpnPage, staffWorkingPage, FLEET_LIVE_STATUS, isFleetOnline, onlineOnOrder, summarizeOnline } from "./staff.ts";
import { APPROVAL_PENDING_SAFE_REPLY, APPROVAL_REJECT_DRIVER_TEXT, classifyDriverRequest, decideApproval, getApproval, getApprovalByMessageId, insertApproval, shouldDeferAgentWake, staffApprovalCard, staffApprovalNotifyKb, staffApprovalNotifyText, staffApprovalsPage, textAsksWithdrawalRetry, textClaimsPrematureOps, textRefusesMoneyRefund, WITHDRAWAL_MINUTE_REPLY } from "./approvals.ts";
import { BTN_LANGUAGE, currentLanguage, isLanguage, languageKeyboard, languagePrompt, localizeOutgoing, needsLanguageChoice, readLanguage, replyAliases, saveLanguage, t, translator, withLanguage } from "./i18n/index.ts";
import { acceptTypedInviteCode, clearInviteChoice, createDriverReferral, driverInviteScreen, ensureDriverInviteCode, inviteShareText, inviteStepView, keepLinkedInviteCode, keptInviteFields, markDriverReferralApproved, processDriverReferralCron, retireReplacedDriverReferrals, settleDriverReferralsForInvitee, staffDecideDriverInvite, staffDriverInviteCard, staffDriverInvitesPage } from "./driver_referral.ts";
import { DRIVER_REFERRAL_FLEET_AMOUNT, normalizeInviteCode } from "./driver_referral_rules.ts";
import { buildReportXlsx, REPORT_KIND_LABEL, REPORT_PERIOD_LABEL } from "./reports_xlsx.ts";
import { clipBody, composePromptDriver, composePromptStaff, DISPATCH_FIRST_ACK_TEXT, getMessage, insertMessage, listStaleUnansweredNeedingAck, listThreadMessages, listUnansweredInbox, recentPhotoFileIds, driverRepliesPaused, loadDispatchAutoAckConfig, markThreadAnswered, notifyAgentWebhook, staffOutboundNotifyKb, staffOutboundNotifyText, threadHasRecentFirstAck, resolveApplicationTarget, resolveDriverTelegram, staffDriverThreadCard, staffInboundNotifyKb, staffInboundNotifyText, staffMessageCard, staffMessagesPage, threadKeyForApplication, threadKeyForDriverTg, updateMessageDriverTgId, updateMessageNotifyId } from "./messages.ts";
import { createVpnIssuer } from "./vpn/index.ts";
import { canAffordShiftCharge, createDriverInPark, ensureShiftBalanceLimit, findInFleetByLicense, findInParkByPhone, fleetLicenseError, isBelowShiftBalanceFloor, listWorkRules, NEW_DRIVER_PARK_PERCENT, parkPercentForCity, setDriverCarClass, enableExpressCategory, setDriverWorkPercent, SHIFT_BALANCE_FLOOR, SHIFT_OFF_PARK_PERCENT, resolveWorkRuleByPercent, SHIFT_ON_PARK_PERCENT, toFleetPhone, upsertCrmDriverFromFleet } from "./park_add.ts";
import { issueOtp, smsAuthDisabled, smsConfigured, verifyOtp } from "./sms_otp.ts";
import { catalogMeta, classForYear, formatCatalogClass, listCatalogBrands, listModelsForBrand, normalizeCarToken, resolveClassFromCar, seedCarCatalog } from "./car_catalog.ts";
import { CAR_COLORS, createCarInFleet, FUEL_TYPES, fuelLabel, isValidSts, isValidVin, normalizePlate, normalizeSts, normalizeVin, parseCarYear, TRANSMISSIONS, transmissionLabel } from "./car_create.ts";
import { formatImportReport, importActiveFleetShifts, countFleetShiftRoster, loadFleetShiftRoster } from "./import_shifts.ts";
import { PROFILE_JPEG_B64 } from "./profile_photo.ts";
const FLEET = "https://fleet-api.taxi.yandex.net";
const MIN_DAYS = 6;
// Day one is charged immediately. Count elapsed hours, not payments.
function selfEndAt(startedAt) {
  return Date.parse(startedAt) + MIN_DAYS * 24 * 60 * 60 * 1000;
}
function canSelfEndShift(startedAt, now = Date.now()) {
  return now >= selfEndAt(startedAt);
}
function selfEndLabel(startedAt) {
  const ms = selfEndAt(startedAt);
  return Number.isFinite(ms) ? fmt(new Date(ms).toISOString()) + " МСК" : "—";
}
const VPN_PRICE = 249;
/** Плата за подключение нового водителя (path=new) при approve заявки. */ const CONNECT_FEE = 3000;
const TZ = "Europe/Moscow";
const CLASS_RANK = {
  econom: 1,
  minivan: 6,
  comfort: 2,
  comfort_plus: 3,
  business: 4,
  premier: 5,
  ultima: 6
};
const sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: {
    persistSession: false
  }
});
function parseCityCode(raw) {
  return raw === "msk" || raw === "other" || raw === "spb" ? raw : "spb";
}
const BRAND_PAGE = 10;
const MODEL_PAGE = 8;
function catalogBrandLetters() {
  const set = new Set();
  for (const b of listCatalogBrands()){
    const ch = String(b || "").trim().charAt(0).toUpperCase();
    if (ch) set.add(ch);
  }
  return [
    ...set
  ].sort((a, b)=>a.localeCompare(b, "en"));
}
function brandsForLetter(letter) {
  const L = String(letter || "").toUpperCase();
  return listCatalogBrands().filter((b)=>b.charAt(0).toUpperCase() === L);
}
let settings = null;
let cachedBotUsername = null;
const vpnIssuer = createVpnIssuer();
async function getBotUsername() {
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
/** Достаёт referral из payload диалога / start-параметра. */ function referralFromPayload(payload) {
  if (!payload) return {
    referrer_staff_id: null,
    referral_code_used: null,
    start_payload: null
  };
  return {
    referrer_staff_id: payload.referrer_staff_id ? String(payload.referrer_staff_id) : null,
    referral_code_used: payload.referral_code_used ? String(payload.referral_code_used) : null,
    start_payload: payload.start_payload ? String(payload.start_payload) : null
  };
}
async function resolveReferralCode(codeRaw) {
  const code = String(codeRaw || "").trim().toLowerCase();
  if (!code || code.length > 32) return null;
  const { data } = await sb.from("jigit_staff").select("id, referral_code, active").ilike("referral_code", code).eq("active", true).maybeSingle();
  if (!data?.id || !data.referral_code) return null;
  return {
    staff_id: String(data.id),
    code: String(data.referral_code)
  };
}
/** Парсит /start payload: inv_<код водителя> или ref_<код сотрудника>. */ async function referralFromStartArg(startArg) {
  const raw = String(startArg || "").trim();
  if (!raw) return {};
  const inv = raw.match(/^inv[_-]([a-zA-Z0-9]{6})$/i);
  if (inv) {
    return {
      start_payload: raw,
      invite_from_link: true,
      invite_code_prefill: normalizeInviteCode(inv[1])
    };
  }
  const m = raw.match(/^ref[_-]?([a-zA-Z0-9]{2,32})$/i);
  if (!m) return {
    start_payload: raw
  };
  const hit = await resolveReferralCode(m[1]);
  if (!hit) return {
    start_payload: raw
  };
  return {
    start_payload: raw,
    referral_code_used: hit.code,
    referrer_staff_id: hit.staff_id
  };
}
// ---------- Telegram ----------
async function tg(method, params) {
  const res = await fetch(`https://api.telegram.org/bot${settings.token}/${method}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(params)
  });
  const data = await res.json();
  if (!data.ok && !String(data.description).includes("message is not modified")) {
    console.error(`telegram ${method}:`, data.description);
  }
  return data;
}
async function tgForm(method, form) {
  const res = await fetch(`https://api.telegram.org/bot${settings.token}/${method}`, {
    method: "POST",
    body: form
  });
  return res.json();
}
const BOT_DISPLAY_NAME = "Джигит";
const BOT_DESCRIPTION = "Бот таксопарка «Джигит». Кабинет водителя: смена, договор, VPN. Сотрудникам — очереди, водители и реферальная программа.";
function serviceRoleOk(req) {
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.slice(0, 7).toLowerCase() === "bearer " ? auth.slice(7).trim() : "";
  const presented = (req.headers.get("x-profile-key") || bearer).trim();
  const expected = [
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    Deno.env.get("SUPABASE_SECRET_KEY")
  ].map((v)=>(v || "").trim()).filter(Boolean);
  for (const key of expected){
    if (!presented || presented.length !== key.length) continue;
    let diff = 0;
    for(let i = 0; i < presented.length; i++)diff |= presented.charCodeAt(i) ^ key.charCodeAt(i);
    if (diff === 0) return true;
  }
  return false;
}
/** Имя, описание и аватар бота. Токен не возвращается. */ async function applyBotProfile() {
  await ensureBotSettings();
  const nameResp = await tg("setMyName", {
    name: BOT_DISPLAY_NAME
  });
  const descResp = await tg("setMyDescription", {
    description: BOT_DESCRIPTION
  });
  const bytes = Uint8Array.from(atob(PROFILE_JPEG_B64), (c)=>c.charCodeAt(0));
  const form = new FormData();
  form.append("photo", JSON.stringify({
    type: "static",
    photo: "attach://avatar"
  }));
  form.append("avatar", new Blob([
    bytes
  ], {
    type: "image/jpeg"
  }), "avatar.jpg");
  const photoResp = await tgForm("setMyProfilePhoto", form);
  const gotName = await tg("getMyName", {});
  const gotDesc = await tg("getMyDescription", {});
  const me = await tg("getMe", {});
  const err = (r)=>r?.ok ? null : String(r?.description || "telegram error").slice(0, 180);
  return {
    ok: !!(nameResp?.ok && descResp?.ok && photoResp?.ok),
    name_set: !!nameResp?.ok,
    description_set: !!descResp?.ok,
    photo_set: !!photoResp?.ok,
    name: gotName?.result?.name ?? null,
    description: gotDesc?.result?.description ?? null,
    username: me?.result?.username ?? null,
    name_error: err(nameResp),
    description_error: err(descResp),
    photo_error: err(photoResp)
  };
}
const sendPhoto = (chat, fileId, caption, markup)=>{
  const params = {
    chat_id: chat,
    photo: fileId,
    caption: caption.slice(0, 1000),
    parse_mode: "HTML"
  };
  if (markup != null) params.reply_markup = markup;
  return tg("sendPhoto", params);
};
const send = (chat, text, markup, replyToMessageId)=>{
  const lang = currentLanguage();
  const localized = lang && lang !== "ru" ? localizeOutgoing(lang, text) : text;
  const params = {
    chat_id: chat,
    text: localized,
    parse_mode: "HTML",
    disable_web_page_preview: true
  };
  // не слать reply_markup: undefined — и всегда передавать валидную клавиатуру целиком
  if (markup != null) params.reply_markup = markup;
  if (replyToMessageId != null && Number.isFinite(replyToMessageId)) {
    params.reply_to_message_id = replyToMessageId;
    params.allow_sending_without_reply = true;
  }
  return tg("sendMessage", params);
};
const edit = (chat, msg, text, kb)=>tg("editMessageText", {
    chat_id: chat,
    message_id: msg,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: {
      inline_keyboard: kb
    }
  });
const answer = (id, text = "", alert = false)=>tg("answerCallbackQuery", {
    callback_query_id: id,
    text,
    show_alert: alert
  });
const btn = (text, data)=>({
    text,
    callback_data: data
  });
/** Id машины в кнопке оплаты. Старые сообщения с голым «Y» тоже принимаются. */ function payData(carId) {
  const data = `Y|${carId}`;
  return data.length <= 64 ? data : "Y";
}
const BTN_CABINET = "👤 Кабинет";
const BTN_CONTRACT = "📄 Трудовой договор";
const BTN_VPN = "🔐 Получить VPN";
const BTN_DISPATCH = "💬 Связаться с диспетчером";
const BTN_LOGOUT = "🚪 Выйти";
const menuAliases = replyAliases([
  BTN_CABINET,
  BTN_CONTRACT,
  BTN_VPN,
  BTN_DISPATCH,
  BTN_LOGOUT,
  BTN_LANGUAGE
]);
function canonicalMenu(text) {
  const raw = String(text || "").trim();
  return menuAliases.get(raw) || raw;
}
function driverKb(isStaffMember) {
  const rows = [
    [
      {
        text: t(BTN_CABINET)
      },
      {
        text: t(BTN_CONTRACT)
      }
    ],
    [
      {
        text: t(BTN_VPN)
      },
      {
        text: t(BTN_DISPATCH)
      }
    ],
    [
      {
        text: t(BTN_LANGUAGE)
      },
      {
        text: t(BTN_LOGOUT)
      }
    ]
  ];
  if (isStaffMember) rows.push([
    {
      text: BTN_ADMIN
    }
  ]);
  // false: две кнопки делят ряд поровну и не переносятся. Иначе длинное «Связаться с диспетчером» съезжает на свою строку.
  return {
    keyboard: rows,
    resize_keyboard: false,
    is_persistent: true
  };
}
/** Контакт TG — только для whitelist сотрудников / «Мой налог», не для Яндекс Про. */ const BTN_SHARE_PHONE = "📱 Отправить номер телефона";
const PHONE_KB = {
  keyboard: [
    [
      {
        text: BTN_SHARE_PHONE,
        request_contact: true
      }
    ]
  ],
  resize_keyboard: true,
  // keep keyboard until contact shared — one_time hides it after a plain text tap
  one_time_keyboard: false
};
function isSharePhoneLabel(text) {
  const t = text.replace(/\s+/g, " ").trim();
  return t === BTN_SHARE_PHONE || t === "Отправить номер телефона";
}
/** После share contact привязать telegram_id к whitelist-строке (даже если раньше был другой TG). */ async function bindStaffTelegram(staff, tgId) {
  if (!Number.isFinite(tgId) || tgId <= 0) return staff;
  if (Number(staff.telegram_id) === tgId) return staff;
  // unique(telegram_id): освободить этот TG у других строк, затем записать на whitelist.
  await sb.from("jigit_staff").update({
    telegram_id: null
  }).eq("telegram_id", tgId).neq("id", staff.id);
  const { error } = await sb.from("jigit_staff").update({
    telegram_id: tgId
  }).eq("id", staff.id);
  if (error) {
    console.error("bindStaffTelegram:", error.message);
    return staff;
  }
  return {
    ...staff,
    telegram_id: tgId
  };
}
function otpResendKb(purpose) {
  return {
    inline_keyboard: [
      [
        btn("🔄 Отправить код ещё раз", `OTP|${purpose}`)
      ]
    ]
  };
}
const esc = (s)=>String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const money = (x)=>(x < 0 ? "−" : "") + Math.abs(Math.round(x)).toLocaleString("ru-RU").replace(/,/g, " ") + " ₽";
const fmt = (iso)=>new Intl.DateTimeFormat("ru-RU", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(iso)).replace(",", "");
/** Дата YYYY-MM-DD в Europe/Moscow — для идемпотентности дневного списания. */ const moscowDateKey = (d = new Date())=>new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(d);
/** Следующая полуночь Europe/Moscow (МСК = UTC+3, без DST). */ function nextMoscowMidnight(from = new Date()) {
  const mskMin = 3 * 60;
  const shifted = new Date(from.getTime() + mskMin * 60_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1, 0, 0, 0, 0) - mskMin * 60_000);
}
function moscowWall(from) {
  return new Date(from.getTime() + 3 * 3600_000);
}
/** С 23:30 МСК ключ — уже дата полуночи, чтобы 23:58 не списал сутки второй раз. */ function shiftBillingDayKey(when = new Date()) {
  const wall = moscowWall(when);
  const early = wall.getUTCHours() === 23 && wall.getUTCMinutes() >= 30;
  const day = new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() + (early ? 1 : 0)));
  const y = day.getUTCFullYear();
  const m = String(day.getUTCMonth() + 1).padStart(2, "0");
  const d = String(day.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
/** Следующее окно после списания этих суток: 23:58 МСК даты полуночи. */ function nextShiftBillingAt(when = new Date()) {
  const [y, m, d] = shiftBillingDayKey(when).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 20, 58, 0, 0));
}
/** Первое списание после включения: сегодня в 23:58 МСК, если оно ещё впереди, иначе завтра в 23:58. */ function nextShiftDueAfterEnable(from = new Date()) {
  const wall = moscowWall(from);
  const h = wall.getUTCHours();
  const min = wall.getUTCMinutes();
  const y = wall.getUTCFullYear();
  const m = wall.getUTCMonth();
  const d = wall.getUTCDate();
  if (h < 23 || h === 23 && min < 58) {
    return new Date(Date.UTC(y, m, d, 20, 58, 0, 0));
  }
  return new Date(Date.UTC(y, m, d + 1, 20, 58, 0, 0));
}
const fullName = (d)=>[
    d.last_name,
    d.first_name,
    d.middle_name
  ].filter(Boolean).join(" ") || "Водитель";
const STATUS = {
  free: "🟢 свободен",
  busy: "🟡 занят",
  in_order: "🚖 на заказе",
  in_order_free: "🚖 на заказе",
  in_order_busy: "🚖 на заказе",
  offline: "⚫ офлайн"
};
const CONTRACT_STATUS = {
  requested: "запрошен",
  issued: "выдан",
  signed: "подписан"
};
// ---------- данные ----------
const JIGIT_PARK_ID = "bfd2d437-2878-4146-b0e9-0a54fe4febb2";
const JIGIT_FLEET_ID = "0163ea0f13f8494e95d830893dc43321";
const JIGIT_PARK_ONLY = JIGIT_PARK_ID;
async function park() {
  const { data, error } = await sb.rpc("jigit_bot_park");
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  if (row.id !== JIGIT_PARK_ID || row.fleet_park_id !== JIGIT_FLEET_ID) return null;
  return row;
}
async function fleet(p, path, body, extra = {}) {
  const res = await fetch(FLEET + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept-Language": "ru",
      "X-Client-ID": p.client_id,
      "X-API-Key": p.api_key,
      "X-Park-ID": p.fleet_park_id,
      ...extra
    },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Fleet HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}
async function fleetPutQuery(p, path, query) {
  const qs = new URLSearchParams(query).toString();
  const res = await fetch(`${FLEET}${path}?${qs}`, {
    method: "PUT",
    headers: {
      "Accept-Language": "ru",
      "X-Client-ID": p.client_id,
      "X-API-Key": p.api_key,
      "X-Park-ID": p.fleet_park_id
    }
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Fleet HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}
async function refresh(p, d) {
  try {
    const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: {
        park: {
          id: p.fleet_park_id,
          driver_profile: {
            id: [
              d.id
            ]
          }
        }
      },
      fields: {
        account: [
          "balance"
        ],
        driver_profile: [
          "id",
          "work_status"
        ],
        current_status: [
          "status"
        ]
      },
      limit: 1
    });
    const item = resp.driver_profiles?.[0];
    if (!item) return d;
    const fresh = {
      ...d,
      balance: Number(item.accounts?.[0]?.balance ?? d.balance),
      work_status: item.driver_profile?.work_status ?? d.work_status,
      current_status: item.current_status?.status ?? d.current_status
    };
    await sb.from("drivers").update({
      balance: fresh.balance,
      work_status: fresh.work_status,
      current_status: fresh.current_status
    }).eq("id", d.id);
    // Долг подключения покрыт → реферальный payout pending → paid.
    if (fresh.balance >= 0) {
      try {
        await settleReferralPayoutsForDriver(d.id, fresh.balance);
      } catch (e) {
        console.error("referral settle on refresh:", e);
      }
      try {
        await settleDriverReferralsForInvitee(sb, d.id, fresh.balance, fresh.work_status, notifyDriverReferral, (args)=>creditDriverReferralFleet(p, args), (id)=>fleetDriverLicense(p, id));
      } catch (e) {
        console.error("referral settle on refresh:", e);
      }
    }
    return fresh;
  } catch (e) {
    console.error("refresh:", e);
    return d;
  }
}
async function getLink(tgId) {
  const { data } = await sb.from("jigit_telegram").select("*").eq("telegram_id", tgId).maybeSingle();
  if (!data) return null;
  return {
    ...data,
    path: data.path === "new" || data.path === "existing" ? data.path : null
  };
}
async function linkedDriver(tgId) {
  const link = await getLink(tgId);
  if (!link) return null;
  const { data: d } = await sb.from("drivers").select("*").eq("id", link.driver_id).maybeSingle();
  const digits = (s)=>(s || "").replace(/\D/g, "").slice(-10);
  if (!d || d.work_status === "fired" || digits(d.phone) !== digits(link.phone)) {
    await sb.from("jigit_telegram").delete().eq("telegram_id", tgId);
    return null;
  }
  return {
    link,
    driver: {
      ...d,
      balance: Number(d.balance)
    }
  };
}
function pickCarClass(categories) {
  const list = Array.isArray(categories) ? categories.map((c)=>String(c).toLowerCase().replace(/-/g, "_")) : [];
  let best = null;
  for (const c of list){
    let mapped = null;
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
function carLabel(car) {
  return [
    car.brand,
    car.model,
    car.number
  ].filter(Boolean).join(" ") || car.id.slice(0, 8);
}
function normalizeCar(raw) {
  if (!raw?.id) return null;
  const cats = raw.category ?? raw.categories;
  const yearRaw = raw.year;
  const year = typeof yearRaw === "number" ? yearRaw : yearRaw != null && String(yearRaw).match(/^(19|20)\d{2}$/) ? Number(yearRaw) : null;
  return {
    id: String(raw.id),
    brand: raw.brand ? String(raw.brand) : null,
    model: raw.model ? String(raw.model) : null,
    number: raw.number ? String(raw.number) : null,
    year,
    category: Array.isArray(cats) ? cats.map(String) : [],
    status: raw.status ? String(raw.status) : null
  };
}
async function driverBoundCar(p, driverId) {
  try {
    const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: {
        park: {
          id: p.fleet_park_id,
          driver_profile: {
            id: [
              driverId
            ]
          }
        }
      },
      fields: {
        car: [
          "id",
          "brand",
          "model",
          "number",
          "year",
          "category",
          "status"
        ],
        driver_profile: [
          "id"
        ]
      },
      limit: 1
    });
    return normalizeCar(resp.driver_profiles?.[0]?.car);
  } catch (e) {
    console.error("bound car:", e);
    return null;
  }
}
function plateKey(value) {
  return String(value || "").toUpperCase().replace(/[^0-9A-ZА-ЯЁ]/g, "");
}
/** Машины для смены: привязанная в карточке, иначе точное совпадение по госномеру. */ async function carsForShift(p, d) {
  const bound = await driverBoundCar(p, d.id);
  if (bound) return [
    bound
  ];
  const plate = plateKey(d.car_number);
  if (plate.length < 3) return [];
  let found = [];
  try {
    found = await findCarsByPlate(p, String(d.car_number || "").trim());
  } catch (e) {
    console.error("card car search:", e);
    return [];
  }
  const exact = found.filter((c)=>plateKey(c.number) === plate);
  if (exact.length) return exact;
  return found.length === 1 ? found : [];
}
async function findCarsByPlate(p, plate) {
  const text = String(plate || "").trim();
  if (text.length < 3) return [];
  const resp = await fleet(p, "/v1/parks/cars/list", {
    query: {
      park: {
        id: p.fleet_park_id
      },
      text
    },
    fields: {
      car: [
        "id",
        "brand",
        "model",
        "number",
        "year",
        "category",
        "status"
      ]
    },
    limit: 12
  });
  return (resp.cars || []).map((c)=>normalizeCar(c)).filter(Boolean);
}
async function getCarById(p, carId) {
  const resp = await fleet(p, "/v1/parks/cars/list", {
    query: {
      park: {
        id: p.fleet_park_id,
        car: {
          id: [
            carId
          ]
        }
      }
    },
    fields: {
      car: [
        "id",
        "brand",
        "model",
        "number",
        "year",
        "category",
        "status"
      ]
    },
    limit: 1
  });
  return normalizeCar(resp.cars?.[0]);
}
async function bindCarToDriver(p, driverId, carId) {
  await fleetPutQuery(p, "/v1/parks/driver-profiles/car-bindings", {
    park_id: p.fleet_park_id,
    driver_profile_id: driverId,
    car_id: carId
  });
}
/** Записать привязанное Fleet-авто + класс из каталога СПб в CRM `drivers`. */ async function persistDriverCarFromFleet(driverId, car, carClass) {
  const brand = car.brand || null;
  const model = car.model || null;
  const patch = {
    car_brand: brand,
    car_model: model,
    car: [
      brand,
      model
    ].filter(Boolean).join(" ") || null,
    car_number: car.number || null,
    updated_at: new Date().toISOString()
  };
  if (carClass && CAR_CLASSES.includes(carClass)) {
    patch.car_class = carClass;
    patch.car_class_source = "catalog";
  }
  const { error } = await sb.from("drivers").update(patch).eq("id", driverId);
  if (error) throw new Error(`drivers car update: ${error.message}`);
}
function plateSearchPrompt() {
  return "🚗 Введите <b>госномер</b> авто (как в Яндекс Про), например <code>А123ВС777</code> " + "или фрагмент <code>А123ВС</code>.\n\n" + "Если авто уже в парке — привяжем и назначим класс из каталога Яндекс Про (СПб).\n" + "Если нет — заведём новое: марка/модель, год, цвет, VIN, СТС, КПП, топливо.";
}
function plateNotFoundKb(plate, purpose) {
  return [
    [
      btn("🆕 Завести новое авто", `CCN|${purpose}`)
    ],
    [
      btn("🔍 Другой номер", purpose === "add" ? "CA" : "BS")
    ],
    [
      btn("⬅️ Назад", purpose === "add" ? "R" : "B")
    ]
  ];
}
async function plateSearchResultsKb(plate, cars, selectPrefix, againData, backData) {
  const kb = cars.map((c)=>{
    const offerClass = resolveClassFromCar(c.brand, c.model, undefined, undefined, carLabel(c), c.year).carClass;
    const label = offerClass ? CAR_CLASS_LABEL[offerClass] : "?";
    return [
      btn(`${carLabel(c).slice(0, 48)} · ${label}`, `${selectPrefix}|${c.id}`)
    ];
  });
  kb.push([
    btn("🔍 Другой номер", againData)
  ], [
    btn("⬅️ Назад", backData)
  ]);
  return [
    `🔍 Найдено по «${esc(plate)}» — выберите авто:`,
    kb
  ];
}
async function addCarConfirmScreen(car) {
  const resolved = resolveClassFromCar(car.brand, car.model, undefined, undefined, carLabel(car), car.year);
  if (!resolved.carClass) {
    return {
      error: "Марка/модель найдены в парке, но класс по каталогу СПб не определён. " + "Спросите диспетчера или выберите другую машину."
    };
  }
  const text = `🚗 <b>Добавить это авто?</b>\n\n` + `Номер: <b>${esc(car.number || "—")}</b>\n` + `Марка/модель: <b>${esc([
    car.brand,
    car.model
  ].filter(Boolean).join(" ") || "—")}</b>\n` + `Класс (каталог Яндекс Про): <b>${esc(CAR_CLASS_LABEL[resolved.carClass])}</b>\n\n` + `Авто будет привязано к вашему профилю в Яндекс Про и сохранено в кабинете.`;
  return [
    text,
    [
      [
        btn("✅ Добавить", "ACY"),
        btn("❌ Отмена", "R")
      ]
    ]
  ];
}
/** Мастер создания авто в Fleet: буква марки. */ async function askCreateCarLetter(chat, plate) {
  const letters = catalogBrandLetters();
  const lines = [
    `🆕 Авто <b>${esc(plate)}</b> ещё нет в парке — заведём в Яндекс Про.`,
    "",
    "Выберите <b>марку</b> из классификатора Яндекс Про (СПб).",
    "Сначала буква марки:"
  ];
  const kb = [];
  for(let i = 0; i < letters.length; i += 6){
    kb.push(letters.slice(i, i + 6).map((L)=>btn(L, `CCLT|${L}`)));
  }
  kb.push([
    btn("❌ Отмена", "R")
  ]);
  await send(chat, lines.join("\n"), {
    inline_keyboard: kb
  });
}
async function askCreateCarBrand(chat, letter, page = 0) {
  const brands = brandsForLetter(letter);
  const from = page * BRAND_PAGE;
  const slice = brands.slice(from, from + BRAND_PAGE);
  const totalPages = Math.max(1, Math.ceil(brands.length / BRAND_PAGE) || 1);
  const kb = [];
  for(let i = 0; i < slice.length; i++){
    kb.push([
      btn(slice[i].slice(0, 64), `CCB|${letter}|${from + i}`)
    ]);
  }
  const nav = [];
  if (page > 0) nav.push(btn("⬅️", `CCBL|${letter}|${page - 1}`));
  if (from + BRAND_PAGE < brands.length) nav.push(btn("➡️", `CCBL|${letter}|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([
    btn("↩️ К буквам", "CCBR")
  ], [
    btn("❌ Отмена", "R")
  ]);
  await send(chat, `🚗 Марки на «<b>${esc(letter)}</b>» · стр. ${page + 1}/${totalPages}`, {
    inline_keyboard: kb
  });
}
async function askCreateCarModel(chat, brand, page = 0) {
  const models = listModelsForBrand(brand);
  const from = page * MODEL_PAGE;
  const slice = models.slice(from, from + MODEL_PAGE);
  const totalPages = Math.max(1, Math.ceil(models.length / MODEL_PAGE) || 1);
  const kb = [];
  slice.forEach((m, i)=>{
    const label = `${m.model} · ${formatCatalogClass(m.default_class)}`;
    kb.push([
      btn(label.slice(0, 64), `CCM|${from + i}`)
    ]);
  });
  const nav = [];
  if (page > 0) nav.push(btn("⬅️", `CCML|${page - 1}`));
  if (from + MODEL_PAGE < models.length) nav.push(btn("➡️", `CCML|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([
    btn("↩️ К маркам", "CCBR")
  ], [
    btn("❌ Отмена", "R")
  ]);
  await send(chat, `🚗 Марка: <b>${esc(brand)}</b> · стр. ${page + 1}/${totalPages}\nВыберите модель:`, {
    inline_keyboard: kb
  });
}
async function askCreateCarColor(chat) {
  const kb = [];
  for(let i = 0; i < CAR_COLORS.length; i += 2){
    const row = [
      btn(CAR_COLORS[i], `CCCOL|${i}`)
    ];
    if (CAR_COLORS[i + 1]) row.push(btn(CAR_COLORS[i + 1], `CCCOL|${i + 1}`));
    kb.push(row);
  }
  kb.push([
    btn("❌ Отмена", "R")
  ]);
  await send(chat, "🎨 Выберите <b>цвет</b> авто (как в СТС / справочнике Яндекс):", {
    inline_keyboard: kb
  });
}
async function askCreateCarTransmission(chat) {
  const kb = TRANSMISSIONS.map((t)=>[
      btn(t.label, `CCTR|${t.code}`)
    ]);
  kb.push([
    btn("❌ Отмена", "R")
  ]);
  await send(chat, "⚙️ Выберите <b>коробку передач</b>:", {
    inline_keyboard: kb
  });
}
async function askCreateCarFuel(chat) {
  const kb = FUEL_TYPES.map((t)=>[
      btn(t.label, `CCFU|${t.code}`)
    ]);
  kb.push([
    btn("❌ Отмена", "R")
  ]);
  await send(chat, "⛽ Выберите <b>тип топлива</b>:", {
    inline_keyboard: kb
  });
}
function createCarSummary(payload) {
  const cls = payload.car_class && CAR_CLASSES.includes(payload.car_class) ? CAR_CLASS_LABEL[payload.car_class] : "—";
  return [
    "🆕 <b>Создать авто в Яндекс Про?</b>",
    "",
    `Номер: <b>${esc(String(payload.plate || ""))}</b>`,
    `Марка/модель: <b>${esc(String(payload.car_brand || ""))} ${esc(String(payload.car_model || ""))}</b>`,
    `Класс: <b>${esc(cls)}</b>`,
    `Год: <b>${esc(String(payload.year || ""))}</b>`,
    `Цвет: <b>${esc(String(payload.color || ""))}</b>`,
    `VIN: <b>${esc(String(payload.vin || ""))}</b>`,
    `СТС: <b>${esc(String(payload.sts || ""))}</b>`,
    `КПП: <b>${esc(transmissionLabel(String(payload.transmission || "")))}</b>`,
    `Топливо: <b>${esc(fuelLabel(String(payload.fuel_type || "")))}</b>`,
    "",
    "После создания авто привяжется к вашему профилю."
  ].join("\n");
}
async function getContract(driverId) {
  const { data } = await sb.from("jigit_contracts").select("id, driver_id, status, full_name").eq("driver_id", driverId).maybeSingle();
  return data;
}
async function getVpn(driverId) {
  const { data } = await sb.from("jigit_vpn").select("*").eq("driver_id", driverId).maybeSingle();
  return data ? {
    ...data,
    price: Number(data.price)
  } : null;
}
async function activeShift(driverId) {
  const { data } = await sb.from("shifts").select("*").eq("driver_id", driverId).eq("status", "active").maybeSingle();
  if (!data) return null;
  const source = data.source === "import" ? "import" : "bot";
  return {
    ...data,
    price: Number(data.price),
    charge_count: Number(data.charge_count || 0),
    last_charged_at: data.last_charged_at ?? null,
    next_charge_at: data.next_charge_at ?? null,
    telegram_id: data.telegram_id ?? null,
    source
  };
}
async function classShiftPrice(carClass) {
  const { data } = await sb.from("jigit_shift_class_prices").select("price").eq("car_class", carClass).maybeSingle();
  return data ? Number(data.price) : null;
}
async function resolveShiftOffer(p, driverId, driver) {
  const car = await driverBoundCar(p, driverId);
  if (!car) return {
    carClass: null,
    price: null,
    label: "авто не привязано",
    car: null
  };
  return resolveShiftOfferForCar(car, driver);
}
/**
 * Класс смены: каталог brand+model+year (K5/Camry 2021→comfort; ≤2021 never Comfort+ unless Mercedes).
 * Fleet category не используется. Год из Fleet поправляет устаревший catalog lock.
 */ async function resolveShiftOfferForCar(car, driver) {
  const resolved = resolveClassFromCar(car.brand, car.model, undefined, undefined, [
    car.brand,
    car.model
  ].filter(Boolean).join(" "), car.year);
  if (resolved.carClass) {
    if (driver && driver.car_class !== resolved.carClass) {
      await persistCatalogClass(driver.id, {
        carClass: resolved.carClass,
        brand: resolved.row?.brand || car.brand,
        model: resolved.row?.model || car.model,
        car: [
          car.brand,
          car.model
        ].filter(Boolean).join(" ") || null,
        carNumber: car.number
      });
    }
    const price = await classShiftPrice(resolved.carClass);
    return {
      carClass: resolved.carClass,
      price,
      label: CAR_CLASS_LABEL[resolved.carClass],
      car,
      source: resolved.source
    };
  }
  if (driver && isCatalogLocked(driver)) {
    const carClass = driver.car_class;
    const price = await classShiftPrice(carClass);
    return {
      carClass,
      price,
      label: CAR_CLASS_LABEL[carClass],
      car,
      source: "catalog"
    };
  }
  return {
    carClass: null,
    price: null,
    label: "класс авто не определён",
    car,
    source: null
  };
}
/** Починить незалоченные/fleet классы из каталога (Kia Rio → econom). Catalog lock не трогаем. */ async function repairUnlockedCatalogClasses(parkId) {
  const { data, error } = await sb.from("drivers").select("id, car_brand, car_model, car, car_class, car_class_source").eq("park_id", parkId);
  if (error) {
    console.error("repair catalog classes:", error.message);
    return 0;
  }
  let fixed = 0;
  for (const row of data || []){
    if ((row.car_class_source === "catalog" || row.car_class_source === "manual") && row.car_class && CAR_CLASSES.includes(row.car_class)) {
      continue; // lock
    }
    const resolved = resolveClassFromCar(row.car_brand ? String(row.car_brand) : null, row.car_model ? String(row.car_model) : null, undefined, undefined, row.car ? String(row.car) : null);
    if (!resolved.carClass) continue;
    await persistCatalogClass(String(row.id), {
      carClass: resolved.carClass,
      brand: resolved.row?.brand || row.car_brand,
      model: resolved.row?.model || row.car_model
    });
    fixed += 1;
  }
  return fixed;
}
function isCatalogLocked(d) {
  return !!(d.car_class && (d.car_class_source === "catalog" || d.car_class_source === "manual") && CAR_CLASSES.includes(d.car_class));
}
/** Записать класс ТОЛЬКО из каталога; Fleet sync это поле не трогает. */ async function persistCatalogClass(driverId, patch) {
  const row = {
    car_class: patch.carClass,
    car_class_source: "catalog",
    updated_at: new Date().toISOString()
  };
  if (patch.brand != null) row.car_brand = patch.brand;
  if (patch.model != null) row.car_model = patch.model;
  if (patch.car != null) row.car = patch.car;
  if (patch.carNumber != null) row.car_number = patch.carNumber;
  const { error } = await sb.from("drivers").update(row).eq("id", driverId);
  if (error) console.error("persistCatalogClass:", error.message);
}
/**
 * Класс кабинета: каталог brand+model+year.
 * Fleet category никогда не пишет car_class. Sync тоже не трогает.
 * Год из Fleet уточняет класс (K5/Camry 2021 → comfort; ≤2021 never Comfort+ unless Mercedes).
 */ async function resolveDriverDisplayClass(p, d) {
  const bound = await driverBoundCar(p, d.id).catch(()=>null);
  // 1) Привязанное авто + год из Fleet → каталог (может поправить устаревший lock)
  if (bound) {
    const offer = await resolveShiftOfferForCar(bound, d);
    if (offer.carClass) {
      return {
        carClass: offer.carClass,
        label: offer.label,
        car: bound,
        source: "catalog"
      };
    }
  }
  // 2) Уже назначен каталогом без года/авто — оставляем lock
  if (isCatalogLocked(d)) {
    return {
      carClass: d.car_class,
      label: CAR_CLASS_LABEL[d.car_class],
      car: bound,
      source: "catalog"
    };
  }
  // 3) CRM brand/model без года
  const fromCrm = resolveClassFromCar(d.car_brand, d.car_model, undefined, undefined, d.car);
  if (fromCrm.carClass) {
    await persistCatalogClass(d.id, {
      carClass: fromCrm.carClass,
      brand: fromCrm.row?.brand || d.car_brand,
      model: fromCrm.row?.model || d.car_model
    });
    return {
      carClass: fromCrm.carClass,
      label: CAR_CLASS_LABEL[fromCrm.carClass],
      car: bound,
      source: "catalog"
    };
  }
  return {
    carClass: null,
    label: "класс авто не определён",
    car: bound,
    source: null
  };
}
async function shiftCarPickScreen(cars) {
  const lines = [
    "🛒 <b>Включить смену</b>",
    "По номеру из карточки нашлось несколько машин. Выберите свою.",
    ""
  ];
  const kb = [];
  for (const car of cars.slice(0, 8)){
    const resolved = resolveClassFromCar(car.brand, car.model, undefined, undefined, carLabel(car), car.year);
    const label = resolved.carClass ? CAR_CLASS_LABEL[resolved.carClass] : "?";
    kb.push([
      btn(`${carLabel(car).slice(0, 40)} · ${label}`, `BC|${car.id}`)
    ]);
  }
  kb.push([
    btn("🔍 Найти авто по номеру", "BS")
  ]);
  kb.push([
    btn("⬅️ Назад", "R")
  ]);
  return [
    lines.join("\n"),
    kb
  ];
}
async function shiftConfirmScreen(p, d, car) {
  const offer = await resolveShiftOfferForCar(car, d);
  if (!offer.carClass) {
    return {
      error: "Класс авто не определён — спросите диспетчера"
    };
  }
  if (!offer.price) {
    return {
      error: `Цена для класса «${offer.label}» не задана — спросите диспетчера`
    };
  }
  d = await refresh(p, d);
  const city = parseCityCode(d.city);
  const shiftPct = parkPercentForCity(city);
  const cityLabel = CITY_LABEL[city];
  const after = d.balance - offer.price;
  const floorHint = after < 0 ? `\n📉 Допустимый минус на смене: до <b>${money(SHIFT_BALANCE_FLOOR)}</b>` : "";
  const text = `🛒 <b>Включить смену?</b>\n\n` + `🚗 ${esc(carLabel(car))}\n` + `🏷 Класс: <b>${esc(offer.label)}</b>\n` + `🏙 Город: <b>${esc(cityLabel)}</b>\n` + `💳 Сегодня к оплате: <b>${money(offer.price)}</b> (день 1)\n` + `📅 Далее: каждый день с <b>23:58 МСК</b>, пока смена включена\n` + `💰 Баланс: ${money(d.balance)} → ${money(after)}\n` + `📊 Условия: <b>${shiftPct}%</b> на время смены` + floorHint + `\n` + `🔒 Отключить можно через <b>144 часа</b> с момента включения.`;
  return [
    text,
    [
      [
        btn("✅ Оплатить и включить", payData(car.id)),
        btn("❌ Отмена", "R")
      ],
      [
        btn("🏙 Сменить город", "B")
      ]
    ]
  ];
}
/** После появления в парке смена/VPN доступны; договор — по желанию позже. */ function unlocked(_link, _contract) {
  return true;
}
function pathChoiceText(name) {
  const skipSms = smsAuthDisabled();
  const text = [
    t("🚕 <b>Джигит</b>"),
    `👤 ${esc(name)}`,
    "",
    t("Выберите, как продолжить:"),
    "",
    t(skipSms ? "• <b>Новый водитель</b> — анкета → телефон Яндекс Про → заявка → в парк после подтверждения." : "• <b>Новый водитель</b> — анкета → SMS-код на телефон Яндекс Про → заявка → в парк после подтверждения."),
    t(skipSms ? "• <b>Уже работаю</b> — телефон Яндекс Про текстом → кабинет смены и VPN" : "• <b>Уже работаю</b> — телефон Яндекс Про текстом → SMS-код → кабинет смены и VPN")
  ].join("\n");
  const kb = [
    [
      btn(t("🆕 Новый водитель"), "P|new")
    ],
    [
      btn(t("✅ Уже работаю"), "P|existing")
    ],
    [
      btn(t("💬 Связаться с диспетчером"), "MSG")
    ]
  ];
  return [
    text,
    kb
  ];
}
async function setDriverPath(tgId, path) {
  await sb.from("jigit_telegram").update({
    path,
    is_existing: path === "existing"
  }).eq("telegram_id", tgId);
}
async function clearDialog(tgId) {
  await sb.from("jigit_dialog").delete().eq("telegram_id", tgId);
}
async function setDialog(tgId, step, payload = {}) {
  // У jigit_dialog нет PRIMARY KEY, только уникальный индекс. Без onConflict
  // повторная запись шага превращается в INSERT и анкета не двигается.
  const { error } = await sb.from("jigit_dialog").upsert({
    telegram_id: tgId,
    step,
    payload,
    updated_at: new Date().toISOString()
  }, {
    onConflict: "telegram_id"
  });
  if (error) throw error;
}
async function getDialog(tgId) {
  const { data } = await sb.from("jigit_dialog").select("step, payload").eq("telegram_id", tgId).maybeSingle();
  return data;
}
// ---------- экраны ----------
async function cabinet(p, d, link) {
  const [shift, display, contract, vpn] = await Promise.all([
    activeShift(d.id),
    resolveDriverDisplayClass(p, d),
    getContract(d.id),
    getVpn(d.id)
  ]);
  // цена смены — тем же каталожным классом, что и в шапке кабинета
  const offer = display.car ? await resolveShiftOfferForCar(display.car, d) : {
    carClass: display.carClass,
    price: display.carClass ? await classShiftPrice(display.carClass) : null,
    label: display.label,
    car: null,
    source: display.source
  };
  const ok = unlocked(link, contract);
  const carTitle = display.car ? carLabel(display.car) : [
    [
      d.car_brand,
      d.car_model
    ].filter(Boolean).join(" ") || d.car,
    d.car_number
  ].filter(Boolean).join(" · ") || "—";
  const lines = [
    `🚕 <b>Джигит</b>`,
    `👤 <b>${esc(fullName(d))}</b>`,
    "",
    `${d.balance < 0 ? "🔴" : "🟢"} Баланс: <b>${money(d.balance)}</b>`,
    `🚗 ${esc(carTitle)}`,
    display.carClass ? `🏷 Класс: <b>${esc(display.label)}</b>` : "🏷 Класс авто: не определён",
    `📍 Сейчас: ${STATUS[d.current_status || "offline"] || STATUS.offline}`,
    "",
    `📄 Договор: <b>${contract?.status === "issued" ? "на подписи у админа" : contract ? CONTRACT_STATUS[contract.status] : "не оформлен"}</b>` + (contract?.status === "signed" ? "" : " (можно оформить позже)"),
    ""
  ];
  const kb = [];
  void ok;
  if (shift) {
    // День смены = число списаний (1 при включении, далее cron 00:00 МСК), не «полные сутки».
    // source=import: диспетчерская смена — бот не биллит (даже после привязки TG).
    const charged = Math.max(0, shift.charge_count || 0);
    const fromDispatcher = shift.source === "import";
    lines.push(fromDispatcher ? `🕐 <b>Смена активна</b> (диспетчер / Fleet) · ${money(shift.price)}/день` : `🕐 <b>Смена активна</b> · ${money(shift.price)}/день`);
    lines.push(`📅 С ${fmt(shift.started_at)} · оплачено <b>${charged}</b>` + (charged > 0 ? ` (день ${charged})` : "") + (charged < MIN_DAYS ? ` · мин. ${MIN_DAYS} дн.` : ""));
    if (fromDispatcher) {
      lines.push("💳 Списания — как в диспетчерской Yandex Fleet (бот не списывает автоматически)");
    } else if (shift.next_charge_at) {
      lines.push(`💳 Следующее списание: <b>${fmt(shift.next_charge_at)}</b>`);
    }
    lines.push(canSelfEndShift(shift.started_at) ? "✅ Смену можно отключить" : "🔒 Отключить можно с " + selfEndLabel(shift.started_at));
    kb.push([
      btn("⛔ Отключить смену", "X")
    ]);
  } else {
    lines.push("🕐 Смена не подключена");
    if (offer.car && offer.price) {
      lines.push(`💳 Смена · ${esc(carLabel(offer.car))} · ${esc(offer.label)}: <b>${money(offer.price)}</b>`);
    } else if (offer.car && offer.carClass && !offer.price) {
      lines.push(`💳 Цена для класса «${esc(offer.label)}» не задана — спросите диспетчера`);
    } else if (offer.car && !offer.carClass) {
      lines.push("💳 Класс авто не определён — спросите диспетчера");
    } else if (String(d.car_number || "").trim()) {
      lines.push("💳 Смена включится на авто из карточки");
    } else {
      lines.push("💳 В карточке нет авто. Добавьте машину по госномеру, чтобы включить смену");
    }
    kb.push([
      btn("🛒 Включить смену", "B")
    ]);
  }
  kb.push([
    btn(display.car ? "🚗 Сменить авто по номеру" : "🚗 Добавить авто по номеру", "CA")
  ]);
  lines.push("");
  if (vpn?.status === "active") {
    lines.push(`🔐 VPN активен · ${money(vpn.price)}/мес`);
    if (vpn.next_charge_at) lines.push(`📅 Следующее списание: ${fmt(vpn.next_charge_at)}`);
    kb.push([
      btn("🔐 Показать ключ VPN", "VSHOW")
    ]);
  } else if (vpn?.status === "disabled") {
    lines.push(`🔐 VPN отключён: ${esc(vpn.disabled_reason || "недостаточно средств")}`);
    kb.push([
      btn("🔐 Получить VPN", "V")
    ]);
  } else {
    lines.push(`🔐 VPN не подключён · ${money(VPN_PRICE)}/мес`);
    kb.push([
      btn("🔐 Получить VPN", "V")
    ]);
  }
  if (!contract || contract.status !== "signed") {
    kb.push([
      btn("📄 Трудовой договор", "C")
    ]);
  }
  kb.push([
    btn("💬 Связаться с диспетчером", "MSG")
  ]);
  try {
    const inviteCode = await ensureDriverInviteCode(sb, d.id, link.telegram_id);
    if (inviteCode) {
      lines.push("", t("🎁 Ваш код приглашения: <code>{0}</code>", esc(inviteCode)));
      kb.push([
        btn(t("🎁 Пригласить водителя"), "DINV")
      ]);
    }
  } catch (e) {
    console.error("driver invite code:", e);
  }
  kb.push([
    btn("🔄 Обновить", "R")
  ]);
  kb.push([
    btn("↩️ Сменить режим (новый / уже работаю)", "P")
  ]);
  return [
    lines.join("\n"),
    kb
  ];
}
// ---------- регистрация / договор ----------
const FIELD_STEPS = [
  {
    key: "full_name",
    prompt: "Введите <b>ФИО</b> полностью:"
  },
  {
    key: "citizenship",
    prompt: "Укажите <b>гражданство</b> (например, КИРГИЗИЯ / РФ):"
  },
  {
    key: "birth_date",
    prompt: "Дата рождения в формате <b>ДД.ММ.ГГГГ</b>:"
  },
  {
    key: "passport_number",
    prompt: "Серия и номер <b>паспорта</b>:"
  },
  {
    key: "passport_issued_at",
    prompt: "Дата выдачи паспорта <b>ДД.ММ.ГГГГ</b>:"
  },
  {
    key: "passport_expires_at",
    prompt: "Срок действия паспорта <b>ДД.ММ.ГГГГ</b>:"
  },
  {
    key: "passport_issuer",
    prompt: "Кем выдан паспорт:"
  },
  {
    key: "birth_place",
    prompt: "Место рождения:"
  },
  {
    key: "inn",
    prompt: "<b>ИНН</b>:"
  },
  {
    key: "snils",
    prompt: "<b>СНИЛС</b>:"
  },
  {
    key: "address",
    prompt: "Адрес учёта / проживания:"
  }
];
function parseRuDate(text) {
  const m = text.trim().match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
async function startContract(chat, tgId, d) {
  const existing = await getContract(d.id);
  if (existing?.status === "signed") {
    return send(chat, `✅ Договор уже <b>подписан</b> (${esc(existing.full_name || "")}).`, driverKb(false));
  }
  if (existing?.status === "issued") {
    return send(chat, `📄 Договор на подписи у администрации.\n` + `Черновик уже у сотрудников. Вы получите <b>подписанный файл</b> в боте только после того, ` + `как админ загрузит его обратно.`, driverKb(false));
  }
  const dates = defaultContractDates();
  await sb.from("jigit_contracts").upsert({
    driver_id: d.id,
    telegram_id: tgId,
    status: "requested",
    salary: 40000,
    employer_name: "ООО «АВТОСИЛА»",
    contract_start: dates.contract_start,
    contract_end: dates.contract_end,
    requested_at: new Date().toISOString()
  }, {
    onConflict: "driver_id"
  });
  await setDialog(tgId, "f0", {
    ...dates
  });
  await send(chat, "📄 <b>Трудовой договор</b>\n\n" + "Работодатель: <b>ООО «АВТОСИЛА»</b>\n" + "Должность: водитель такси · оклад <b>40 000 ₽</b> · срок <b>1 год</b>\n\n" + "Заполните данные по шагам. " + FIELD_STEPS[0].prompt, {
    remove_keyboard: true
  });
}
async function finishContract(chat, tgId, d, payload) {
  const dates = defaultContractDates();
  const fields = {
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
    contract_end: String(payload.contract_end || dates.contract_end)
  };
  await send(chat, "⏳ Формирую договор (PDF и Word)…");
  let files;
  try {
    files = await generateContractFiles(fields);
  } catch (e) {
    console.error("generateContractFiles:", e);
    return send(chat, `❌ Не удалось сформировать PDF: ${esc(String(e).slice(0, 200))}\nПопробуйте ещё раз или напишите диспетчеру.`, driverKb(false));
  }
  const now = new Date().toISOString();
  await sb.from("jigit_contracts").upsert({
    driver_id: d.id,
    telegram_id: tgId,
    status: "issued",
    ...fields,
    salary: 40000,
    employer_name: "ООО «АВТОСИЛА»",
    issued_at: now
  }, {
    onConflict: "driver_id"
  });
  await clearDialog(tgId);
  const asBlobPart = (u)=>u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
  // Черновик — только сотрудникам. Водителю файл после загрузки админом.
  const staffIds = await listStaffTelegramIds(sb);
  for (const staffChat of staffIds){
    try {
      const pdf = new FormData();
      pdf.append("chat_id", String(staffChat));
      pdf.append("caption", `📄 <b>Договор на подпись</b>\n` + `${fields.full_name}\n` + `Водитель TG: <code>${tgId}</code>\n` + `Подпишите и загрузите файл: Админ → «📄 К подписи» → «📤 Загрузить».`);
      pdf.append("parse_mode", "HTML");
      pdf.append("document", new Blob([
        asBlobPart(files.pdf)
      ], {
        type: "application/pdf"
      }), `${files.fileBase}.pdf`);
      await tgForm("sendDocument", pdf);
      const docx = new FormData();
      docx.append("chat_id", String(staffChat));
      docx.append("document", new Blob([
        asBlobPart(files.docx)
      ], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      }), `${files.fileBase}.docx`);
      await tgForm("sendDocument", docx);
      await send(staffChat, `📤 После подписи: Админ → «📄 К подписи» → выберите водителя → «📤 Загрузить подписанный».\n` + `Только загруженный файл уйдёт водителю.`);
    } catch (e) {
      console.error("contract notify staff:", staffChat, e);
    }
  }
  await send(chat, "✅ Анкета принята. Черновик договора <b>отправлен сотрудникам на подпись</b>.\n\n" + "Вам придёт <b>подписанный файл</b> в этот чат только после того, как админ загрузит его в бота.\n" + "Смена уже доступна; статус «подписан» появится после загрузки файла админом.", driverKb(false));
}
// ---------- VPN ----------
/** Зачисление 1000 ₽ пригласившему. Только положительная сумма и только при включённом флаге. */ async function creditDriverReferralFleet(p, args) {
  if (args.amount !== DRIVER_REFERRAL_FLEET_AMOUNT || Number(args.amount) <= 0) {
    throw new Error("driver referral amount locked");
  }
  if (!args.description.startsWith("Реферальный бонус 1000")) {
    throw new Error("driver referral description locked");
  }
  const { data, error } = await sb.rpc("jigit_driver_referral_enabled");
  const flag = String(data ?? "").trim().toLowerCase();
  if (error || ![
    "1",
    "true",
    "on",
    "yes"
  ].includes(flag)) {
    throw new Error("driver referral payouts disabled");
  }
  const body = await fleet(p, "/v2/parks/driver-profiles/transactions", {
    park_id: p.fleet_park_id,
    driver_profile_id: args.driverId,
    amount: args.amount,
    category_id: "partner_service_manual",
    description: args.description
  }, {
    "X-Idempotency-Token": fleetIdempotencyToken(args.idempotencyKey)
  });
  const tx = body?.id || body?.transaction_id || null;
  return {
    txId: tx ? String(tx) : null
  };
}
async function fleetDriverLicense(p, driverId) {
  const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
    query: {
      park: {
        id: p.fleet_park_id,
        driver_profile: {
          id: [
            driverId
          ]
        }
      }
    },
    fields: {
      driver_profile: [
        "id",
        "driver_license"
      ]
    },
    limit: 1
  });
  const dp = resp.driver_profiles?.[0]?.driver_profile;
  const lic = dp?.driver_license?.normalized_number || dp?.driver_license?.number || "";
  return lic ? String(lic) : null;
}
async function notifyDriverReferral(telegramId, text) {
  await withLanguage(null, ()=>send(telegramId, text));
}
async function chargeDriver(p, d, amount, description, idempotency) {
  await fleet(p, "/v2/parks/driver-profiles/transactions", {
    park_id: p.fleet_park_id,
    driver_profile_id: d.id,
    amount: (-amount).toFixed(2),
    category_id: "partner_service_manual",
    description
  }, {
    "X-Idempotency-Token": fleetIdempotencyToken(idempotency)
  });
}
/**
 * Правило погашения реферального бонуса:
 * payout status=pending → paid, когда drivers.balance ≥ 0 после списания connect fee.
 * То есть долг −3000 ₽ считается покрытым, как только баланс Яндекс Про снова
 * неотрицательный (заработок/пополнение перекрыли минус). Не ждём «ровно +3000».
 */ async function creditReferralLedger(payout) {
  const amount = Number(payout.amount) || CONNECT_FEE;
  const { data: ledger, error: ledErr } = await sb.from("jigit_staff_bonus_ledger").insert({
    staff_id: payout.staff_id,
    amount,
    kind: "referral_credit",
    driver_id: payout.driver_id,
    application_id: payout.application_id || null,
    connect_fee_id: payout.connect_fee_id,
    note: payout.note || `Реферал · ${amount} ₽`
  }).select("id").single();
  let ledgerId = ledger?.id ? String(ledger.id) : null;
  if (ledErr) {
    if (!/duplicate|unique/i.test(ledErr.message)) {
      console.error("referral settle ledger:", ledErr.message);
      return false;
    }
    const { data: existing } = await sb.from("jigit_staff_bonus_ledger").select("id").eq("connect_fee_id", payout.connect_fee_id).eq("kind", "referral_credit").maybeSingle();
    ledgerId = existing?.id ? String(existing.id) : null;
    if (!ledgerId) return false;
  } else if (ledgerId) {
    const { data: st } = await sb.from("jigit_staff").select("bonus_balance").eq("id", payout.staff_id).maybeSingle();
    const nextBal = Number(st?.bonus_balance || 0) + amount;
    await sb.from("jigit_staff").update({
      bonus_balance: nextBal
    }).eq("id", payout.staff_id);
  }
  const paidAt = new Date().toISOString();
  await sb.from("jigit_referral_payouts").update({
    status: "paid",
    paid_at: paidAt,
    bonus_ledger_id: ledgerId
  }).eq("id", payout.id).eq("status", "pending");
  if (ledgerId) {
    await sb.from("jigit_connect_fees").update({
      bonus_ledger_id: ledgerId
    }).eq("id", payout.connect_fee_id);
  }
  return true;
}
/** Переводит pending-payouts водителя в paid, если баланс ≥ 0. */ async function settleReferralPayoutsForDriver(driverId, balance) {
  if (!(balance >= 0)) return {
    settled: 0
  };
  const { data: pending, error } = await sb.from("jigit_referral_payouts").select("id, staff_id, driver_id, application_id, connect_fee_id, amount, note").eq("driver_id", driverId).eq("status", "pending");
  if (error) {
    console.error("referral settle list:", error.message);
    return {
      settled: 0
    };
  }
  let settled = 0;
  for (const row of pending || []){
    try {
      if (await creditReferralLedger({
        id: String(row.id),
        staff_id: String(row.staff_id),
        driver_id: String(row.driver_id),
        application_id: row.application_id ? String(row.application_id) : null,
        connect_fee_id: String(row.connect_fee_id),
        amount: Number(row.amount) || CONNECT_FEE,
        note: row.note ? String(row.note) : null
      })) {
        settled += 1;
      }
    } catch (e) {
      console.error("referral settle one:", e);
    }
  }
  return {
    settled
  };
}
/**
 * Cron / ручной вызов: pending payouts → Fleet refresh → settle при balance ≥ 0.
 */ async function processReferralSettle(p) {
  const { data: pending, error } = await sb.from("jigit_referral_payouts").select("id, driver_id").eq("status", "pending").limit(200);
  if (error) throw new Error(error.message);
  const beforeIds = new Set((pending || []).map((r)=>String(r.id)));
  const driverIds = [
    ...new Set((pending || []).map((r)=>String(r.driver_id)).filter(Boolean))
  ];
  let skipped = 0;
  for (const driverId of driverIds){
    const { data: d0 } = await sb.from("drivers").select("*").eq("id", driverId).maybeSingle();
    if (!d0) {
      skipped += 1;
      continue;
    }
    // refresh подтягивает Fleet-баланс и сам settle'ит при ≥ 0
    const d = await refresh(p, {
      ...d0,
      balance: Number(d0.balance || 0)
    });
    if (d.balance < 0) skipped += 1;
  }
  let settled = 0;
  if (beforeIds.size) {
    const { data: stillPending } = await sb.from("jigit_referral_payouts").select("id").in("id", [
      ...beforeIds
    ]).eq("status", "pending");
    settled = beforeIds.size - (stillPending?.length || 0);
  }
  return {
    checked: driverIds.length,
    settled,
    skipped
  };
}
/**
 * Плата за подключение 3000 ₽ при approve нового водителя.
 * При успехе и referrer — создаём referral payout в pending (бонус НЕ на баланс сразу).
 * Paid + ledger, когда баланс водителя снова ≥ 0.
 */ async function chargeConnectFeeAndMaybeBonus(p, d, app) {
  const empty = {
    charged: false,
    bonus: false,
    bonusPending: false
  };
  const { data: already } = await sb.from("jigit_connect_fees").select("id, status, bonus_ledger_id").eq("driver_id", d.id).eq("status", "charged").maybeSingle();
  if (already?.id) {
    const { data: po } = await sb.from("jigit_referral_payouts").select("id, status").eq("connect_fee_id", already.id).maybeSingle();
    return {
      charged: true,
      bonus: po?.status === "paid" || !!already.bonus_ledger_id,
      bonusPending: po?.status === "pending",
      feeId: String(already.id)
    };
  }
  const idemRaw = `cf${String(app.id).replace(/-/g, "")}`;
  const idem = fleetIdempotencyToken(idemRaw);
  const { data: feeRow, error: insErr } = await sb.from("jigit_connect_fees").insert({
    driver_id: d.id,
    application_id: app.id,
    amount: CONNECT_FEE,
    status: "pending",
    fleet_idempotency_key: idem,
    referrer_staff_id: app.referrer_staff_id || null
  }).select("id").single();
  if (insErr || !feeRow) {
    const { data: race } = await sb.from("jigit_connect_fees").select("id, status, bonus_ledger_id").eq("driver_id", d.id).eq("status", "charged").maybeSingle();
    if (race?.id) {
      const { data: po } = await sb.from("jigit_referral_payouts").select("id, status").eq("connect_fee_id", race.id).maybeSingle();
      return {
        charged: true,
        bonus: po?.status === "paid" || !!race.bonus_ledger_id,
        bonusPending: po?.status === "pending",
        feeId: String(race.id)
      };
    }
    return {
      ...empty,
      error: insErr?.message || "insert connect_fee failed"
    };
  }
  try {
    await chargeDriver(p, d, CONNECT_FEE, "Подключение к парку Джигит, 3000 ₽", idem);
  } catch (e) {
    const msg = String(e).slice(0, 500);
    await sb.from("jigit_connect_fees").update({
      status: "failed",
      error: msg
    }).eq("id", feeRow.id);
    return {
      ...empty,
      error: msg,
      feeId: String(feeRow.id)
    };
  }
  await sb.from("jigit_connect_fees").update({
    status: "charged",
    charged_at: new Date().toISOString(),
    error: null
  }).eq("id", feeRow.id);
  // Локальный баланс может уйти в минус — это ожидаемо.
  const balAfter = Number(d.balance || 0) - CONNECT_FEE;
  await sb.from("drivers").update({
    balance: balAfter
  }).eq("id", d.id);
  let bonus = false;
  let bonusPending = false;
  if (app.referrer_staff_id) {
    const note = app.referral_code_used ? `Реферал ${app.referral_code_used} · ${CONNECT_FEE} ₽` : `Реферал · ${CONNECT_FEE} ₽`;
    try {
      const { data: payout, error: poErr } = await sb.from("jigit_referral_payouts").insert({
        staff_id: app.referrer_staff_id,
        driver_id: d.id,
        application_id: app.id,
        connect_fee_id: feeRow.id,
        amount: CONNECT_FEE,
        status: "pending",
        note
      }).select("id").single();
      if (poErr && /duplicate|unique/i.test(poErr.message)) {
        const { data: existing } = await sb.from("jigit_referral_payouts").select("id, status").eq("connect_fee_id", feeRow.id).maybeSingle();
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
  return {
    charged: true,
    bonus,
    bonusPending,
    feeId: String(feeRow.id)
  };
}
/**
 * Fleet X-Idempotency-Token max 32 chars.
 * IMPORTANT: put the varying part (date / day key) FIRST — a UUID without dashes is
 * already 32 chars, so `${uuid}${date}`.slice(0,32) dropped the date and made every
 * daily shift charge collide with day 1 (Fleet no-op, charge_count still ++).
 */ function fleetIdempotencyToken(raw) {
  return String(raw || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 32);
}
/** Idempotency for shift debits: `sYYYYMMDD` + truncated shift id. */ function shiftChargeIdempotency(shiftId, when = new Date()) {
  return fleetIdempotencyToken(`s${moscowDateKey(when)}${shiftId}`);
}
/** Ночной cron: ключ суток — дата полуночи, даже если списание началось в 23:58 МСК. */ function shiftBillingIdempotency(shiftId, when = new Date()) {
  return fleetIdempotencyToken(`s${shiftBillingDayKey(when)}${shiftId}`);
}
/** 429/5xx Fleet — повтор, смену не снимаем. */ function fleetChargeRetryable(e) {
  return /Fleet HTTP (429|502|503|504)|timeout|network|fetch failed/i.test(String(e));
}
/**
 * Live «на линии»: только online-статусы Fleet, без выгрузки всего парка.
 * `in_order` в фильтр не кладём — API его больше не принимает.
 */ async function refreshOnlineFromFleet(p) {
  const statusRows = [];
  const online = [];
  let offset = 0;
  let scanned = 0;
  while(true){
    const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: {
        park: {
          id: p.fleet_park_id,
          current_status: {
            status: [
              ...FLEET_LIVE_STATUS
            ]
          }
        }
      },
      fields: {
        driver_profile: [
          "id",
          "first_name",
          "last_name",
          "middle_name",
          "phones",
          "work_status"
        ],
        current_status: [
          "status",
          "status_updated_at"
        ],
        car: [
          "brand",
          "model",
          "number",
          "category"
        ],
        account: [
          "balance"
        ]
      },
      limit: 1000,
      offset
    });
    const page = resp.driver_profiles ?? [];
    for (const item of page){
      const dp = item.driver_profile ?? {};
      const st = item.current_status ?? {};
      const car = item.car ?? {};
      if (!dp.id) continue;
      scanned += 1;
      const status = st.status ?? null;
      const carBrand = car.brand ? String(car.brand) : null;
      const carModel = car.model ? String(car.model) : null;
      const row = {
        id: String(dp.id),
        last_name: dp.last_name ?? null,
        first_name: dp.first_name ?? null,
        middle_name: dp.middle_name ?? null,
        phone: dp.phones?.[0] ?? null,
        current_status: status,
        balance: Number(item.accounts?.[0]?.balance ?? 0),
        car: [
          carBrand,
          carModel
        ].filter(Boolean).join(" ") || null,
        car_number: car.number ?? null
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
        updated_at: new Date().toISOString()
      });
      if (isFleetOnline(status)) online.push(row);
    }
    offset += page.length;
    if (!page.length || offset >= (resp.total ?? 0)) break;
  }
  for(let i = 0; i < statusRows.length; i += 200){
    const chunk = statusRows.slice(i, i + 200);
    const { error } = await sb.from("drivers").upsert(chunk, {
      onConflict: "id"
    });
    if (error) throw new Error(`online status upsert: ${error.message}`);
  }
  return {
    rows: online,
    byStatus: summarizeOnline(online),
    fetchedAt: new Date().toISOString(),
    source: "fleet",
    scanned
  };
}
/** Только work_rule_id / park_percent — update существующих строк (без upsert car_*). */ async function syncDriverWorkRulesFromFleet(p) {
  const rule = await resolveWorkRuleByPercent(p, SHIFT_ON_PARK_PERCENT, {
    preferShift: true
  });
  const rules = await listWorkRules(p);
  const percentByRule = new Map();
  for (const r of rules){
    if (r.id) percentByRule.set(r.id, parseWorkRulePercent(String(r.name || "")));
  }
  let offset = 0;
  let count = 0;
  while(true){
    const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: {
        park: {
          id: p.fleet_park_id
        }
      },
      fields: {
        driver_profile: [
          "id",
          "work_status",
          "work_rule_id"
        ]
      },
      limit: 1000,
      offset
    });
    const page = resp.driver_profiles ?? [];
    for (const item of page){
      const dp = item.driver_profile ?? {};
      if (!dp.id) continue;
      const workRuleId = dp.work_rule_id ? String(dp.work_rule_id) : null;
      const { error } = await sb.from("drivers").update({
        work_rule_id: workRuleId,
        park_percent: workRuleId && percentByRule.has(workRuleId) ? percentByRule.get(workRuleId) ?? null : null,
        work_status: dp.work_status ?? null,
        updated_at: new Date().toISOString()
      }).eq("id", dp.id);
      if (error) throw new Error(`drivers work_rule update: ${error.message}`);
      count++;
    }
    offset += page.length;
    if (!page.length || offset >= (resp.total ?? 0)) break;
  }
  return {
    count,
    ruleName: rule.name
  };
}
/** Подтянуть всех водителей парка из Fleet в CRM `drivers` (как sync). */ async function syncParkDriversFromFleet(p) {
  const rules = await listWorkRules(p);
  const percentByRule = new Map();
  for (const r of rules){
    if (r.id) percentByRule.set(r.id, parseWorkRulePercent(String(r.name || "")));
  }
  const rows = [];
  const onlineRows = [];
  let offset = 0;
  while(true){
    const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: {
        park: {
          id: p.fleet_park_id
        }
      },
      fields: {
        account: [
          "balance",
          "last_transaction_date"
        ],
        driver_profile: [
          "id",
          "first_name",
          "last_name",
          "middle_name",
          "phones",
          "work_status",
          "hire_date",
          "work_rule_id"
        ],
        current_status: [
          "status",
          "status_updated_at"
        ],
        car: [
          "brand",
          "model",
          "number",
          "category"
        ]
      },
      limit: 1000,
      offset
    });
    const page = resp.driver_profiles ?? [];
    for (const item of page){
      const dp = item.driver_profile ?? {};
      const acc = item.accounts?.[0] ?? {};
      const st = item.current_status ?? {};
      const car = item.car ?? {};
      if (!dp.id) continue;
      const workRuleId = dp.work_rule_id ? String(dp.work_rule_id) : null;
      const parkPercent = workRuleId && percentByRule.has(workRuleId) ? percentByRule.get(workRuleId) ?? null : null;
      const status = st.status ?? null;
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
        car: [
          carBrand,
          carModel
        ].filter(Boolean).join(" ") || null,
        car_number: car.number ?? null,
        car_brand: carBrand,
        car_model: carModel,
        work_rule_id: workRuleId,
        park_percent: parkPercent,
        updated_at: new Date().toISOString()
      });
      if (isFleetOnline(status)) {
        onlineRows.push({
          id: String(dp.id),
          last_name: dp.last_name ?? null,
          first_name: dp.first_name ?? null,
          middle_name: dp.middle_name ?? null,
          phone: dp.phones?.[0] ?? null,
          current_status: status
        });
      }
    }
    offset += page.length;
    if (!page.length || offset >= (resp.total ?? 0)) break;
  }
  for(let i = 0; i < rows.length; i += 200){
    const chunk = rows.slice(i, i + 200);
    const { error } = await sb.from("drivers").upsert(chunk, {
      onConflict: "id"
    });
    if (error) throw new Error(`drivers upsert: ${error.message}`);
  }
  const byStatus = summarizeOnline(onlineRows);
  return {
    count: rows.length,
    online: onlineRows.length,
    byStatus
  };
}
/** Все водители % без усечения (Supabase max 1000 строк/запрос → range-пагинация). */ async function listChargeableDrivers(parkId, parkPercent) {
  const rows = [];
  for(let from = 0;; from += SB_ROW_PAGE){
    const { data, error } = await sb.from("drivers").select("id, park_id, first_name, last_name, middle_name, phone, balance, work_status, current_status, park_percent, work_rule_id, car, car_number, hire_date").eq("park_id", parkId).eq("park_percent", parkPercent).neq("work_status", "fired").order("last_name", {
      ascending: true
    }).order("first_name", {
      ascending: true
    }).range(from, from + SB_ROW_PAGE - 1);
    if (error) throw new Error(error.message);
    const page = (data || []).map((d)=>({
        ...d,
        balance: Number(d.balance)
      }));
    rows.push(...page);
    if (page.length < SB_ROW_PAGE) break;
  }
  return rows;
}
/** Имена условий Fleet + % из названия («3 проц», «6 смена», «8 смена»…). */ async function loadTariffRules(p) {
  const rules = await listWorkRules(p);
  return rules.filter((r)=>r.id).map((r)=>({
      id: String(r.id),
      name: String(r.name || r.id),
      percent: parseWorkRulePercent(String(r.name || ""))
    }));
}
/** Точный count по каждому % (head:exact — не тянем все строки и не упираемся в max_rows). */ async function countDriversByPercent(parkId) {
  const map = new Map();
  await Promise.all(PARK_PERCENTS.map(async (pct)=>{
    const { count, error } = await sb.from("drivers").select("id", {
      count: "exact",
      head: true
    }).eq("park_id", parkId).eq("park_percent", pct).neq("work_status", "fired");
    if (error) throw new Error(error.message);
    map.set(pct, count ?? 0);
  }));
  return map;
}
async function countChargeableDrivers(parkId, parkPercent) {
  const { count, error } = await sb.from("drivers").select("id", {
    count: "exact",
    head: true
  }).eq("park_id", parkId).eq("park_percent", parkPercent).neq("work_status", "fired");
  if (error) throw new Error(error.message);
  return count ?? 0;
}
/** Разовое списание partner_service_manual только с водителей выбранного %. */ async function bulkChargeParkDrivers(p, amount, parkPercent, staffTgId) {
  const drivers = await listChargeableDrivers(p.id, parkPercent);
  const desc = `Разовое списание ${parkPercent}% (бот Джигит), ${amount.toFixed(2)} ₽`;
  const batch = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  let ok = 0;
  let fail = 0;
  const errors = [];
  for (const d of drivers){
    const idem = `i2b${batch}${String(d.id).replace(/-/g, "").slice(0, 16)}`.slice(0, 32);
    try {
      await chargeDriver(p, d, amount, desc, idem);
      ok++;
      await sb.from("drivers").update({
        balance: Number(d.balance) - amount
      }).eq("id", d.id);
    } catch (e) {
      fail++;
      const name = fullName(d) || d.id.slice(0, 8);
      if (errors.length < 15) {
        errors.push(`${name}: ${String(e).replace(/^Error:\s*/, "").slice(0, 120)}`);
      }
      console.error("bulk charge:", d.id, e);
    }
  }
  console.log(`bulk charge by ${staffTgId}: percent=${parkPercent} amount=${amount} ok=${ok} fail=${fail}`);
  return {
    ok,
    fail,
    errors,
    total: drivers.length
  };
}
/** Показать подтверждение оплаты VPN (без списания). */ async function askVpnPaymentConfirm(chat, p, d, link) {
  const contract = await getContract(d.id);
  if (!unlocked(link, contract)) {
    return send(chat, "🔒 VPN для новых водителей доступен после статуса договора «подписан».", driverKb(false));
  }
  const vpn = await getVpn(d.id);
  if (vpn?.status === "active" && vpn.access_uri) {
    return sendVpnKey(chat, vpn.access_uri);
  }
  d = await refresh(p, d);
  if (d.balance < VPN_PRICE) {
    return send(chat, `❌ Недостаточно средств для VPN: нужно ${money(VPN_PRICE)}, на балансе ${money(d.balance)}.`, driverKb(false));
  }
  return send(chat, `🔐 <b>Подтверждение платежа VPN</b>\n\n` + `С баланса Яндекс Про будет списано <b>${money(VPN_PRICE)}</b> за первый месяц.\n` + `На балансе сейчас: <b>${money(d.balance)}</b>\n` + `После списания: <b>${money(d.balance - VPN_PRICE)}</b>\n\n` + `Далее — автопродление раз в ~30 дней. При нехватке средств доступ отключится.\n\n` + `Подтверждаете оплату?`, {
    inline_keyboard: [
      [
        btn(`✅ Оплатить ${money(VPN_PRICE)}`, "VOK"),
        btn("❌ Отмена", "R")
      ]
    ]
  });
}
/** После подтверждения: создать ключ, списать, отправить чек и ключ. */ async function issueVpn(chat, tgId, p, d, link) {
  const contract = await getContract(d.id);
  if (!unlocked(link, contract)) {
    return send(chat, "🔒 VPN для новых водителей доступен после статуса договора «подписан».", driverKb(false));
  }
  let vpn = await getVpn(d.id);
  if (vpn?.status === "active" && vpn.access_uri) {
    return sendVpnKey(chat, vpn.access_uri);
  }
  d = await refresh(p, d);
  if (d.balance < VPN_PRICE) {
    return send(chat, `❌ Недостаточно средств для VPN: нужно ${money(VPN_PRICE)}, на балансе ${money(d.balance)}.`, driverKb(false));
  }
  await send(chat, "⏳ Выдаю VPN-ключ и списываю первый месяц…");
  let creds;
  try {
    creds = await vpnIssuer.createUser({
      driverId: d.id,
      telegramId: tgId,
      displayName: fullName(d)
    });
  } catch (e) {
    console.error("vpn create:", e);
    return send(chat, "❌ Не удалось создать VPN-ключ. Попробуйте позже или обратитесь к диспетчеру.", driverKb(false));
  }
  const { data: row, error } = await sb.from("jigit_vpn").upsert({
    driver_id: d.id,
    telegram_id: tgId,
    status: "pending",
    provider: creds.provider,
    provider_user_id: creds.providerUserId,
    access_uri: creds.accessUri,
    price: VPN_PRICE,
    disabled_reason: null
  }, {
    onConflict: "driver_id"
  }).select().single();
  if (error || !row) {
    return send(chat, "❌ Ошибка записи VPN. Попробуйте позже.", driverKb(false));
  }
  const now = new Date();
  try {
    await chargeDriver(p, d, VPN_PRICE, `VPN Джигит (бот), ${fmt(now.toISOString())}`, row.id);
  } catch (e) {
    console.error("vpn charge:", e);
    try {
      await vpnIssuer.disableUser(creds.providerUserId);
    } catch  {}
    await sb.from("jigit_vpn").update({
      status: "disabled",
      disabled_reason: "списание не прошло"
    }).eq("id", row.id);
    return send(chat, "❌ Не удалось списать оплату VPN. Ключ не активирован.", driverKb(false));
  }
  const next = new Date(now.getTime() + 30 * 86400_000);
  const balAfter = d.balance - VPN_PRICE;
  await sb.from("jigit_vpn").update({
    status: "active",
    started_at: now.toISOString(),
    last_charged_at: now.toISOString(),
    next_charge_at: next.toISOString(),
    disabled_reason: null
  }).eq("id", row.id);
  await sb.from("drivers").update({
    balance: balAfter
  }).eq("id", d.id);
  const stubNote = creds.provider === "stub" ? "\n\n⚠️ Сейчас включена заглушка VPN (нет панели в env). Ключ тестовый, в клиент не подключайте." : "";
  await send(chat, `💳 <b>Платёж подтверждён</b>\n\n` + `Услуга: VPN Джигит (1 месяц)\n` + `Списано: <b>${money(VPN_PRICE)}</b>\n` + `Баланс после оплаты: <b>${money(balAfter)}</b>\n` + `Следующее списание: ${fmt(next.toISOString())}`, driverKb(false));
  await send(chat, `✅ VPN подключён.` + stubNote);
  await sendVpnKey(chat, creds.accessUri);
}
async function sendVpnKey(chat, uri) {
  await send(chat, "🔐 <b>Ваш ключ (Hiddify / VLESS)</b>\n\n" + "Импортируйте в Happ, v2rayNG, Hiddify или похожий клиент:\n\n" + `<code>${esc(uri)}</code>`);
}
async function processVpnBilling(p) {
  const now = new Date().toISOString();
  const { data: due } = await sb.from("jigit_vpn").select("*").eq("status", "active").lte("next_charge_at", now).limit(50);
  for (const row of due || []){
    const { data: d0 } = await sb.from("drivers").select("*").eq("id", row.driver_id).maybeSingle();
    if (!d0) continue;
    let d = {
      ...d0,
      balance: Number(d0.balance)
    };
    d = await refresh(p, d);
    const price = Number(row.price) || VPN_PRICE;
    if (d.balance < price) {
      try {
        if (row.provider_user_id) await vpnIssuer.disableUser(row.provider_user_id);
      } catch (e) {
        console.error("vpn disable:", e);
      }
      await sb.from("jigit_vpn").update({
        status: "disabled",
        disabled_reason: `недостаточно средств на балансе (${money(d.balance)}), нужно ${money(price)}`
      }).eq("id", row.id);
      if (row.telegram_id && !await driverRepliesPaused(sb)) {
        await send(Number(row.telegram_id), `🔐 VPN отключён: на балансе ${money(d.balance)}, нужно ${money(price)} для продления.`);
      }
      continue;
    }
    const vpnDay = String(row.next_charge_at || now).slice(0, 10);
    const idem = fleetIdempotencyToken(`v${vpnDay}${row.id}`);
    try {
      await chargeDriver(p, d, price, `VPN Джигит (ежемесячно), ${fmt(now)}`, idem);
    } catch (e) {
      console.error("vpn rebill:", e);
      try {
        if (row.provider_user_id) await vpnIssuer.disableUser(row.provider_user_id);
      } catch  {}
      await sb.from("jigit_vpn").update({
        status: "disabled",
        disabled_reason: "ошибка списания"
      }).eq("id", row.id);
      continue;
    }
    const next = new Date(Date.now() + 30 * 86400_000).toISOString();
    await sb.from("jigit_vpn").update({
      last_charged_at: now,
      next_charge_at: next
    }).eq("id", row.id);
    await sb.from("drivers").update({
      balance: d.balance - price
    }).eq("id", d.id);
  }
}
// ---------- обработка ----------
// ---------- переписка водитель ↔ диспетчер ----------
async function beginDriverDispatchCompose(chat, tgId) {
  await setDialog(tgId, "dispatch_compose", {});
  await send(chat, composePromptDriver());
}
async function messagePartyLabel(row) {
  let who = `TG ${row.driver_telegram_id}`;
  if (row.driver_id) {
    const { data } = await sb.from("drivers").select("last_name, first_name, middle_name, phone").eq("id", row.driver_id).maybeSingle();
    if (data) {
      const name = [
        data.last_name,
        data.first_name,
        data.middle_name
      ].filter(Boolean).join(" ") || "Без имени";
      who = data.phone ? `${name} · ${data.phone}` : name;
    }
  } else if (row.application_id) {
    const { data } = await sb.from("jigit_park_applications").select("full_name, yandex_phone").eq("id", row.application_id).maybeSingle();
    if (data) who = `${data.full_name || "Заявка"} · ${data.yandex_phone || ""}`.trim();
  }
  return who;
}
async function notifyStaffDriverMessage(row, pilot = false) {
  const who = pilot ? "pilot" : await messagePartyLabel(row);
  const kinds = classifyDriverRequest(row.body);
  if (!kinds.includes("shift_off") && /^(?:пожалуйста[, ]+)?(?:выключи(?:те)?|отключи(?:те)?|заверши(?:те)?|закончи(?:те)?)\s+(?:мне\s+)?(?:пожалуйста[, ]+)?смену(?:,?\s+пожалуйста)?[.!?]*$/iu.test(row.body.trim())) kinds.push("shift_off");
  let approval = null;
  if (!pilot && kinds.length) {
    try {
      approval = await insertApproval(sb, {
        message_id: row.id,
        thread_key: row.thread_key,
        driver_telegram_id: row.driver_telegram_id,
        driver_id: row.driver_id ?? null,
        application_id: row.application_id ?? null,
        kinds,
        body: row.body
      });
    } catch (e) {
      console.error("insert staff approval:", e);
    }
  }
  const text = approval ? staffApprovalNotifyText(who, row.body, approval.kinds, {
    applicationId: row.application_id
  }) : staffInboundNotifyText(who, row.body, {
    applicationId: row.application_id
  });
  const kb = approval ? staffApprovalNotifyKb(approval.id, row.id, {
    requestBody: String(row.body || ""),
    requestKinds: approval.kinds,
    driverId: row.driver_id,
    applicationId: row.application_id
  }) : staffInboundNotifyKb(row.id, {
    driverId: row.driver_id,
    applicationId: row.application_id
  });
  const ids = pilot ? [] : await listStaffTelegramIds(sb);
  let firstNotifyId = null;
  const photoId = row.photo_file_id ? String(row.photo_file_id) : "";
  for (const id of ids){
    try {
      const res = photoId ? await sendPhoto(id, photoId, text, {
        inline_keyboard: kb
      }) : await send(id, text, {
        inline_keyboard: kb
      });
      const mid = Number(res?.result?.message_id);
      if (!firstNotifyId && Number.isFinite(mid)) firstNotifyId = mid;
      if (photoId && !res?.ok) {
        await send(id, text, {
          inline_keyboard: kb
        });
      }
    } catch (e) {
      console.error("notify staff message:", id, e);
    }
  }
  if (firstNotifyId) {
    try {
      await updateMessageNotifyId(sb, row.id, firstNotifyId);
    } catch  {}
  }
  // Важный kind не будит Automation, даже если insertApproval не записался.
  // Вывод без других kinds тоже не будит: ответ про 12-ю минуту уже дан.
  if (await driverRepliesPaused(sb)) return;
  const withdrawal = textAsksWithdrawalRetry(row.body);
  const mode = await dispatchMode();
  if (pilot || mode === "live") {
    if (pilot && mode !== "pilot") return true;
    const chat = Number(row.driver_telegram_id);
    const open = async ()=>{
      if (await dispatchMode() !== mode) return false;
      if (pilot) return true;
      const { data } = await sb.from("jigit_messages").select("answered_at").eq("id", row.id).maybeSingle();
      return !!data && !data.answered_at;
    };
    await cloudDispatch(chat, String(row.driver_tg_message_id || row.id), row.body, pilot, false, async ()=>!!firstNotifyId, open, async (text, mid, resolved)=>{
      if (pilot) return;
      const sent = await insertMessage(sb, {
        thread_key: row.thread_key,
        direction: "out",
        body: text,
        driver_telegram_id: chat,
        driver_id: row.driver_id ?? null,
        application_id: row.application_id ?? null,
        reply_to_id: row.id,
        driver_tg_message_id: mid
      });
      await notifyStaffDispatcherReply(sent, {
        by: "agent",
        skipTelegramId: chat
      });
      if (resolved) await sb.from("jigit_messages").update({
        answered_at: new Date().toISOString(),
        answered_by: "bot:ai"
      }).eq("id", row.id).is("answered_at", null);
    }, undefined);
    return true;
  }
  if (mode !== "pilot" && mode !== "legacy") return true;
  const deferAgent = shouldDeferAgentWake(kinds) || withdrawal && kinds.length === 0;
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
        created_at: row.created_at || new Date().toISOString()
      }, who, undefined);
    } catch (e) {
      console.error("notify agent webhook:", e);
    }
  }
  try {
    if (withdrawal) {
      await sendWithdrawalMinuteReply({
        id: row.id,
        thread_key: row.thread_key,
        driver_telegram_id: row.driver_telegram_id,
        driver_id: row.driver_id ?? null,
        application_id: row.application_id ?? null,
        driver_tg_message_id: row.driver_tg_message_id ?? null
      });
      if (kinds.length === 0) {
        try {
          await markThreadAnswered(sb, row.thread_key, "bot:withdrawal", row.id);
        } catch (e) {
          console.error("withdrawal mark answered:", e);
        }
      }
    } else {
      await sendDispatchFirstAck({
        id: row.id,
        thread_key: row.thread_key,
        driver_telegram_id: row.driver_telegram_id,
        driver_id: row.driver_id ?? null,
        application_id: row.application_id ?? null,
        driver_tg_message_id: row.driver_tg_message_id ?? null
      });
      await sendDispatcherFollowUp(row, kinds);
    }
  } catch (e) {
    console.error("dispatch first-ack:", e);
  }
}
/**
 * Вопросы pricing/shift_off/contact, которые живой бот записал в переписку,
 * но не положил в jigit_staff_approvals (деплой без модуля согласования).
 * Не шлёт повторный first-ack водителю и не будит Automation.
 */ async function backfillStaffApprovals(sinceIso) {
  const since = new Date(sinceIso);
  const from = Number.isFinite(since.getTime()) ? since.toISOString() : new Date(Date.now() - 6 * 3600_000).toISOString();
  const { data, error } = await sb.from("jigit_messages").select("id, thread_key, body, driver_telegram_id, driver_id, application_id, created_at").eq("direction", "in").is("answered_at", null).gte("created_at", from).order("created_at", {
    ascending: true
  }).limit(30);
  if (error) throw new Error(error.message);
  const rows = data || [];
  let created = 0;
  let pushed = 0;
  const kindsSeen = [];
  for (const row of rows){
    const existing = await getApprovalByMessageId(sb, String(row.id));
    if (existing) continue;
    const kinds = classifyDriverRequest(String(row.body || ""));
    if (!kinds.length) continue;
    const approval = await insertApproval(sb, {
      message_id: String(row.id),
      thread_key: String(row.thread_key),
      driver_telegram_id: Number(row.driver_telegram_id),
      driver_id: row.driver_id ? String(row.driver_id) : null,
      application_id: row.application_id ? String(row.application_id) : null,
      kinds,
      body: String(row.body || "")
    });
    created += 1;
    kindsSeen.push(kinds.join("+"));
    const who = await messagePartyLabel({
      driver_telegram_id: Number(row.driver_telegram_id),
      driver_id: row.driver_id ? String(row.driver_id) : null,
      application_id: row.application_id ? String(row.application_id) : null
    });
    const text = staffApprovalNotifyText(who, String(row.body || ""), approval.kinds, {
      applicationId: row.application_id ? String(row.application_id) : null
    });
    const kb = staffApprovalNotifyKb(approval.id, String(row.id), {
      requestBody: String(row.body || ""),
      requestKinds: approval.kinds,
      driverId: row.driver_id ? String(row.driver_id) : null,
      applicationId: row.application_id ? String(row.application_id) : null
    });
    const ids = await listStaffTelegramIds(sb);
    for (const id of ids){
      try {
        await send(id, text, {
          inline_keyboard: kb
        });
        pushed += 1;
      } catch (e) {
        console.error("backfill approval notify:", id, e);
      }
    }
  }
  return {
    scanned: rows.length,
    created,
    pushed,
    kinds: kindsSeen
  };
}
/** First-ack не ставит answered_at. */ async function sendStaffDecisionToDriver(opts) {
  if (await driverRepliesPaused(sb)) return;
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
    reply_to_id: opts.messageId
  });
  let replyTgMsg;
  if (opts.driverTgMessageId) {
    const n = Number(opts.driverTgMessageId);
    if (Number.isFinite(n)) replyTgMsg = n;
  }
  const driverText = `💬 <b>Сообщение от диспетчера</b>\n\n` + esc(opts.text);
  const res = await send(targetTg, driverText, undefined, replyTgMsg);
  const mid = Number(res?.result?.message_id);
  if (Number.isFinite(mid)) {
    try {
      await updateMessageDriverTgId(sb, out.id, mid);
    } catch  {}
  }
  try {
    await markThreadAnswered(sb, opts.threadKey, `staff:${opts.staff.id}`, opts.messageId);
  } catch (e) {
    console.error("mark answered after approval decision:", e);
  }
  try {
    await notifyStaffDispatcherReply(out, {
      by: opts.byLabel,
      skipTelegramId: opts.staffTelegramId
    });
  } catch (e) {
    console.error("approval decision outbound notify:", e);
  }
}
async function sendDispatchFirstAck(row) {
  if (await driverRepliesPaused(sb)) return {
    ok: true,
    skipped: true
  };
  const cfg = await loadDispatchAutoAckConfig(sb);
  if (!cfg.enabled) return {
    ok: true,
    skipped: true
  };
  const targetTg = Number(row.driver_telegram_id);
  if (!Number.isFinite(targetTg) || targetTg <= 0) return {
    ok: true,
    skipped: true
  };
  if (await threadHasRecentFirstAck(sb, row.thread_key)) {
    return {
      ok: true,
      skipped: true
    };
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
    reply_to_id: row.id
  });
  const driverText = `💬 <b>Сообщение от диспетчера</b>\n\n` + esc(DISPATCH_FIRST_ACK_TEXT);
  let replyTgMsg;
  if (row.driver_tg_message_id) {
    const n = Number(row.driver_tg_message_id);
    if (Number.isFinite(n)) replyTgMsg = n;
  }
  const res = await send(targetTg, driverText, undefined, replyTgMsg);
  const mid = Number(res?.result?.message_id);
  if (Number.isFinite(mid)) {
    try {
      await updateMessageDriverTgId(sb, out.id, mid);
    } catch  {}
  }
  return {
    ok: true,
    reply_id: out.id
  };
}
const PRIORITY_MINUS_HEAD = "Приоритет −15 снижает шанс получить заказ. Парк эти баллы сам не снимает: их снимает Яндекс после подтверждения занятости.\n" + "Чаще всего −15 в Яндекс Про — строка «Тип занятости не подтверждён».";
const PRIORITY_MINUS_STEPS = "Что сделать:\n" + "1. В кабинете бота нажмите «📄 Трудовой договор» и заполните анкету.\n" + "2. После подписи работодателем ООО «АВТОСИЛА» запись о приёме появится на Госуслугах.\n" + "3. В Яндекс Про подтвердите занятость выпиской СТД-СФР.\n" + "Если на экране Приоритет другая строка с −15, пришлите скрин — разберём точнее.";
const PRIORITY_MINUS_NO_CONTRACT = PRIORITY_MINUS_HEAD + "\nТрудового договора в боте Джигит пока нет.\n" + PRIORITY_MINUS_STEPS;
const PRIORITY_MINUS_ISSUED = PRIORITY_MINUS_HEAD + "\nДоговор уже сформирован и ждёт подписи сотрудника.\n" + PRIORITY_MINUS_STEPS;
const PRIORITY_MINUS_SIGNED = PRIORITY_MINUS_HEAD + "\n" + "Договор в боте уже подписан. В Яндекс Про подтвердите занятость выпиской СТД-СФР.\n" + "Если на экране Приоритет другая строка с −15, пришлите скрин — разберём точнее.";
function asksPriorityMinus(body) {
  const t = body.toLowerCase().replace(/ё/g, "е");
  if (/баланс/.test(t) && !/приоритет|приаритет|priority/.test(t)) return false;
  if (/приоритет|приаритет|priority/.test(t)) return true;
  return /(убрать|снять|убери|уберите).{0,24}((-|−|–)\s*15|минус\s*15)/.test(t) || /((-|−|–)\s*15|минус\s*15).{0,24}(убрать|снять|что делать|почему)/.test(t);
}
async function priorityMinusReply(driverId) {
  if (!driverId) return PRIORITY_MINUS_NO_CONTRACT;
  const { data } = await sb.from("jigit_contracts").select("status, signed_at").eq("driver_id", driverId).maybeSingle();
  if (data?.signed_at || String(data?.status || "") === "signed") return PRIORITY_MINUS_SIGNED;
  if (data) return PRIORITY_MINUS_ISSUED;
  return PRIORITY_MINUS_NO_CONTRACT;
}
function dispatcherHelp(body, photo) {
  const t = body.toLowerCase().replace(/ё/g, "е");
  if (asksPriorityMinus(body)) return PRIORITY_MINUS_NO_CONTRACT;
  if (/смен/.test(t) && !/(выключ|отключ|заверш|стоп)/.test(t)) {
    return "Смена в парке Джигит: Санкт-Петербург 6%, Москва 8%. Пока она включена, оплата списывается каждый день в 23:58. Отключить смену можно через 144 часа с момента включения. Деньги, класс и тариф меняются только после подтверждения сотрудника.";
  }
  if (photo) {
    return "Фото получили. Если нужно изменить деньги, класс, тариф или смену — напишите текстом: это делает сотрудник после подтверждения.";
  }
  return "Сообщение получили. Деньги, класс, тариф и смена меняются только после подтверждения сотрудника. Напишите, что именно нужно сделать.";
}
/** Ответ диспетчера в чат водителя. Деньги, класс, тариф и смену сам не меняет. */ async function sendDispatcherFollowUp(row, kinds) {
  if (await driverRepliesPaused(sb)) return;
  const targetTg = Number(row.driver_telegram_id);
  if (!Number.isFinite(targetTg) || targetTg <= 0) return;
  const lang = await readLanguage(sb, targetTg);
  const text = kinds.length ? APPROVAL_PENDING_SAFE_REPLY : asksPriorityMinus(row.body) ? await priorityMinusReply(row.driver_id) : dispatcherHelp(row.body, !!row.photo_file_id);
  const out = await insertMessage(sb, {
    thread_key: row.thread_key,
    direction: "out",
    body: text,
    driver_telegram_id: targetTg,
    driver_id: row.driver_id ?? null,
    application_id: row.application_id ?? null,
    staff_id: null,
    staff_telegram_id: null,
    reply_to_id: row.id
  });
  const shown = lang && lang !== "ru" ? localizeOutgoing(lang, text) : text;
  const header = lang ? translator(lang)("💬 <b>Сообщение от диспетчера</b>") : "💬 <b>Сообщение от диспетчера</b>";
  const driverText = `${header}\n\n` + esc(shown);
  let replyTgMsg;
  if (row.driver_tg_message_id) {
    const n = Number(row.driver_tg_message_id);
    if (Number.isFinite(n)) replyTgMsg = n;
  }
  const res = await withLanguage(null, ()=>send(targetTg, driverText, undefined, replyTgMsg));
  const mid = Number(res?.result?.message_id);
  if (Number.isFinite(mid)) {
    try {
      await updateMessageDriverTgId(sb, out.id, mid);
    } catch  {}
  }
  if (!kinds.length) {
    try {
      await markThreadAnswered(sb, row.thread_key, "bot:dispatch", row.id);
    } catch (e) {
      console.error("dispatch mark answered:", e);
    }
  }
  try {
    await notifyStaffDispatcherReply(out, {
      by: "диспетчер"
    });
  } catch (e) {
    console.error("dispatch follow-up staff notify:", e);
  }
}
async function sendWithdrawalMinuteReply(row) {
  if (await driverRepliesPaused(sb)) return;
  const targetTg = Number(row.driver_telegram_id);
  if (!Number.isFinite(targetTg) || targetTg <= 0) return;
  const out = await insertMessage(sb, {
    thread_key: row.thread_key,
    direction: "out",
    body: WITHDRAWAL_MINUTE_REPLY,
    driver_telegram_id: targetTg,
    driver_id: row.driver_id ?? null,
    application_id: row.application_id ?? null,
    staff_id: null,
    staff_telegram_id: null,
    reply_to_id: row.id
  });
  const driverText = `💬 <b>Сообщение от диспетчера</b>\n\n` + esc(WITHDRAWAL_MINUTE_REPLY);
  let replyTgMsg;
  if (row.driver_tg_message_id) {
    const n = Number(row.driver_tg_message_id);
    if (Number.isFinite(n)) replyTgMsg = n;
  }
  const res = await send(targetTg, driverText, undefined, replyTgMsg);
  const mid = Number(res?.result?.message_id);
  if (Number.isFinite(mid)) {
    try {
      await updateMessageDriverTgId(sb, out.id, mid);
    } catch  {}
  }
  try {
    await notifyStaffDispatcherReply(out, {
      by: "agent"
    });
  } catch (e) {
    console.error("withdrawal staff notify:", e);
  }
}
async function notifyStaffDispatcherReply(row, opts) {
  if (!row.body?.trim()) return;
  if (row.body.includes(DISPATCH_FIRST_ACK_TEXT.slice(0, 40))) return;
  const who = await messagePartyLabel(row);
  const text = staffOutboundNotifyText(who, row.body, {
    by: opts?.by || null,
    applicationId: row.application_id
  });
  const kb = staffOutboundNotifyKb(row.id, {
    driverId: row.driver_id,
    applicationId: row.application_id
  });
  const ids = await listStaffTelegramIds(sb);
  const skip = opts?.skipTelegramId != null ? Number(opts.skipTelegramId) : null;
  for (const id of ids){
    if (skip != null && Number(id) === skip) continue;
    try {
      await send(id, text, {
        inline_keyboard: kb
      });
    } catch (e) {
      console.error("notify staff outbound:", id, e);
    }
  }
}
async function acceptDriverDispatchText(chat, tgId, raw, linkedDriverId, quiet = false, incomingId, pilot = false) {
  const body = clipBody(raw);
  if (pilot) {
    await notifyStaffDriverMessage({
      id: "pilot",
      thread_key: "pilot",
      body,
      driver_telegram_id: tgId,
      driver_tg_message_id: incomingId
    }, true);
    return;
  }
  if (body.length < 2) {
    if (quiet || await driverRepliesPaused(sb)) return;
    await send(chat, "Слишком коротко. Напишите текст или /cancel.");
    return;
  }
  // если есть pending-заявка этого TG — привяжем к ней
  let applicationId = null;
  const { data: app } = await sb.from("jigit_park_applications").select("id").eq("telegram_id", tgId).eq("status", "pending").order("created_at", {
    ascending: false
  }).limit(1).maybeSingle();
  if (app?.id) applicationId = String(app.id);
  const thread_key = applicationId ? threadKeyForApplication(applicationId) : threadKeyForDriverTg(tgId);
  const row = await insertMessage(sb, {
    thread_key,
    direction: "in",
    body,
    driver_telegram_id: tgId,
    driver_id: linkedDriverId || null,
    application_id: applicationId,
    driver_tg_message_id: incomingId
  });
  if (!quiet && grokConfig(dispatchPark) && await dispatchMode() === "live" && body.trim()) {
    await setDialog(tgId, "dispatch_compose", {
      grok_until: Date.now() + 300000
    });
  } else await clearDialog(tgId);
  if (await notifyStaffDriverMessage(row)) return;
  if (quiet || await driverRepliesPaused(sb)) return;
  await send(chat, "✅ Сообщение отправлено диспетчеру. Ответ придёт в этот чат.", driverKb(!!await loadStaff(sb, tgId)));
}
async function acceptDriverDispatchPhoto(chat, tgId, fileId, caption, linkedDriverId, driverTgMessageId, quiet = false) {
  const note = caption.trim();
  const body = clipBody(note ? `📷 ${note}` : "📷 Фото");
  let photoBurst = false;
  try {
    const prev = await sb.from("jigit_messages").select("body").eq("driver_telegram_id", tgId).eq("direction", "in").order("created_at", { ascending: false }).limit(6);
    photoBurst = photoBurstSkip((prev.data || []).map((r)=>r.body), body);
  } catch {}
  let applicationId = null;
  const { data: app } = await sb.from("jigit_park_applications").select("id").eq("telegram_id", tgId).eq("status", "pending").order("created_at", {
    ascending: false
  }).limit(1).maybeSingle();
  if (app?.id) applicationId = String(app.id);
  const thread_key = applicationId ? threadKeyForApplication(applicationId) : threadKeyForDriverTg(tgId);
  const row = await insertMessage(sb, {
    thread_key,
    direction: "in",
    body,
    driver_telegram_id: tgId,
    driver_id: linkedDriverId,
    application_id: applicationId,
    driver_tg_message_id: driverTgMessageId ?? undefined,
    photo_file_id: fileId
  });
  await clearDialog(tgId);
  if (await notifyStaffDriverMessage(row)) return;
  if (quiet || photoBurst || await driverRepliesPaused(sb)) return;
  await send(chat, "✅ Фото отправлено диспетчеру. Ответ придёт в этот чат.", driverKb(!!await loadStaff(sb, tgId)));
}
async function showThreadPhotos(chat, threadKey) {
  const thread = await listThreadMessages(sb, threadKey, 40);
  for (const fileId of recentPhotoFileIds(thread)){
    try {
      await sendPhoto(chat, fileId, "📷 Фото из переписки");
    } catch (e) {
      console.error("thread photo:", e);
    }
  }
}
async function acceptStaffComposeText(chat, tgId, staff, payload, raw) {
  const body = clipBody(raw);
  if (body.length < 1) {
    await send(chat, "Пусто. Напишите текст или /cancel.");
    return;
  }
  if (await driverRepliesPaused(sb)) {
    await clearDialog(tgId);
    await send(chat, "Ответы водителям выключены (jigit_driver_replies=off). Сообщение не отправлено.");
    return;
  }
  const targetTg = Number(payload.target_tg);
  if (!Number.isFinite(targetTg) || targetTg <= 0) {
    await clearDialog(tgId);
    await send(chat, "❌ Нет telegram_id получателя.");
    return;
  }
  const replyToId = payload.reply_to_id ? String(payload.reply_to_id) : null;
  let replyTgMsg;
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
    reply_to_id: replyToId
  });
  const driverText = `💬 <b>Сообщение от диспетчера</b>\n\n` + esc(body);
  const res = await send(targetTg, driverText, undefined, replyTgMsg);
  const mid = Number(res?.result?.message_id);
  if (Number.isFinite(mid)) {
    try {
      await updateMessageDriverTgId(sb, row.id, mid);
    } catch  {}
  }
  try {
    await markThreadAnswered(sb, thread_key, `staff:${staff.id}`, replyToId);
  } catch (e) {
    console.error("mark answered staff compose:", e);
  }
  try {
    await notifyStaffDispatcherReply(row, {
      by: staff.note || staff.phone || `staff:${staff.id}`,
      skipTelegramId: tgId
    });
  } catch (e) {
    console.error("staff compose notify:", e);
  }
  await clearDialog(tgId);
  await send(chat, "✅ Отправлено водителю.");
}
async function processDispatchInbox(url) {
  const limit = Number(url.searchParams.get("limit") || "20");
  const olderThan = url.searchParams.get("older_than");
  const { items, total } = await listUnansweredInbox(sb, {
    limit: Number.isFinite(limit) ? limit : 20,
    olderThan: olderThan || null
  });
  return {
    total,
    items: items.map((m)=>({
        id: m.id,
        thread_key: m.thread_key,
        body: m.body,
        driver_telegram_id: m.driver_telegram_id,
        driver_id: m.driver_id,
        application_id: m.application_id,
        created_at: m.created_at
      }))
  };
}
async function processDispatchThread(url) {
  const messageId = String(url.searchParams.get("message_id") || "");
  let threadKey = String(url.searchParams.get("thread_key") || "");
  if (messageId) {
    const prev = await getMessage(sb, messageId);
    if (!prev) throw new Error("message not found");
    threadKey = prev.thread_key;
  }
  if (!threadKey) throw new Error("thread_key or message_id required");
  const messages = await listThreadMessages(sb, threadKey);
  const unanswered = messages.filter((m)=>m.direction === "in" && !m.answered_at).length;
  return {
    thread_key: threadKey,
    unanswered,
    messages: messages.map((m)=>({
        id: m.id,
        direction: m.direction,
        body: m.body,
        driver_telegram_id: m.driver_telegram_id,
        driver_id: m.driver_id,
        application_id: m.application_id,
        answered_at: m.answered_at,
        answered_by: m.answered_by,
        created_at: m.created_at
      }))
  };
}
function replyAnchorMessageId(prev) {
  if (prev.direction === "in") return prev.id;
  return prev.reply_to_id || prev.id;
}
async function processDispatchReply(url, body) {
  if (await driverRepliesPaused(sb)) {
    return {
      reply_id: null,
      paused: true,
      sent: false,
      guardrails: "driver replies paused: jigit_driver_replies=off"
    };
  }
  const messageId = String(body.message_id || url.searchParams.get("message_id") || "");
  let text = clipBody(String(body.text || body.body || url.searchParams.get("text") || ""));
  if (!messageId) throw new Error("message_id required");
  if (text.length < 1) throw new Error("text required");
  const prev = await getMessage(sb, messageId);
  if (!prev) throw new Error("message not found");
  const targetTg = Number(prev.driver_telegram_id);
  if (!Number.isFinite(targetTg) || targetTg <= 0) {
    throw new Error("no driver telegram_id");
  }
  if (body.driver_telegram_id != null && body.driver_telegram_id !== "") {
    const claimed = Number(body.driver_telegram_id);
    if (Number.isFinite(claimed) && claimed !== targetTg) {
      throw new Error("driver_telegram_id mismatch: reply only to message_id's driver");
    }
  }
  if (body.driver_id != null && body.driver_id !== "" && prev.driver_id) {
    if (String(body.driver_id) !== String(prev.driver_id)) {
      throw new Error("driver_id mismatch: reply only to message_id's driver");
    }
  }
  let rewrittenForApprovalGate = false;
  let approvalGate = null;
  try {
    const approval = await getApprovalByMessageId(sb, replyAnchorMessageId(prev));
    if (approval) {
      approvalGate = {
        approval_id: approval.id,
        status: approval.status,
        kinds: approval.kinds
      };
      if (approval.status !== "confirmed" && (textClaimsPrematureOps(text) || textRefusesMoneyRefund(text))) {
        text = APPROVAL_PENDING_SAFE_REPLY;
        rewrittenForApprovalGate = true;
      }
    } else {
      const kinds = classifyDriverRequest(prev.body || "");
      const moneyRefusal = textRefusesMoneyRefund(text);
      const holdKinds = kinds.length ? kinds : moneyRefusal ? [
        "pricing"
      ] : [];
      if (moneyRefusal || shouldDeferAgentWake(kinds) && textClaimsPrematureOps(text)) {
        text = APPROVAL_PENDING_SAFE_REPLY;
        rewrittenForApprovalGate = true;
        approvalGate = {
          approval_id: "",
          status: "pending",
          kinds: holdKinds
        };
        if (holdKinds.length) {
          try {
            const created = await insertApproval(sb, {
              message_id: replyAnchorMessageId(prev),
              thread_key: prev.thread_key,
              driver_telegram_id: targetTg,
              driver_id: prev.driver_id,
              application_id: prev.application_id,
              kinds: holdKinds,
              body: prev.body || text
            });
            approvalGate.approval_id = created.id;
            const who = await messagePartyLabel(prev);
            const note = staffApprovalNotifyText(who, prev.body || "", created.kinds, {
              applicationId: prev.application_id
            });
            const kb = staffApprovalNotifyKb(created.id, prev.id, {
              requestBody: String(prev.body || ""),
              requestKinds: created.kinds,
              driverId: prev.driver_id,
              applicationId: prev.application_id
            });
            for (const id of (await listStaffTelegramIds(sb))){
              try {
                await send(id, note, {
                  inline_keyboard: kb
                });
              } catch  {}
            }
          } catch (e) {
            console.error("dispatch_reply money approval:", e);
          }
        }
      }
    }
  } catch (e) {
    console.error("dispatch_reply approval gate:", e);
  }
  const replyToId = prev.direction === "in" ? prev.id : prev.reply_to_id || prev.id;
  let replyTgMsg;
  if (prev.driver_tg_message_id) replyTgMsg = Number(prev.driver_tg_message_id);
  const row = await insertMessage(sb, {
    thread_key: prev.thread_key,
    direction: "out",
    body: text,
    driver_telegram_id: targetTg,
    driver_id: prev.driver_id,
    application_id: prev.application_id,
    staff_id: null,
    staff_telegram_id: null,
    reply_to_id: replyToId
  });
  const driverText = `💬 <b>Сообщение от диспетчера</b>\n\n` + esc(text);
  const res = await send(targetTg, driverText, undefined, replyTgMsg);
  const mid = Number(res?.result?.message_id);
  if (Number.isFinite(mid)) {
    try {
      await updateMessageDriverTgId(sb, row.id, mid);
    } catch  {}
  }
  const marked = await markThreadAnswered(sb, prev.thread_key, "agent", replyToId);
  try {
    await notifyStaffDispatcherReply(row, {
      by: "agent"
    });
  } catch (e) {
    console.error("agent outbound staff notify:", e);
  }
  return {
    reply_id: row.id,
    thread_key: prev.thread_key,
    driver_telegram_id: targetTg,
    marked_answered: marked,
    rewritten_for_approval_gate: rewrittenForApprovalGate || undefined,
    approval: approvalGate || undefined,
    execute_allowed: approvalGate ? approvalGate.status === "confirmed" : true,
    guardrails: "Джигит only; scope=message_id driver only; " + "shift_off/pricing/class/refund ONLY after jigit_staff_approvals status=confirmed"
  };
}
async function processDispatchMark(url, body) {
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
  return {
    thread_key: threadKey,
    marked_answered: marked
  };
}
async function offerLanguage(chat, tgId, payload, resumeStep) {
  const kept = {
    ...payload
  };
  delete kept.resume_step;
  await setDialog(tgId, "await_language", {
    ...kept,
    resume_step: resumeStep
  });
  await withLanguage(null, ()=>send(chat, languagePrompt, languageKeyboard()));
}
async function onLanguageChoice(cq, linked, staff) {
  const chat = cq.message.chat.id;
  const msgId = cq.message.message_id;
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
  return withLanguage(code, async ()=>{
    if (!linked && dialog?.step === "await_language") {
      const payload = {
        ...dialog.payload || {}
      };
      const resume = String(payload.resume_step || "start");
      delete payload.resume_step;
      if (resume === "start" || resume === "path_choice" || resume === "await_language") {
        if (Object.keys(payload).length) await setDialog(cq.from.id, "path_choice", payload);
        else await clearDialog(cq.from.id);
        return askPhone(chat);
      }
      await setDialog(cq.from.id, resume, payload);
      return send(chat, t("✅ Язык изменён. Продолжайте с текущего шага."));
    }
    if (linked) {
      const p = await park();
      if (!p) return send(chat, "Парк временно недоступен.", driverKb(!!staff));
      const fresh = await refresh(p, linked.driver);
      const [text, kb] = await cabinet(p, fresh, linked.link);
      await edit(chat, msgId, text, kb);
      return send(chat, t("✅ Язык изменён. Продолжайте с текущего шага."), driverKb(!!staff));
    }
    return send(chat, t("✅ Язык изменён. Продолжайте с текущего шага."));
  });
}
async function askPhone(chat) {
  const [text, kb] = pathChoiceText("Водитель");
  await send(chat, "👋 <b>Бот парка «Джигит»</b>\n\n" + text, {
    inline_keyboard: kb
  });
  // request_contact last: a later message makes Telegram show the label
  // as a plain reply button that does not share the phone number.
  await send(chat, "Сотрудникам из whitelist: нажмите <b>«📱 Отправить номер телефона»</b> внизу.\n" + "Telegram передаст номер этого аккаунта (не текст). Кабинет откроется сразу, дальше хватит /start.", PHONE_KB);
}
async function beginNewDriver(chat, tgId) {
  const prev = await getDialog(tgId);
  const keep = referralFromPayload(prev?.payload);
  await setDialog(tgId, "new_fio", {
    ...keep.referrer_staff_id ? {
      referrer_staff_id: keep.referrer_staff_id
    } : {},
    ...keep.referral_code_used ? {
      referral_code_used: keep.referral_code_used
    } : {},
    ...keep.start_payload ? {
      start_payload: keep.start_payload
    } : {},
    ...keptInviteFields(prev?.payload)
  });
  const refHint = keep.referral_code_used ? `\n🎁 Приглашение: код <code>${esc(keep.referral_code_used)}</code>\n` : "";
  await send(chat, "🆕 <b>Новый водитель</b>\n\n" + "Заполните анкету → заявка уйдёт сотрудникам парка.\n" + "В парк добавим <b>только после подтверждения</b> админом или сотрудником.\n" + "После добавления спишется <b>3000 ₽</b> — плата за подключение.\n" + "Трудовой договор — по желанию позже." + refHint + "\n" + "Введите <b>ФИО</b> как в водительском удостоверении (Фамилия Имя Отчество):", {
    remove_keyboard: true
  });
}
async function askCity(chat) {
  await send(chat, "Выберите <b>город</b> работы.", {
    inline_keyboard: [
      [
        btn("🏙 Санкт-Петербург", "NCY|spb")
      ],
      [
        btn("🏙 Москва", "NCY|msk")
      ],
      [
        btn("Другой город → СПб", "NCY|other")
      ]
    ]
  });
}
/** Город при «Включить смену»: СПб/другой → 6%, Москва → 8% (после оплаты). */ function shiftCityKeyboard() {
  return [
    [
      btn("🏙 Санкт-Петербург · 6%", "SCY|spb")
    ],
    [
      btn("🏙 Москва · 8%", "SCY|msk")
    ],
    [
      btn("Другой город → СПб · 6%", "SCY|other")
    ],
    [
      btn("⬅️ Назад", "R")
    ]
  ];
}
async function askShiftCity(chat, msgId) {
  const text = "🛒 <b>Включить смену</b>\n\n" + "Выберите <b>город</b> работы.\n" + "Санкт-Петербург и другой город — <b>6%</b>. Москва — <b>8%</b>.\n" + "Если вы в другом городе — выбирайте Санкт-Петербург.";
  const kb = shiftCityKeyboard();
  if (msgId != null) {
    await edit(chat, msgId, text, kb);
    return;
  }
  await send(chat, text, {
    inline_keyboard: kb
  });
}
async function notifyStaffNewApplication(appId, fullName, phone, emp, city, parkPercent, carBrand, carModel, carClass) {
  const ids = await listStaffTelegramIds(sb);
  const empLabel = EMP_LABEL[emp] || emp;
  const cityLabel = city && city in CITY_LABEL ? CITY_LABEL[city] : city || "";
  const pct = parkPercent != null ? `${parkPercent}%` : "";
  const car = [
    carBrand,
    carModel
  ].filter(Boolean).join(" ");
  const cls = carClass && CAR_CLASSES.includes(carClass) ? formatCatalogClass(carClass) : "";
  const text = `🆕 <b>Новая заявка в парк</b>\n` + `${esc(fullName)} · ${esc(phone)} · ${empLabel}` + (cityLabel || pct ? `\n${esc([
    cityLabel,
    pct
  ].filter(Boolean).join(" · "))}` : "") + (car ? `\n🚗 ${esc(car)}${cls ? ` · ${esc(cls)}` : ""}` : "") + `\nОткройте «🆕 Заявки в парк» в админ-кабинете.`;
  for (const id of ids){
    try {
      await send(id, text, {
        inline_keyboard: [
          [
            btn("ℹ️ Открыть заявку", `SAI|${appId}`)
          ]
        ]
      });
    } catch (e) {
      console.error("notify staff app:", id, e);
    }
  }
}
async function beginExistingDriver(chat, tgId) {
  await setDialog(tgId, "exist_yandex_phone", {});
  const smsHint = smsAuthDisabled() ? "SMS-подтверждение временно отключено — после номера откроется кабинет." : "На этот номер придёт SMS с кодом подтверждения.";
  await send(chat, "✅ <b>Уже работаю</b>\n\n" + "Введите <b>номер телефона из Яндекс Про</b> текстом (+7… / 8…).\n" + "Telegram может быть на другом номере — это нормально.\n" + smsHint, {
    remove_keyboard: true
  });
}
async function finishParkAddAndOpenCabinet(chat, tgId, p, driverId, phone) {
  const fleetPhone = toFleetPhone(phone) || phone;
  await sb.from("jigit_telegram").upsert({
    telegram_id: tgId,
    driver_id: driverId,
    phone: fleetPhone,
    is_existing: false,
    path: "new",
    linked_at: new Date().toISOString()
  });
  await clearDialog(tgId);
  const { data: d0 } = await sb.from("drivers").select("*").eq("id", driverId).maybeSingle();
  const d = {
    ...d0,
    balance: Number(d0?.balance || 0)
  };
  const staffMember = await loadStaff(sb, tgId);
  if (await driverRepliesPaused(sb)) return;
  await send(chat, "✅ <b>Вы в парке «Джигит»</b>. Можно включать смену.\n" + "Трудовой договор — кнопкой «📄 Трудовой договор», когда будете готовы.", driverKb(!!staffMember));
  const link = {
    telegram_id: tgId,
    driver_id: driverId,
    phone: fleetPhone,
    is_existing: false,
    path: "new"
  };
  const [text, kb] = await cabinet(p, await refresh(p, d), link);
  await send(chat, text, {
    inline_keyboard: kb
  });
}
async function askYandexPhone(chat) {
  const smsHint = smsAuthDisabled() ? "SMS-подтверждение временно отключено." : "На этот номер придёт SMS с кодом подтверждения.";
  await send(chat, "Введите <b>номер телефона из Яндекс Про</b> текстом (+7… / 8…).\n" + "Если Telegram на другом номере — это нормально.\n" + smsHint, {
    remove_keyboard: true
  });
}
async function askOtpCode(chat, phone, purpose) {
  const masked = phone.length >= 4 ? `***${phone.slice(-4)}` : phone;
  await send(chat, `📨 На номер <b>${esc(masked)}</b> отправили SMS с <b>4-значным</b> кодом.\n` + "Введите код из сообщения:", otpResendKb(purpose));
}
async function askEmploymentType(chat) {
  await send(chat, "Выберите <b>тип занятости</b> (как в Яндекс Диспетчерской):\n\n" + "• <b>Штатный</b> — нет ИП и нет самозанятости (обычный водитель парка)\n" + "• <b>Самозанятый</b> — стоит на учёте «Мой налог»\n" + "• <b>ИП</b> — индивидуальный предприниматель", {
    inline_keyboard: [
      [
        btn("👔 Штатный (без ИП/СМЗ)", "NET|park_employee")
      ],
      [
        btn("🧾 Самозанятый", "NET|selfemployed")
      ],
      [
        btn("🏢 ИП", "NET|individual_entrepreneur")
      ]
    ]
  });
}
/** После ручного ввода телефона Яндекс Про — шлём SMS-код, не шарим контакт TG.
 *  Временно: SMS_AUTH_DISABLED=1 → сразу в кабинет/анкету без OTP. */ async function handleYandexPhoneInput(chat, tgId, rawPhone, existingPath, staffByPhone, p) {
  if (!p) return send(chat, "Парк «Джигит» не настроен.");
  const phone = toFleetPhone(rawPhone);
  if (!phone) {
    return send(chat, "Не понял номер. Введите ещё раз, например <code>+79991234567</code>.");
  }
  if (smsAuthDisabled()) {
    console.warn("yandex phone: SMS_AUTH_DISABLED on — OTP skipped");
    return completeYandexPhoneAfterOtp(chat, tgId, phone, existingPath, staffByPhone, p);
  }
  if (!smsConfigured()) {
    return send(chat, "⚠️ SMS-подтверждение не настроено (нет <code>SMS_RU_API_ID</code>).\n" + "Администратору: добавьте secret в Edge Function и передеплойте.");
  }
  const purpose = existingPath ? "exist_yandex" : "new_yandex";
  const dialog = await getDialog(tgId);
  const payload = {
    ...dialog?.payload || {},
    yandex_phone: phone,
    otp_purpose: purpose
  };
  const issued = await issueOtp(sb, tgId, phone, purpose);
  if (!issued.ok) {
    await setDialog(tgId, existingPath ? "exist_yandex_phone" : "new_yandex_phone", payload);
    return send(chat, `❌ ${issued.error}`);
  }
  await setDialog(tgId, existingPath ? "exist_otp_code" : "new_otp_code", {
    ...payload,
    yandex_phone: issued.phone,
    otp_id: issued.otpId
  });
  return askOtpCode(chat, issued.phone, purpose);
}
async function completeYandexPhoneAfterOtp(chat, tgId, phone, existingPath, staffByPhone, p) {
  if (!p) return send(chat, "Парк «Джигит» не настроен.");
  if (existingPath) {
    const existing = await findInParkByPhone(sb, phone);
    if (existing) {
      const d = {
        ...existing,
        balance: Number(existing.balance)
      };
      await sb.from("jigit_telegram").upsert({
        telegram_id: tgId,
        driver_id: d.id,
        phone,
        is_existing: true,
        path: "existing",
        linked_at: new Date().toISOString()
      });
      await clearDialog(tgId);
      const st = staffByPhone || await loadStaff(sb, tgId);
      await send(chat, `✅ Привязали, <b>${esc(d.first_name || fullName(d))}</b>.`, driverKb(!!st));
      const link = {
        telegram_id: tgId,
        driver_id: d.id,
        phone,
        is_existing: true,
        path: "existing"
      };
      const [text, kb] = await cabinet(p, await refresh(p, d), link);
      await send(chat, text, {
        inline_keyboard: kb
      });
      return;
    }
    if (staffByPhone) {
      await clearDialog(tgId);
      await send(chat, "✅ Вход сотрудника (водитель в парке не найден).", staffKeyboard(false));
      return openStaffHome(chat, staffByPhone, false);
    }
    await setDialog(tgId, "exist_yandex_phone", {});
    return send(chat, `😔 Номер <b>${esc(phone)}</b> не найден в «Джигит».\n` + "Проверьте номер в Яндекс Про или /start → «🆕 Новый водитель».");
  }
  const dialog = await getDialog(tgId);
  const payload = {
    ...dialog?.payload || {},
    yandex_phone: phone
  };
  const already = await findInParkByPhone(sb, phone);
  if (already) {
    const d = {
      ...already,
      balance: Number(already.balance)
    };
    await sb.from("jigit_telegram").upsert({
      telegram_id: tgId,
      driver_id: d.id,
      phone,
      is_existing: false,
      path: "new",
      linked_at: new Date().toISOString()
    });
    await clearDialog(tgId);
    const st = staffByPhone || await loadStaff(sb, tgId);
    await send(chat, `✅ Этот номер уже в парке, <b>${esc(d.first_name || fullName(d))}</b>. Открываю кабинет.`, driverKb(!!st));
    const link = {
      telegram_id: tgId,
      driver_id: d.id,
      phone,
      is_existing: false,
      path: "new"
    };
    const [text, kb] = await cabinet(p, await refresh(p, d), link);
    await send(chat, text, {
      inline_keyboard: kb
    });
    return;
  }
  await setDialog(tgId, "new_car_letter", payload);
  return askCarLetter(chat);
}
/** Шаг 1: буква марки из полного каталога СПб (без текстового ввода). */ async function askCarLetter(chat) {
  const meta = catalogMeta();
  const letters = catalogBrandLetters();
  const lines = [
    "✅ Телефон Яндекс Про подтверждён.",
    "",
    "🚗 Выберите <b>марку</b> из классификатора Яндекс Про (СПб).",
    `Каталог: <b>${meta.brands}</b> марок · <b>${meta.models}</b> моделей` + (meta.pageUpdated ? ` · обновлён ${esc(meta.pageUpdated)}` : "") + ".",
    "",
    "Сначала буква марки:"
  ];
  const kb = [];
  for(let i = 0; i < letters.length; i += 6){
    kb.push(letters.slice(i, i + 6).map((L)=>btn(L, `NCLT|${L}`)));
  }
  await send(chat, lines.join("\n"), {
    inline_keyboard: kb,
    remove_keyboard: true
  });
}
/** Шаг 2: марки на выбранную букву, пагинация. */ async function askCarBrand(chat, letter, page = 0) {
  const brands = brandsForLetter(letter);
  const from = page * BRAND_PAGE;
  const slice = brands.slice(from, from + BRAND_PAGE);
  const totalPages = Math.max(1, Math.ceil(brands.length / BRAND_PAGE) || 1);
  const lines = [
    `🚗 Марки на «<b>${esc(letter)}</b>» · стр. ${page + 1}/${totalPages} · ${brands.length} шт.`,
    "Выберите марку кнопкой (текст не нужен):"
  ];
  const kb = [];
  for(let i = 0; i < slice.length; i++){
    kb.push([
      btn(slice[i].slice(0, 64), `NCB|${letter}|${from + i}`)
    ]);
  }
  const nav = [];
  if (page > 0) nav.push(btn("⬅️", `NCBL|${letter}|${page - 1}`));
  if (from + BRAND_PAGE < brands.length) nav.push(btn("➡️", `NCBL|${letter}|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([
    btn("↩️ К буквам", "NCBR")
  ]);
  await send(chat, lines.join("\n"), {
    inline_keyboard: kb
  });
}
/** Шаг 3: все модели марки, пагинация + класс на кнопке. */ async function askCarModel(chat, brand, page = 0) {
  const models = listModelsForBrand(brand);
  const from = page * MODEL_PAGE;
  const slice = models.slice(from, from + MODEL_PAGE);
  const totalPages = Math.max(1, Math.ceil(models.length / MODEL_PAGE));
  const lines = [
    `🚗 Марка: <b>${esc(brand)}</b> · стр. ${page + 1}/${totalPages} · ${models.length} моделей`,
    "Выберите <b>модель</b> кнопкой (класс из классификатора):"
  ];
  const kb = [];
  slice.forEach((m, i)=>{
    const idx = from + i;
    const label = `${m.model} · ${formatCatalogClass(m.default_class)}`;
    kb.push([
      btn(label.slice(0, 64), `NCM|${idx}`)
    ]);
  });
  const nav = [];
  if (page > 0) nav.push(btn("⬅️", `NCML|${page - 1}`));
  if (from + MODEL_PAGE < models.length) nav.push(btn("➡️", `NCML|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([
    btn("↩️ К маркам", "NCBR")
  ]);
  await send(chat, lines.join("\n"), {
    inline_keyboard: kb
  });
}
async function beginVuAfterCar(chat, tgId, payload) {
  await setDialog(tgId, "new_vu", payload);
  const cls = payload.car_class ? formatCatalogClass(payload.car_class) : "—";
  await send(chat, `✅ Авто: <b>${esc(String(payload.car_brand || ""))} ${esc(String(payload.car_model || ""))}</b>\n` + `Класс/тариф: <b>${esc(cls)}</b>\n\n` + "Введите <b>номер водительского удостоверения</b>:", {
    remove_keyboard: true
  });
}
async function handleOtpCodeInput(chat, tgId, rawCode, existingPath, staffByPhone, p) {
  // Stuck mid-OTP while kill-switch is on: finish with stored phone (or treat input as phone).
  if (smsAuthDisabled()) {
    const dialog = await getDialog(tgId);
    const stored = String(dialog?.payload?.yandex_phone || "");
    const asPhone = toFleetPhone(rawCode);
    const phone = stored || asPhone;
    if (!phone) {
      return send(chat, "SMS временно отключено. Введите <b>номер телефона Яндекс Про</b> текстом (+7…).", {
        remove_keyboard: true
      });
    }
    console.warn("otp step: SMS_AUTH_DISABLED on — completing without verify");
    return completeYandexPhoneAfterOtp(chat, tgId, phone, existingPath, staffByPhone, p);
  }
  const purpose = existingPath ? "exist_yandex" : "new_yandex";
  const result = await verifyOtp(sb, tgId, purpose, rawCode);
  if (!result.ok) {
    return send(chat, `❌ ${result.error}`, otpResendKb(purpose));
  }
  return completeYandexPhoneAfterOtp(chat, tgId, result.phone, existingPath, staffByPhone, p);
}
async function parkShiftTotal(p) {
  try {
    return (await countFleetShiftRoster(fleet, p)).total;
  } catch (e) {
    console.error("home shift count:", e);
    return null;
  }
}
async function openStaffHome(chat, staff, alsoDriver) {
  const p = await park();
  if (!p) return send(chat, "Парк «Джигит» не настроен.", staffKeyboard(alsoDriver));
  const [text, kb] = await staffHome(sb, p.id, staff, await parkShiftTotal(p));
  await send(chat, "🛠 Кабинет сотрудника 👇", staffKeyboard(alsoDriver));
  await send(chat, text, {
    inline_keyboard: kb
  });
}
const dispatchPark = "jigit";
// Only normalize a complete greeting or thanks, never a request containing one.
function dispatchModelInput(body) {
  const phrase = body.trim().toLowerCase().replace(/[.!?…]+$/u, "").trim();
  if (/^(?:salom|assalomu alaykum|ассалому алайкум|салом|саламатсызбы|саламатсыңбы|салам алейкум)$/u.test(phrase)) return "Здравствуйте";
  if (/^(?:rahmat|катта раҳмат|katta rahmat|раҳмат|рахмат|ташаккур|чоң рахмат)$/u.test(phrase)) return "Спасибо";
  return body;
}
function dispatchText(text) {
  return localizeOutgoing(currentLanguage() ?? "ru", text);
}
async function dispatchMode() {
  const { data, error } = await sb.from("park_dispatch_control").select("mode").eq("park", dispatchPark).single();
  return error ? "unavailable" : data?.mode ?? "unavailable";
}
async function allowOldDispatcher() {
  return [
    "legacy",
    "pilot"
  ].includes(await dispatchMode());
}
async function dispatchTelegram(chat, text) {
  try {
    const r = await tg("sendMessage", {
      chat_id: chat,
      text
    });
    return r?.ok && r.result?.chat?.id === chat && Number.isSafeInteger(r.result?.message_id) && r.result.message_id > 0 ? Number(r.result.message_id) : null;
  } catch  {
    return null;
  }
}
function grokChatOpen(state) {
  return state?.step === "dispatch_compose" && Number(state.payload?.grok_until) > Date.now() && !!grokConfig(dispatchPark);
}
// Read-only advice. A staff case stays open even when we can explain the next step.
function helpTopic(body) {
  const s = body.toLowerCase().replace(/ё/g, "е");
  if (/верн|возвр|списа|переплат|лишн|удержа|сняли|списал/.test(s)) return "charge";
  if (/вывод|вывест|выплат/.test(s)) return "withdraw";
  if (/налич|безнал|способ.*оплат|доступ.*оплат|оплат.*доступ|оплат.*карт|naqd|нал акча|нақд/.test(s) || /^(карт(а|ой|у)|оба( способа)?|обоими( способами)?)[.! ]*$/.test(s)) return "payment";
  if (/достав|экспресс|курьер/.test(s)) return "delivery";
  if (/самозан|само зан|мой налог/.test(s)) return "tax";
  if (/договор|шартнома|келишим/.test(s)) return "contract";
  if (/увол|уйти из парка|удал.*аккаунт/.test(s)) return "leave";
  if (/комфорт|эконом|бизнес|класс|тариф/.test(s)) return "class";
  if (/смен[ауыое]|smena|сменаны|смен$/.test(s)) return "shift";
  if (/пригла|рефера|бонус/.test(s)) return "invite";
  if (/(^|[^а-я])код(а|ом)?([^а-я]|$)|смс|sms/.test(s)) return "code";
  if (/баланс|пополн/.test(s)) return "balance";
  if (/регистра|зарегистр/.test(s)) return "register";
  return "";
}
async function helpFacts(chat, kind) {
  if (!(chat > 0) || ![
    "shift",
    "charge",
    "class"
  ].includes(kind)) return "";
  try {
    const p = await park();
    if (!p?.id) return "";
    const link = ()=>sb.from("jigit_telegram").select("driver_id").eq("telegram_id", chat).maybeSingle();
    const id = (await link()).data?.driver_id;
    if (!id) return "";
    const { data: d } = await sb.from("drivers").select("car_class, car_class_source, balance").eq("id", id).eq("park_id", p.id).single();
    if (!d) return "";
    const { data: x, error } = await sb.from("shifts").select("started_at,source,price,telegram_id").eq("driver_id", id).eq("park_id", p.id).eq("status", "active").maybeSingle();
    if (error || (await link()).data?.driver_id !== id) return "";
    const label = new Map([
      [
        "econom",
        "Эконом"
      ],
      [
        "comfort",
        "Комфорт"
      ],
      [
        "comfort_plus",
        "Комфорт+"
      ],
      [
        "business",
        "Бизнес"
      ],
      [
        "premier",
        "Премьер"
      ],
      [
        "ultima",
        "Ультима"
      ]
    ]).get(d.car_class);
    const car = kind === "class" && label ? "В профиле парка указан класс «" + label + "». " : "";
    if (!x) return car + (kind === "shift" ? "Сейчас активной смены в парке нет. Если в приложении она отображается, уточните, на каком экране. " : "");
    if (x.source !== "bot" || Number(x.telegram_id) !== chat) return car;
    const cost = Number(x.price);
    const price = cost > 0 && Number.isFinite(cost) ? " Стоимость действующей смены " + cost + " ₽ в день." : "";
    if (kind !== "shift") return car + price.trim() + (price ? " " : "");
    if (!Number.isFinite(Date.parse(x.started_at))) return "";
    return "Смена активна." + price + " " + (canSelfEndShift(x.started_at) ? "Уже можно отключить самостоятельно. " : "Самостоятельное отключение доступно с " + selfEndLabel(x.started_at) + ". ");
  } catch  {
    return "";
  }
}
async function helpReply(chat, body, kind, lang) {
  const s = body.toLowerCase();
  const pick = (ru, uz, tg, ky)=>lang === "uz" ? uz : lang === "tg" ? tg : lang === "ky" ? ky : ru;
  const facts = lang === "ru" ? await helpFacts(chat, kind) : "";
  switch(kind){
    case "payment":
      return pick(/налич|безнал|карт|оба|обоими/.test(s) ? "Способ оплаты пока не изменён. В Яндекс Про нужный вариант отсутствует или при выборе появляется ошибка? Если есть ошибка, напишите её текст без реквизитов." : "Вам нужны заказы с оплатой наличными, картой или обоими способами? Если речь о выводе денег с баланса, напишите «вывод». Номер карты и коды не присылайте.", "Buyurtmalar uchun naqd pul, karta yoki ikkala usul ham kerakmi? Pul yechmoqchi bo‘lsangiz, shuni yozing. Karta raqami va kodlarni yubormang.", "Пардохти нақдӣ, бо корт ё ҳар ду лозим аст? Агар пулро аз ҳисоб гирифтан хоҳед, нависед. Рақами корт ва рамзҳоро нафиристед.", "Накталай, карта менен же эки ыкмада тең төлөнүүчү буйрутмалар керекпи? Акча чыгаруу жөнүндө болсо, тактаңыз. Карта номерин же кодду жибербеңиз.");
    case "shift":
      return pick(facts.startsWith("Сейчас") ? facts : (facts || "Самостоятельно отключить смену можно через 144 часа после включения. ") + "В кабинете нажмите «Отключить смену» и подтвердите. Пока смена активна, ежедневные списания продолжаются. Досрочно отключить её может сотрудник. Само сообщение смену не отключает.", "Smenani 144 soatdan keyin kabinetda o‘chirib, tasdiqlang. Ungacha faqat xodim o‘chira oladi. Smena faol bo‘lsa, har kuni pul yechiladi.", "Пас аз 144 соат бастро дар кабинет хомӯш ва тасдиқ кунед. Пештар танҳо корманд метавонад онро хомӯш кунад. Ҳангоми фаъол будани баст ҳар рӯз маблағ гирифта мешавад.", "144 сааттан кийин кабинеттен нөөмөттү өчүрүп, ырастаңыз. Ага чейин кызматкер гана өчүрө алат. Нөөмөт активдүү болсо, күн сайын акча алынат.");
    case "charge":
    case "balance":
    case "withdraw":
      return pick(facts + (kind === "withdraw" ? "Заявку на вывод удалось создать или ошибка появилась до подтверждения? " : kind === "charge" ? "Для сверки откройте историю операций и найдите спорную строку. Если списаний два, нужны обе строки. " : "Какая операция не отразилась на балансе? ") + "Укажите дату, сумму и название операции, если ещё не указали. Реквизиты и коды не нужны.", "Operatsiyalar tarixidan sana, summa va operatsiya nomini yozing. Karta ma’lumotlari va kodlarni yubormang.", "Аз таърихи амалиёт сана, маблағ ва номи амалиётро нависед. Маълумоти корт ва рамзҳоро нафиристед.", "Тарыхтан операциянын күнүн, суммасын жана атын жазыңыз. Карта маалыматын жана коддорду жибербеңиз.");
    case "class":
    case "delivery":
      return pick(facts + (kind === "delivery" ? "Откройте список тарифов в Яндекс Про. «Экспресс» отсутствует или виден, но недоступен? Если указана причина, напишите её." : "Откройте список тарифов в Яндекс Про и укажите, какие доступны для вашего автомобиля и какой нужен в парке. Изменение класса требует проверки сотрудником."), "Yandex Pro’da qaysi tariflar mavjud va qaysi biri kerak? Xato bo‘lsa, matnini yozing.", "Дар Яндекс Про кадом тарифҳо дастрасанд ва кадомаш лозим аст? Матни хаторо нависед.", "Яндекс Про тиркемесинде кайсы тарифтер жеткиликтүү жана кайсынысы керек? Ката болсо, текстин жазыңыз.");
    case "code":
      return pick("Не передавайте код даже сотруднику. Проверьте номер на экране и дождитесь окончания таймера повторной отправки. Где нужен код — в боте или Яндекс Про?", "Kodni hech kimga bermang. Taymer tugagach, qayta so‘rang. Kod qayerda kerak?", "Рамзро ба касе нагӯед. Пас аз анҷоми вақт онро боз дархост кунед. Рамз дар куҷо лозим аст?", "Кодду эч кимге бербеңиз. Таймер бүткөндө кайра сураңыз. Код кайда керек?");
  }
  if (lang === "ru") {
    if (/^(да|нет|понял[а]?|хорошо|ок|ясно|отправил[а]?|уже|оба|все)[.! ]*$/.test(s.trim())) return "Дополнение записано.";
    if (kind === "tax") return "У вас уже есть статус самозанятого в «Мой налог» или нужна помощь с регистрацией? Если статус есть, уточните, видите ли приглашение от парка. Документы сюда присылать не нужно.";
    if (kind === "contract") return "Если заявку уже подали, укажите примерную дату и какой статус видите в кабинете. Повторно подавать её для проверки не нужно. Если подать не получается, на каком шаге остановились?";
    if (kind === "leave") return "Уточните, нужно завершить работу с парком или только отключить платную смену? Это разные действия. Сообщение само по себе не закрывает смену и не прекращает списания.";
    if (kind === "invite") return "Вы хотите пригласить водителя или проверить начисление бонуса? Для проверки укажите примерную дату приглашения и виден ли водитель в списке приглашённых. Телефон не нужен.";
    if (kind === "register") return "На каком шаге остановилась регистрация — контакт, автомобиль или документы? Напишите текст ошибки без личных данных.";
  }
  return pick("Где возник вопрос — в боте или в Яндекс Про? Напишите, что хотели сделать и что видите на экране. Если уже всё описали, повторять не нужно.", "Muammo botdami yoki Yandex Pro’dami? Qaysi bosqichda to‘xtadingiz va ekranda nima yozilgan? Shaxsiy ma’lumotlarni yubormang.", "Мушкил дар бот аст ё дар Яндекс Про? Дар кадом қадам ва дар экран чӣ навишта шудааст? Маълумоти шахсиро нафиристед.", "Маселе боттобу же Яндекс Про тиркемесиндеби? Кайсы кадамда токтодуңуз жана экранда эмне жазылган? Жеке маалыматтарды жибербеңиз.");
}

async function loadDispatchFacts(chat, body) {
  const p = await park();
  const link = p ? (await sb.from("jigit_telegram").select("driver_id").eq("telegram_id", chat).maybeSingle()).data : null;
  const driverId = link?.driver_id || "";
  const driver = driverId && p ? (await sb.from("drivers").select("car_class, car_class_source, balance").eq("id", driverId).eq("park_id", p.id).maybeSingle()).data : null;
  const shift = driverId && p ? (await sb.from("shifts").select("price,status,ended_at").eq("driver_id", driverId).eq("park_id", p.id).eq("status", "active").maybeSingle()).data : null;
  const ended = !shift && driverId && p ? (await sb.from("shifts").select("ended_at,price,status").eq("driver_id", driverId).eq("park_id", p.id).eq("status", "ended").order("ended_at", { ascending: false }).limit(1).maybeSingle()).data : null;
  const car = driverId && p ? await driverBoundCar(p, driverId) : null;
  const carClass = driver?.car_class || "";
  const priceRow = carClass ? (await sb.from("jigit_shift_class_prices").select("price").eq("car_class", carClass).maybeSingle()).data : null;
  const correctPrice = priceRow ? Number(priceRow.price) : null;
  const shiftPrice = shift?.price == null ? null : Number(shift.price);
  let transactions = [];
  if (p && driverId) {
    try {
      const until = new Date();
      const from = new Date(until.getTime() - 16 * 86400000);
      const resp = await fleet(p, "/v2/parks/driver-profiles/transactions/list", {
        query: { park: { id: p.fleet_park_id, driver_profile: { id: driverId }, transaction: { event_at: { from: from.toISOString(), to: until.toISOString() } } } },
        limit: 200
      });
      transactions = Array.isArray(resp?.transactions) ? resp.transactions : [];
    } catch (e) {
      console.error("dispatch fleet list:", e);
    }
  }
  let bonusLine = "";
  if ("jigit_driver_referrals" && driverId) {
    const { data } = await sb.from("jigit_driver_referrals").select("status, amount").eq("inviter_driver_id", driverId).limit(200);
    const rows = data || [];
    const paid = rows.filter((r)=>r.status === "paid");
    bonusLine = "Приглашено записей: " + rows.length + ". Выплачено: " + paid.length + ".";
  } else if (driverId) bonusLine = "Отдельной таблицы реферальных бонусов у этого парка нет.";
  const charges = transactions.filter((t)=>Number(t.amount) < 0 && /смена|списание/i.test(String(t.description || ""))).sort((a, b)=>Date.parse(a.event_at) - Date.parse(b.event_at)).slice(-6).map((t)=>String(t.event_at).slice(0, 16) + " — " + (-Number(t.amount)) + " ₽, " + String(t.description || "списание"));
  const cats = car?.category || [];
  return {
    park: p,
    driverId,
    carClass,
    correctPrice,
    shiftPrice,
    shiftActive: !!shift,
    transactions,
    car,
    carLine: car ? [car.brand, car.model, car.year].filter(Boolean).join(", ") : "",
    classLabel: "",
    charges,
    bonusLine,
    expressOn: cats.some((c)=>String(c).toLowerCase() === "express" || /express/i.test(String(c))),
    classSource: driver?.car_class_source || "",
    balance: driver?.balance == null ? null : Number(driver.balance),
    balanceLimit: null,
    shiftEndedAt: ended?.ended_at || null,
    recentOps: transactions.slice().sort((a, b)=>Date.parse(b.event_at) - Date.parse(a.event_at)).slice(0, 8).map((row)=>String(row.event_at).slice(0, 16) + " " + Number(row.amount) + " " + String(row.description || "")),
    cashless: false,
    cashlessDone: false,
    body
  };
}
async function saveDecisionPlan(approvalId, plan) {
  if (!approvalId) return;
  const table = "jigit_staff_approvals";
  if (!table) return;
  await sb.from(table).update({
    execution_result: { protocol: "decision-v2", stage: "planned", plan }
  }).eq("id", approvalId).eq("status", "pending").is("execution_result", null);
}

async function getApprovalByMessageIdSafe(chat, event) {
  try {
    const tgId = Number(event);
    let messageId = "";
    if (Number.isSafeInteger(tgId) && tgId > 0) {
      const found = await sb.from("jigit_messages").select("id").eq("driver_telegram_id", chat).eq("driver_tg_message_id", tgId).eq("direction", "in").order("created_at", { ascending: false }).limit(1).maybeSingle();
      messageId = found.data?.id ? String(found.data.id) : "";
    }
    if (!messageId && event) messageId = String(event);
    if (!messageId) return null;
    const { data } = await sb.from("jigit_staff_approvals").select("id, body_preview, message_id").eq("message_id", messageId).eq("status", "pending").maybeSingle();
    return data || null;
  } catch { return null; }
}
async function cloudDispatch(chat, event, body, pilot, staffOnly, handoff, canSend, record, preset) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(chat + ":" + event));
  const event_key = Array.from(new Uint8Array(hash), (v)=>v.toString(16).padStart(2, "0")).join("");
  const log = ()=>sb.from("park_dispatch_log");
  const { data: claim, error } = await log().insert({
    park: dispatchPark,
    event_key,
    pilot
  }).select("id").single();
  if (error || !claim) {
    if (error?.code !== "23505") console.error("dispatch claim failed");
    return;
  }
  const finish = async (status, fields = {})=>{
    const { error } = await log().update({
      status,
      ...fields
    }).eq("id", claim.id);
    if (error) console.error("dispatch audit failed");
  };
  const lang = detectReplyLanguage(body, currentLanguage() ?? "ru");
  const enabled = !pilot && !!grokConfig(dispatchPark);
  const kind = pilot || preset ? "" : helpTopic(body);
  const eligible = enabled && !staffOnly && !preset;
  const respond = async ()=>{
    let reply = "", topic = null;
    let source = "waiting";
    let hold = false;
    if (!pilot && !preset) {
      try {
        const facts = await loadDispatchFacts(chat, body);
        const plan = buildDecision({
          body,
          transactions: facts.transactions,
          carClass: facts.carClass,
          correctPrice: facts.correctPrice,
          shiftPrice: facts.shiftPrice,
          car: facts.car,
          driverLabel: "Водитель"
        });
        hold = needsStaff(plan.kind) || (plan.kind === "refund" && !plan.statusOnly);
        if (plan.kind === "shift_off" && !facts.shiftActive) hold = false;
        if (/^📷/.test(String(body || ""))) {
          try {
            const prevPhotos = await sb.from("jigit_messages").select("id, body").eq("driver_telegram_id", chat).eq("direction", "in").order("created_at", { ascending: false }).limit(8);
            const rows = prevPhotos.data || [];
            const previousBodies = rows.slice(1).map((r)=>r.body);
            if (photoBurstSkip(previousBodies, body)) return finish("photo_burst");
          } catch {}
        }
        try {
          const latest = await sb.from("jigit_messages").select("driver_tg_message_id").eq("driver_telegram_id", chat).eq("direction", "in").order("created_at", { ascending: false }).limit(1).maybeSingle();
          const latestTg = Number(latest.data?.driver_tg_message_id);
          const eventTg = Number(event);
          if (Number.isSafeInteger(latestTg) && Number.isSafeInteger(eventTg) && latestTg > eventTg) return finish("coalesced", { model: "coalesced" });
        } catch {}
        let history = [];
        try {
          const prev = await sb.from("jigit_messages").select("body,direction").eq("driver_telegram_id", chat).order("created_at", { ascending: false }).limit(10);
          history = (prev.data || []).map((r)=>r.body).reverse();
        } catch {}
        
        const grokRaw = enabled ? await askDispatcherGrok({
          config: grokConfig(dispatchPark),
          language: lang,
          body,
          history,
          facts: {
            class: facts.carClass,
            classSource: facts.classSource,
            price: facts.correctPrice,
            shiftPrice: facts.shiftPrice,
            shiftActive: facts.shiftActive,
            shiftEndedAt: facts.shiftEndedAt,
            balance: facts.balance,
            balanceLimit: facts.balanceLimit,
            charges: facts.charges,
            recentOps: facts.recentOps,
            car: facts.carLine,
            express: facts.expressOn,
            cashless: facts.cashless,
            cashlessDone: facts.cashlessDone,
            bonus: facts.bonusLine,
            plan: { kind: plan.kind, action: plan.action, amount: plan.amount, charged: plan.charged, correct: plan.correct, executable: plan.executable, reason: plan.reason }
          },
          sb,
          requestId: claim.id
        }) : "";
        const grok = grokRaw && answerMatchesLanguage(grokRaw, lang, body) ? grokRaw : "";
        if (grok) {
          reply = grok;
          source = "grok";
        } else if (facts.cashlessDone) {
          reply = cashlessDoneNotice(lang, body);
          source = "action";
        } else {
          let recentWait = false;
          try {
            const lastOut = await sb.from("jigit_messages").select("body, created_at").eq("driver_telegram_id", chat).eq("direction", "out").order("created_at", { ascending: false }).limit(1).maybeSingle();
            const notice = waitNotice(lang, body);
            recentWait = !!(lastOut.data && lastOut.data.body === notice && Date.parse(lastOut.data.created_at) > Date.now() - 20 * 60000);
          } catch {}
          if (recentWait) return finish("waiting", { model: "waiting" });
          reply = waitNotice(lang, body);
          source = "waiting";
        }
        topic = hold ? null : 0;
        if (hold) {
          const approval = await getApprovalByMessageIdSafe(chat, event);
          if (approval?.id) await saveDecisionPlan(approval.id, plan);
        }
      } catch (e) {
        console.error("dispatcher:", e);
        source = "error";
      }
    }
    if (enabled && await driverRepliesPaused(sb)) return finish("suppressed");
    const resolved = source === "grok" && !hold;
    if (pilot && !resolved) return finish("pilot_failed");
    const ready = resolved || await handoff(claim.id);
    if (!await canSend()) return finish("suppressed");
    if (!reply) reply = waitNotice(lang, body);
    const text = withLanguage(lang, ()=>dispatchText(reply));
    const mid = await dispatchTelegram(chat, text);
    if (!mid) {
      if (!pilot) await handoff(claim.id);
      return finish("unconfirmed", { model: "unconfirmed" });
    }
    await finish(source === "waiting" ? "waiting" : hold ? "staff" : "delivered", {
      topic,
      model: source === "grok" ? "grok" : source === "waiting" ? "waiting" : source === "action" ? "action" : hold ? "approval" : source,
      sent_id: mid
    });
    await record(text, mid, resolved);

  };
  // Return the Telegram webhook promptly after a durable event claim.
  const runtime = globalThis.EdgeRuntime;
  if (eligible && runtime?.waitUntil) {
    runtime.waitUntil(respond().catch(async ()=>{
      console.warn("dispatch background review");
      await log().update({
        status: "review"
      }).eq("id", claim.id).eq("status", "processing");
    }));
    return;
  }
  await respond();
}
async function dispatchCommand(msg, chat) {
  if (!Number.isSafeInteger(chat) || chat <= 0 || msg.from?.id !== chat || msg.from?.is_bot || !Number.isSafeInteger(msg.message_id)) return false;
  const raw = String(msg.text || "").trim();
  if (!/^\/dispatch(?:\s|$)/i.test(raw)) return false;
  if (raw === "/dispatch") return false;
  const mode = await dispatchMode();
  const pilot = mode === "pilot";
  if (pilot) {
    if (msg.from.username?.toLowerCase() !== "ceob1t") return false;
    const { data } = await sb.from("hv_staff").select("telegram_id").eq("active", true).eq("role", "owner").eq("telegram_id", chat).maybeSingle();
    if (Number(data?.telegram_id) !== chat) return false;
  } else if (mode !== "live") return false;
  const body = raw.slice(9).trim();
  if (body.length < 2 || body.length > 2000) {
    await dispatchTelegram(chat, "Отправьте вопрос одним сообщением, например /dispatch Как изменить язык? До 2000 символов.");
    return true;
  }
  const activeDialog = pilot ? null : await getDialog(chat);
  if (activeDialog && activeDialog.step !== "dispatch_compose") {
    await dispatchTelegram(chat, "Завершите текущий диалог или отправьте /cancel, затем повторите вопрос.");
    return true;
  }
  const linked = pilot ? null : await linkedDriver(chat);
  await acceptDriverDispatchText(chat, chat, body, linked?.driver.id || null, false, msg.message_id, pilot);
  return true;
}
async function onMessage(msg) {
  if (msg.chat?.type !== "private") return;
  const chat = msg.chat.id;
  const tgId = msg.from.id;
  if (await dispatchCommand(msg, chat)) return;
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
      await send(chat, `✅ Договор <b>${esc(result.name || "")}</b> подписан (файл принят).\n` + "Отправляю файл водителю…", staffKeyboard(true));
      if (result.telegramId && await driverRepliesPaused(sb)) {
        await send(chat, "Файл принят. Водителю не отправлено: ответы выключены (jigit_driver_replies=off).");
      } else if (result.telegramId) {
        try {
          await notifyDriverSigned(send, sb, driverId);
          await tg("sendDocument", {
            chat_id: result.telegramId,
            document: fileId,
            caption: `📄 Подписанный трудовой договор — ${result.name || ""}`
          });
        } catch (e) {
          console.error("send signed to driver:", e);
          await send(chat, "⚠️ Файл принят, но не удалось отправить водителю в TG. Перешлите вручную.");
        }
      } else {
        await send(chat, "⚠️ У договора нет telegram_id водителя — перешлите файл вручную.");
      }
      const [text, kb] = await staffContractsPage(sb, "issued", 0);
      await send(chat, text, {
        inline_keyboard: kb
      });
      return;
    }
  }
  if (msg.contact) {
    if (msg.contact.user_id !== tgId) {
      if (await driverRepliesPaused(sb) && !await loadStaff(sb, tgId)) return;
      await send(chat, "⛔ Отправьте <b>свой</b> номер кнопкой «📱 Отправить номер телефона».", PHONE_KB);
      return;
    }
    const phone = String(msg.contact.phone_number || "");
    const staffByPhone = await loadStaff(sb, tgId, phone);
    if (!staffByPhone && await driverRepliesPaused(sb)) return;
    const p = await park();
    const dialog = await getDialog(tgId);
    const step = dialog?.step || "";
    // Яндекс Про — только ручной ввод + SMS; контакт TG не принимаем
    if (step === "new_yandex_phone" || step === "exist_yandex_phone" || step === "exist_wait_phone" || step === "new_otp_code" || step === "exist_otp_code") {
      return send(chat, "Номер Яндекс Про введите <b>текстом</b> (не кнопкой контакта) — на него придёт SMS-код.", {
        remove_keyboard: true
      });
    }
    if (step === "new_self_phone") {
      const fleet = toFleetPhone(phone);
      if (!fleet) return send(chat, "Не понял номер. Введите ещё раз или кнопкой контакта.");
      await setDialog(tgId, "new_yandex_phone", {
        ...dialog.payload,
        selfemployed_phone: fleet
      });
      return askYandexPhone(chat);
    }
    if (staffByPhone) {
      const staffBound = await bindStaffTelegram(staffByPhone, tgId);
      await clearDialog(tgId);
      await send(chat, "✅ Вход сотрудника по телефону из whitelist.", staffKeyboard(false));
      return openStaffHome(chat, staffBound, false);
    }
    if (await driverRepliesPaused(sb)) return;
    await send(chat, "Сначала выберите режим на экране /start:\n«🆕 Новый водитель» или «✅ Уже работаю».", {
      remove_keyboard: true
    });
    const [text, kb] = pathChoiceText("Водитель");
    await send(chat, text, {
      inline_keyboard: kb
    });
    return;
  }
  if (msg.text && isSharePhoneLabel(String(msg.text))) {
    if (await driverRepliesPaused(sb) && !await loadStaff(sb, tgId)) return;
    await send(chat, "Кнопка прислала текст, а не номер.\n" + "Нажмите <b>«📱 Отправить номер телефона»</b> внизу ещё раз — Telegram спросит «Поделиться номером».", PHONE_KB);
    return;
  }
  const linked = await linkedDriver(tgId);
  // staff по TG или по телефону привязанного водителя (owner +996… и т.п.)
  let staff = await loadStaff(sb, tgId, linked?.link.phone || linked?.driver.phone);
  let dialog = await getDialog(tgId);
  if (dialog?.step === "dispatch_compose" && dialog.payload?.grok_until && !grokChatOpen(dialog)) {
    await clearDialog(tgId);
    dialog = null;
  }
  // jigit_driver_replies=off: входящие сохраняем, водителю не пишем. Кабинет сотрудника жив.
  if (!staff && await driverRepliesPaused(sb)) {
    if (Array.isArray(msg.photo) && msg.photo.length) {
      const fileId = String(msg.photo[msg.photo.length - 1]?.file_id || "");
      const caption = String(msg.caption || "").trim();
      const mid = Number(msg.message_id);
      if (fileId) {
        await acceptDriverDispatchPhoto(chat, tgId, fileId, caption, linked?.driver.id || null, Number.isFinite(mid) ? mid : null, true);
      }
      return;
    }
    const text = String(msg.text || "").trim();
    if (text && !text.startsWith("/")) {
      await acceptDriverDispatchText(chat, tgId, text, linked?.driver.id || null, true);
    }
    return;
  }
  // --- переписка: cancel / compose / кнопка ---
  const menuText = canonicalMenu(String(msg.text || ""));
  const isStart = msg.text === "/start" || String(msg.text || "").startsWith("/start ");
  if (menuText === BTN_LANGUAGE) {
    await withLanguage(null, ()=>send(chat, languagePrompt, languageKeyboard()));
    return;
  }
  if (!isStart && needsLanguageChoice(await readLanguage(sb, tgId), !!linked, !!(staff && !linked))) {
    const payload = {
      ...dialog?.payload || {}
    };
    const resume = dialog?.step && dialog.step !== "await_language" ? dialog.step : String(payload.resume_step || "start");
    if (dialog?.step !== "await_language") await offerLanguage(chat, tgId, payload, resume);
    else await withLanguage(null, ()=>send(chat, languagePrompt, languageKeyboard()));
    return;
  }
  if (msg.text === "/cancel" && dialog?.step && (dialog.step === "dispatch_compose" || dialog.step === "staff_msg_compose")) {
    await clearDialog(tgId);
    return send(chat, "Ок, отменил.", linked ? driverKb(!!staff) : staff ? staffKeyboard(false) : undefined);
  }
  if (Array.isArray(msg.photo) && msg.photo.length) {
    const fileId = String(msg.photo[msg.photo.length - 1]?.file_id || "");
    const caption = String(msg.caption || "").trim();
    if (dialog?.step === "staff_contract_upload") {
      return send(chat, "Для договора пришлите файл документом, не сжатое фото.");
    }
    const formStep = !!dialog?.step && dialog.step !== "dispatch_compose" && (dialog.step.startsWith("new_") || dialog.step.startsWith("exist_") || dialog.step.startsWith("staff_") || dialog.step.startsWith("f") || dialog.step === "staff_msg_compose");
    if (formStep) {
      return send(chat, "Сейчас нужен текст этого шага. Фото диспетчеру — кнопкой «Связаться с диспетчером».");
    }
    if (fileId && (dialog?.step === "dispatch_compose" || linked)) {
      const mid = Number(msg.message_id);
      return acceptDriverDispatchPhoto(chat, tgId, fileId, caption, linked?.driver.id || null, Number.isFinite(mid) ? mid : null);
    }
    return send(chat, "Фото диспетчеру отправляет водитель парка. Откройте /start и привяжите профиль.");
  }
  if (dialog?.step === "dispatch_compose" && msg.text && (menuAliases.has(String(msg.text).trim()) || [
    BTN_ADMIN,
    BTN_DRIVER,
    BTN_STAFF_HOME,
    BTN_STAFF_TEAM
  ].includes(menuText))) {
    await clearDialog(tgId);
  } else if (dialog?.step === "dispatch_compose" && msg.text && !msg.text.startsWith("/")) {
    return acceptDriverDispatchText(chat, tgId, String(msg.text), linked?.driver.id || null, false, msg.message_id);
  }
  if (staff && dialog?.step === "staff_refund_amount" && msg.text && !msg.text.startsWith("/")) {
    return acceptStaffRefundAmount(chat, tgId, staff, dialog.payload || {}, String(msg.text));
  }
  if (staff && dialog?.step === "staff_msg_compose" && msg.text && !msg.text.startsWith("/")) {
    return acceptStaffComposeText(chat, tgId, staff, dialog.payload || {}, String(msg.text));
  }
  if (menuText === BTN_DISPATCH || msg.text === "/dispatch") {
    return beginDriverDispatchCompose(chat, tgId);
  }
  if (msg.text === "/start" || String(msg.text || "").startsWith("/start ")) {
    const startArg = String(msg.text || "").replace(/^\/start(?:@\w+)?\s*/i, "").trim();
    const refPayload = startArg ? await referralFromStartArg(startArg) : {};
    await clearDialog(tgId);
    if (Object.keys(refPayload).length) {
      await setDialog(tgId, "path_choice", refPayload);
    }
    // Staff (manager/owner) always goes to staff cabinet — even if also a linked driver.
    // No TG bind yet → askPhone with request_contact (whitelist phones).
    if (staff) {
      return openStaffHome(chat, staff, !!linked);
    }
    if (linked) {
      const p = await park();
      if (!p) return send(chat, "Парк временно недоступен.", driverKb(false));
      const d = await refresh(p, linked.driver);
      await send(chat, "Главное меню бота «Джигит» 👇", driverKb(false));
      const [text, kb] = await cabinet(p, d, linked.link);
      await send(chat, text, {
        inline_keyboard: kb
      });
      return;
    }
    if (needsLanguageChoice(await readLanguage(sb, tgId), false, false)) {
      await offerLanguage(chat, tgId, refPayload, "start");
      return;
    }
    if (refPayload.referral_code_used) {
      await send(chat, `🎁 Вы открыли бота по приглашению (<code>${esc(String(refPayload.referral_code_used))}</code>).` + `\nПосле регистрации и подтверждения сотрудником с баланса спишется <b>${CONNECT_FEE} ₽</b> за подключение.`);
    }
    return askPhone(chat);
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
    if (!p) return send(chat, "Парк недоступен.");
    const payload = {
      ...dialog.payload
    };
    if (dialog.step === "new_fio") {
      payload.full_name = String(msg.text).trim();
      if (String(payload.full_name ?? "").split(/\s+/).length < 2) {
        return send(chat, "Нужны минимум фамилия и имя. Введите ФИО полностью:");
      }
      const view = inviteStepView(payload);
      await setDialog(tgId, "new_invite_code", payload);
      return send(chat, view.text, {
        inline_keyboard: view.keyboard
      });
    }
    if (dialog.step === "new_invite_code") {
      const accepted = await acceptTypedInviteCode(sb, tgId, String(msg.text), payload);
      if (!accepted.ok) {
        await setDialog(tgId, "new_invite_code", accepted.payload);
        return send(chat, accepted.message, {
          inline_keyboard: accepted.keyboard
        });
      }
      await setDialog(tgId, "new_city", accepted.payload);
      await send(chat, accepted.message);
      return askCity(chat);
    }
    if (dialog.step === "new_self_phone") {
      const fleet = toFleetPhone(String(msg.text));
      if (!fleet) return send(chat, "Введите телефон для «Мой налог», например <code>+79991234567</code>.");
      payload.selfemployed_phone = fleet;
      await setDialog(tgId, "new_yandex_phone", payload);
      return askYandexPhone(chat);
    }
    if (dialog.step === "new_ie_address") {
      payload.id_doc_address = String(msg.text).trim();
      if (String(payload.id_doc_address ?? "").length < 5) return send(chat, "Укажите адрес регистрации ИП полностью:");
      const tax = String(payload.tax_system || "");
      if (tax === "USN" || tax === "USNP") {
        await setDialog(tgId, "new_ie_vat", payload);
        return send(chat, "Работаете с НДС?", {
          inline_keyboard: [
            [
              btn("Да, с НДС", "NVAT|1"),
              btn("Без НДС", "NVAT|0")
            ]
          ]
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
      await send(chat, "Выберите букву марки <b>кнопкой</b> ниже (ввод текстом отключён).");
      await setDialog(tgId, "new_car_letter", payload);
      return askCarLetter(chat);
    }
    if (dialog.step === "new_car_brand") {
      const letter = String(payload.car_letter || "A");
      await send(chat, "Выберите марку <b>кнопкой</b> из списка (текст не принимается).");
      await setDialog(tgId, "new_car_brand", payload);
      return askCarBrand(chat, letter, Number(payload.brand_page) || 0);
    }
    if (dialog.step === "new_car_model") {
      const brand = String(payload.car_brand || "");
      if (!brand) {
        await setDialog(tgId, "new_car_letter", payload);
        return askCarLetter(chat);
      }
      await send(chat, "Выберите модель <b>кнопкой</b> из списка (текст не принимается).");
      await setDialog(tgId, "new_car_model", payload);
      return askCarModel(chat, brand, Number(payload.model_page) || 0);
    }
    if (dialog.step === "new_vu") {
      const typed = String(msg.text).trim();
      const compact = typed.replace(/\s/g, "");
      const folded = typed.toLowerCase().replace(/ё/g, "е");
      if (typed === BTN_DISPATCH || menuAliases.has(typed) || /связат|диспетчер/.test(folded) || compact.length < 5 || !/\d/.test(compact)) {
        return send(chat, "Это не номер прав. Введите <b>номер водительского удостоверения</b> — в нём должны быть цифры.");
      }
      payload.license_number = typed;
      await setDialog(tgId, "new_vu_country", payload);
      return send(chat, "Страна выдачи ВУ:", {
        inline_keyboard: [
          [
            btn("🇰🇬 KGZ", "NVC|kgz"),
            btn("🇷🇺 RUS", "NVC|rus"),
            btn("🇺🇿 UZB", "NVC|uzb")
          ],
          [
            btn("🇰🇿 KAZ", "NVC|kaz"),
            btn("🇹🇯 TJK", "NVC|tjk")
          ]
        ]
      });
    }
    if (dialog.step === "new_vu_issue") {
      const iso = parseRuDate(String(msg.text));
      if (!iso) return send(chat, "Дата выдачи ВУ в формате <b>ДД.ММ.ГГГГ</b>:");
      payload.license_issue = iso;
      await setDialog(tgId, "new_vu_expiry", payload);
      return send(chat, "Срок действия ВУ <b>ДД.ММ.ГГГГ</b>:");
    }
    if (dialog.step === "new_vu_expiry") {
      const iso = parseRuDate(String(msg.text));
      if (!iso) return send(chat, "Срок действия ВУ в формате <b>ДД.ММ.ГГГГ</b>:");
      if (iso === String(payload.license_issue || "").slice(0, 10)) {
        return send(chat, "Срок ВУ не может совпадать с датой выдачи. Введите <b>срок</b> ещё раз, ДД.ММ.ГГГГ:");
      }
      payload.license_expiry = iso;
      const emp = String(payload.employment_type || "park_employee");
      const yandexPhone = String(payload.yandex_phone || "");
      // одна активная заявка на telegram
      try {
        await retireReplacedDriverReferrals(sb, tgId);
      } catch (e) {
        console.error("driver referral replace:", e);
      }
      await sb.from("jigit_park_applications").update({
        status: "rejected",
        reject_reason: "заменена новой заявкой",
        reviewed_at: new Date().toISOString()
      }).eq("telegram_id", tgId).eq("status", "pending");
      const city = payload.city === "msk" || payload.city === "other" || payload.city === "spb" ? payload.city : "spb";
      const parkPercent = Number(payload.park_percent) || NEW_DRIVER_PARK_PERCENT;
      const carBrand = payload.car_brand ? String(payload.car_brand) : null;
      const carModel = payload.car_model ? String(payload.car_model) : null;
      const carClass = payload.car_class && CAR_CLASSES.includes(payload.car_class) ? String(payload.car_class) : null;
      const ref = referralFromPayload(payload);
      const { data: app, error } = await sb.from("jigit_park_applications").insert({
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
        payload
      }).select("id").single();
      if (error || !app) {
        console.error("app insert:", error);
        await setDialog(tgId, "new_vu_expiry", payload);
        return send(chat, "❌ Не удалось сохранить заявку. Попробуйте ещё раз или /start.");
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
            lookupLicense: (id)=>fleetDriverLicense(p, id)
          }, notifyDriverReferral);
        } catch (e) {
          console.error("driver referral create:", e);
        }
      }
      await clearDialog(tgId);
      await notifyStaffNewApplication(app.id, String(payload.full_name || ""), yandexPhone, emp, city, parkPercent, carBrand, carModel, carClass);
      const carLine = carBrand || carModel ? `\nАвто: <b>${esc([
        carBrand,
        carModel
      ].filter(Boolean).join(" "))}</b>` + (carClass ? ` · ${esc(formatCatalogClass(carClass))}` : "") : "";
      return send(chat, "✅ <b>Заявка отправлена</b> сотрудникам парка." + carLine + "\n\n" + "Когда админ или сотрудник подтвердит — вас добавят в «Джигит» и откроется кабинет.\n" + "Пока ждёте, можно написать /start.", {
        remove_keyboard: true
      });
    }
  }
  if (!linked && !staff) {
    if (dialog?.step?.startsWith("new_") || dialog?.step?.startsWith("exist_")) {
      if (dialog.step === "new_fio") return beginNewDriver(chat, tgId);
      if (dialog.step === "new_invite_code") {
        const view = inviteStepView(dialog.payload || {});
        return send(chat, view.text, {
          inline_keyboard: view.keyboard
        });
      }
      if (dialog.step === "exist_yandex_phone" || dialog.step === "exist_wait_phone") {
        return beginExistingDriver(chat, tgId);
      }
      if (dialog.step === "exist_otp_code" || dialog.step === "new_otp_code") {
        return send(chat, "Введите 4-значный код из SMS или нажмите «Отправить код ещё раз».", otpResendKb(dialog.step.startsWith("exist") ? "exist_yandex" : "new_yandex"));
      }
      return send(chat, "Продолжите ввод или нажмите /start.");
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
    await send(chat, text, {
      inline_keyboard: kb
    });
    return;
  }
  if (staff && dialog?.step?.startsWith("staff_price|") && msg.text && !msg.text.startsWith("/")) {
    const carClass = dialog.step.slice("staff_price|".length);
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
    await send(chat, `✅ Цена для «${CAR_CLASS_LABEL[carClass]}»: <b>${money(price)}</b>`, staffKeyboard(!!linked));
    const [text, kb] = await staffPricesPage(sb);
    await send(chat, text, {
      inline_keyboard: kb
    });
    return;
  }
  if (staff && dialog?.step === "staff_bulk_amount" && msg.text && !msg.text.startsWith("/")) {
    const pOk = await park();
    if (!pOk) {
      await clearDialog(tgId);
      return send(chat, "Парк недоступен.", staffKeyboard(!!linked));
    }
    const parkPercent = Number(dialog.payload.park_percent);
    if (!PARK_PERCENTS.includes(parkPercent)) {
      await clearDialog(tgId);
      return send(chat, "Сначала выберите процент условий (3 / 4 / 6 / 8).", staffKeyboard(!!linked));
    }
    const raw = String(msg.text).replace(/\s/g, "").replace(",", ".");
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      return send(chat, "Введите сумму числом, например <b>500</b> (от 0.01 до 1 000 000 ₽):");
    }
    const total = await countChargeableDrivers(pOk.id, parkPercent);
    await setDialog(tgId, "staff_bulk_confirm", {
      amount,
      park_percent: parkPercent
    });
    return send(chat, `💸 <b>Подтверждение разового списания</b>\n\n` + `Фильтр условий: <b>${parkPercent}%</b>\n` + `Сумма с каждого: <b>${money(amount)}</b>\n` + `К списанию: <b>${total}</b> (не уволены, park_percent=${parkPercent})\n` + `Итого ориентир: <b>${money(amount * total)}</b>\n` + `Категория Fleet: <code>partner_service_manual</code>\n\n` + (total === 0 ? "⚠️ Никого с таким % в CRM. Сначала «🔄 Синк водителей».\n\n" : "") + `Списать сейчас?`, {
      inline_keyboard: [
        total ? [
          btn(`✅ Списать ${money(amount)} × ${total}`, "SBY"),
          btn("❌ Отмена", "SBN")
        ] : [
          btn("❌ Отмена", "SBN")
        ]
      ]
    });
  }
  if (linked && (dialog?.step === "shift_car_search" || dialog?.step === "add_car_plate") && msg.text && !msg.text.startsWith("/")) {
    const pOk = await park();
    if (!pOk) {
      await clearDialog(tgId);
      return send(chat, "Парк недоступен.", driverKb(!!staff));
    }
    const plate = normalizePlate(String(msg.text).trim());
    const forAdd = dialog.step === "add_car_plate";
    const purpose = forAdd ? "add" : "shift";
    if (plate.length < 3) {
      return send(chat, "Госномер слишком короткий. Пример: <code>А123ВС777</code>", driverKb(!!staff));
    }
    try {
      const cars = await findCarsByPlate(pOk, plate);
      if (!cars.length) {
        await setDialog(tgId, "add_car_create", {
          plate,
          purpose,
          ...purpose === "shift" ? {
            city: parseCityCode(String(dialog.payload?.city || linked.driver.city || "spb"))
          } : {}
        });
        return send(chat, `По «${esc(plate)}» в парке ничего не найдено.\n\n` + "Можно <b>завести новое авто</b> в Яндекс Про — бот спросит марку, год, цвет, VIN, СТС, КПП и топливо, " + "создаст машину, привяжет к вам и назначит класс из каталога.", {
          inline_keyboard: plateNotFoundKb(plate, purpose)
        });
      }
      await clearDialog(tgId);
      const [text, kb] = await plateSearchResultsKb(plate, cars, forAdd ? "AC" : "BC", forAdd ? "CA" : "BS", forAdd ? "R" : "B");
      return send(chat, text, {
        inline_keyboard: kb
      });
    } catch (e) {
      console.error("car search:", e);
      return send(chat, `❌ Поиск не удался: ${esc(String(e).slice(0, 200))}`, driverKb(!!staff));
    }
  }
  if (linked && (dialog?.step === "add_car_year" || dialog?.step === "add_car_vin" || dialog?.step === "add_car_sts") && msg.text && !msg.text.startsWith("/")) {
    const payload = {
      ...dialog.payload || {}
    };
    if (dialog.step === "add_car_year") {
      const year = parseCarYear(String(msg.text));
      if (!year) {
        return send(chat, "Введите <b>год выпуска</b> числом, например <code>2018</code> (1985–текущий+1):");
      }
      payload.year = year;
      // класс с учётом года из каталога
      if (payload.car_brand && payload.car_model) {
        const models = listModelsForBrand(String(payload.car_brand));
        const want = normalizeCarToken(String(payload.car_model));
        const row = models.find((m)=>m.model === payload.car_model) || models.find((m)=>normalizeCarToken(m.model) === want);
        if (row) payload.car_class = classForYear(row, year);
      }
      await setDialog(tgId, "add_car_color", payload);
      return askCreateCarColor(chat);
    }
    if (dialog.step === "add_car_vin") {
      const vin = normalizeVin(String(msg.text));
      if (!isValidVin(vin)) {
        return send(chat, "VIN: 11–17 символов (латиница/цифры, без I/O/Q). Пример: <code>XW8ZZZ61ZHG012345</code>");
      }
      payload.vin = vin;
      await setDialog(tgId, "add_car_sts", payload);
      return send(chat, "📄 Введите номер <b>СТС</b> (свидетельство о регистрации, без пробелов), например <code>77АА123456</code>:");
    }
    // add_car_sts
    const sts = normalizeSts(String(msg.text));
    if (!isValidSts(sts)) {
      return send(chat, "СТС: 8–15 символов (серия и номер без пробелов). Попробуйте ещё раз:");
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
    return send(chat, text, {
      inline_keyboard: kb
    });
  }
  // --- сотрудник (без обязательного профиля водителя) ---
  if (staff && (msg.text === BTN_ADMIN || msg.text === BTN_STAFF_HOME || msg.text === "/admin" || msg.text === BTN_STAFF_TEAM || msg.text === "/start" && !linked)) {
    if (msg.text === BTN_STAFF_TEAM) {
      const [text, kb] = await staffTeamPage(sb, staff);
      await send(chat, text, {
        inline_keyboard: kb
      });
      return;
    }
    return openStaffHome(chat, staff, !!linked);
  }
  if (!linked) {
    // сотрудник без водительского профиля
    if (menuText === BTN_LOGOUT) {
      await clearDialog(tgId);
      await send(chat, "👋 Вы вышли из меню сотрудника. Напишите /start, чтобы снова войти.", {
        remove_keyboard: true
      });
      return;
    }
    return openStaffHome(chat, staff, false);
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
    const payload = {
      ...dialog.payload,
      [step.key]: value
    };
    const next = idx + 1;
    if (next < FIELD_STEPS.length) {
      await setDialog(tgId, `f${next}`, payload);
      await send(chat, `✅ Сохранил.\n\n${FIELD_STEPS[next].prompt}`);
      return;
    }
    await setDialog(tgId, "confirm", payload);
    const dates = defaultContractDates();
    await send(chat, "Проверьте данные:\n\n" + `ФИО: <b>${esc(payload.full_name)}</b>\n` + `Гражданство: ${esc(payload.citizenship)}\n` + `Дата рождения: ${esc(payload.birth_date)}\n` + `Паспорт: ${esc(payload.passport_number)}\n` + `ИНН: ${esc(payload.inn)} · СНИЛС: ${esc(payload.snils)}\n` + `Адрес: ${esc(payload.address)}\n` + `Срок договора: ${esc(payload.contract_start || dates.contract_start)} — ${esc(payload.contract_end || dates.contract_end)}\n` + `Работодатель: ООО «АВТОСИЛА» · оклад 40 000 ₽`, {
      inline_keyboard: [
        [
          btn("✅ Сформировать договор", "COK"),
          btn("❌ Заново", "C")
        ]
      ]
    });
    return;
  }
  if (menuText === BTN_LOGOUT) {
    await sb.from("jigit_telegram").delete().eq("telegram_id", tgId);
    await clearDialog(tgId);
    await send(chat, "👋 Вы вышли.", {
      remove_keyboard: true
    });
    return askPhone(chat);
  }
  if (!link.path) {
    await send(chat, "Главное меню бота «Джигит» 👇", driverKb(!!staff));
    const [text, kb] = pathChoiceText(d.first_name || fullName(d));
    await send(chat, text, {
      inline_keyboard: kb
    });
    return;
  }
  if (menuText === BTN_CONTRACT || msg.text === "/contract") {
    return startContract(chat, tgId, d);
  }
  if (menuText === BTN_VPN || msg.text === "/vpn") {
    return askVpnPaymentConfirm(chat, parkOk, d, link);
  }
  // любая кнопка reply-меню / неизвестный текст → кабинет + постоянная reply-клава
  await send(chat, menuText === BTN_DRIVER || menuText === BTN_CABINET || msg.text === BTN_DRIVER ? "Кабинет водителя 👇" : "Главное меню бота «Джигит» 👇", driverKb(!!staff));
  d = await refresh(parkOk, d);
  const [text, kb] = await cabinet(parkOk, d, link);
  await send(chat, text, {
    inline_keyboard: kb
  });
}
function manualReview(summary) {
  return {
    summary,
    reply: "",
    complete: false
  };
}
function pendingPlan(body, facts) {
  return buildDecision({ body, transactions: facts.transactions, carClass: facts.carClass, correctPrice: facts.correctPrice, shiftPrice: facts.shiftPrice, car: facts.car, driverLabel: "Водитель" });
}
async function runApprovedAction(p, driverId, target, body, created, savedPlan) {
  const action = approvalIntent(body);
  const savedRefund = savedPlan && savedPlan.action === "refund" && savedPlan.executable && savedPlan.amount != null && savedPlan.txId;
  if (action.type === "manual" && !savedRefund) return manualReview("Нужно решение сотрудника. Автоматических изменений нет. Ответьте вручную.");
  if (!driverId || !Number.isSafeInteger(target) || target <= 0) return manualReview("Нет подтверждённой привязки водителя.");
  const { data: link } = await sb.from("jigit_telegram").select("driver_id").eq("telegram_id", target).eq("driver_id", driverId).single();
  const driver = ()=>sb.from("drivers").select("id,car_class,car_class_source,work_rule_id").eq("park_id", p.id).eq("id", driverId).single();
  if (!link || !(await driver()).data) return manualReview("Не совпадает привязка водителя к парку или Telegram.");
  if (action.type === "refund" || savedRefund) {
    try {
      const saved = savedPlan && savedPlan.amount != null && savedPlan.txId ? savedPlan : null;
      if (!saved) return manualReview("Нет сохранённой суммы возврата. Деньги не менялись.");
      const facts = await loadDispatchFacts(target, body);
      const plan = typeof pendingPlan === "function" ? pendingPlan(body, facts) : buildDecision({ body, transactions: facts.transactions, carClass: facts.carClass, correctPrice: facts.correctPrice, shiftPrice: facts.shiftPrice, car: facts.car, driverLabel: "Водитель" });
      if (!plan?.executable || plan.action !== "refund") return manualReview((plan?.reason || "Сумма возврата не подтверждена.") + " Деньги не менялись.");
      if (Number(plan.amount) !== Number(saved.amount) || String(plan.txId) !== String(saved.txId)) {
        return manualReview("Сумма или списание изменились относительно согласованной карточки. Нужно новое согласование. Деньги не менялись.");
      }
      return await refundDuplicateCharge({
        park: p,
        driverId,
        body,
        fleet,
        idem: fleetIdempotencyToken,
        correctPrice: facts.correctPrice,
        shiftPrice: facts.shiftPrice,
        expected: { amount: saved.amount, txId: saved.txId }
      });
    } catch {
      return manualReview("Не удалось проверить повторное списание. Деньги не менялись.");
    }
  }
  const active = ()=>sb.from("shifts").select("id,price,source,started_at").eq("park_id", p.id).eq("driver_id", driverId).eq("status", "active").maybeSingle();
  const { data: shift, error } = await active();
  if (error) return manualReview("Не удалось однозначно определить активную смену.");
  if (shift && (!(Date.parse(shift.started_at) <= Date.parse(created)) || shift.source !== "bot")) return manualReview("Смена импортирована или началась после запроса. Проверьте вручную.");
  if (action.type === "off") {
    if (!shift) return {
      summary: "Активной смены нет. Изменений нет.",
      reply: "Проверили вашу смену. Она уже отключена.",
      complete: true
    };
    const { data: ended } = await sb.from("shifts").update({
      status: "ended",
      ended_at: new Date().toISOString(),
      ended_reason: "сотрудник подтвердил запрос водителя",
      next_charge_at: null
    }).eq("park_id", p.id).eq("id", shift.id).eq("driver_id", driverId).eq("status", "active").eq("source", "bot").select("id,status,next_charge_at").single();
    if (ended?.status !== "ended" || ended.next_charge_at !== null) return manualReview("Отключение не подтверждено. Проверьте смену.");
    try {
      const current = await active();
      if (current.data || current.error) throw Error("shift changed");
      const rule = await setDriverWorkPercent(sb, p, driverId, SHIFT_OFF_PARK_PERCENT, {
        preferShift: false
      });
      if ((await driver()).data?.work_rule_id !== rule.workRuleId) throw Error("rule");
      return {
        summary: "Смена отключена. Следующее списание отменено. Условия без смены установлены.",
        reply: "Ваша смена отключена. Следующее списание по ней отменено.",
        complete: true
      };
    } catch  {
      return {
        summary: "Смена отключена. Проверьте условия без смены в Fleet.",
        reply: "Смена отключена. Следующее списание по ней отменено. Условия работы требуют проверки.",
        complete: false
      };
    }
  }
  if (action.type === "cashless") {
    return manualReview("Проверьте способ оплаты вручную. Настройки не изменены.");
  }
  if (action.type === "express") {
    const car = await driverBoundCar(p, driverId);
    if (!car?.id) return manualReview("Не найдено привязанное авто в Fleet.");
    try {
      const change = await enableExpressCategory(sb, p, driverId);
      if (change.vehicleId !== car.id) throw Error("vehicle changed");
      return {
        summary: change.already ? "Экспресс на машине уже был. Класс и цена смены не менялись." : "Экспресс подключён. Класс и цена смены не менялись.",
        reply: change.already ? "Экспресс на вашей машине уже подключён. Класс и цена смены не менялись." : "Экспресс подключён на вашей машине. Класс и цена смены не менялись.",
        complete: true
      };
    } catch {
      return manualReview("Не удалось подтвердить подключение Экспресса. Класс и цена смены не менялись.");
    }
  }
  const cls = action.cls;
  const price = await classShiftPrice(cls);
  if (!price || !Number.isFinite(price) || price <= 0) return manualReview("Не найдена цена класса в этом парке.");
  const car = await driverBoundCar(p, driverId);
  if (!car?.id) return manualReview("Не найдено привязанное авто в Fleet.");
  try {
    const change = await setDriverCarClass(sb, p, driverId, cls, {
      vehicleId: car.id,
      shiftId: shift?.id ?? null
    });
    const after = (await driver()).data;
    const updated = await active();
    const bound = await driverBoundCar(p, driverId);
    if (!after || after.car_class !== cls || after.car_class_source !== "manual" || bound?.id !== car.id || change.vehicleId !== car.id || change.shiftPrice !== price || updated.error || updated.data?.id !== shift?.id || updated.data && Number(updated.data.price) !== price) throw Error("verify");
    const result = "Установлен класс «" + CAR_CLASS_LABEL[cls] + "». Стоимость смены — " + price + " ₽ в день.";
    return {
      summary: result + (shift ? " Цена активной смены проверена." : " Активной смены нет.") + " Прошлые списания не менялись.",
      reply: result + " Предыдущие списания не пересчитывались.",
      complete: true
    };
  } catch  {
    return manualReview("Изменение класса не подтверждено полностью. Сверьте категории Fleet, карточку и цену смены перед повтором.");
  }
}
async function reviewShiftCharge(p, driver, target, message, created, text) {
  return checkPrice({
    db: sb,
    prefix: "jigit",
    parkId: p.id,
    fleetPark: p.fleet_park_id,
    driver,
    target,
    message,
    created,
    text,
    language: await readLanguage(sb, target) ?? "ru",
    postList: (payload)=>fleet(p, "/v2/parks/driver-profiles/transactions/list", payload)
  });
}

async function acceptStaffRefundAmount(chat, tgId, staff, payload, raw) {
  const approvalId = String(payload?.approval_id || "");
  const amount = Number(String(raw || "").replace(",", ".").replace(/[^\d.]/g, ""));
  if (!approvalId || !Number.isFinite(amount) || amount < 50 || amount > 20000) {
    await send(chat, "Нужна сумма от 50 до 20000. Деньги не менялись.");
    return;
  }
  const pending = await getApproval(sb, approvalId);
  if (!pending || pending.status !== "pending" || pending.execution_result?.stage !== "planned") {
    await clearDialog(tgId);
    await send(chat, "Карточка уже не открыта. Деньги не менялись.");
    return;
  }
  const msg = await getMessage(sb, pending.message_id);
  const body = msg?.body || "";
  const facts = await loadDispatchFacts(pending.driver_telegram_id, body);
  const plan = buildDecision({ body, transactions: facts.transactions, carClass: facts.carClass, correctPrice: facts.correctPrice, shiftPrice: facts.shiftPrice, car: facts.car, driverLabel: "Водитель" });
  if (!plan?.executable || plan.action !== "refund" || Number(plan.amount) !== amount) {
    await send(chat, "Эта сумма не совпадает с текущим расчётом Fleet. Карточка не изменена, деньги не двигались.");
    return;
  }
  const saved = pending.execution_result.plan || {};
  if (saved.txId && plan.txId && String(saved.txId) !== String(plan.txId) && Number(saved.amount) === amount) {
    await send(chat, "Списание в Fleet изменилось. Нужна новая карточка. Деньги не двигались.");
    return;
  }
  plan.version = Number(saved.version || 1) + 1;
  await sb.from("jigit_staff_approvals").update({
    execution_result: { protocol: "decision-v2", stage: "planned", plan }
  }).eq("id", approvalId).eq("status", "pending").eq("execution_result->>stage", "planned");
  await clearDialog(tgId);
  await send(chat, "Сумма на карточке теперь " + String(amount).replace(".", ",") + " ₽. Подтвердите её отдельно. Деньги пока не двигались.");
}
async function onStaffCallback(cq, staff, alsoDriver) {
  const chat = cq.message.chat.id;
  const msgId = cq.message.message_id;
  const data = String(cq.data || "");
  const p = await park();
  if (!p) return answer(cq.id, "Парк недоступен");
  if (data === "S") {
    await answer(cq.id);
    const [text, kb] = await staffHome(sb, p.id, staff, await parkShiftTotal(p));
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SM|")) {
    const section = data.slice(3);
    if (![
      "q",
      "d",
      "f",
      "s",
      "t"
    ].includes(section)) {
      return answer(cq.id, "Неизвестный раздел", true);
    }
    await answer(cq.id);
    let fleetShifts = null;
    if (section === "d") {
      try {
        fleetShifts = await countFleetShiftRoster(fleet, p);
      } catch (e) {
        console.error("shift count:", e);
        fleetShifts = {
          total: 0,
          summary: `Счёт смен Fleet не удался: ${String(e).slice(0, 160)}`
        };
      }
    }
    const [text, kb] = await staffSection(sb, p.id, staff, section, fleetShifts);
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
    if (opened) await showThreadPhotos(chat, opened.thread_key);
    return;
  }
  if (data.startsWith("SMT|")) {
    await answer(cq.id);
    const driverId = data.slice(4);
    const [text, kb] = await staffDriverThreadCard(sb, driverId);
    await edit(chat, msgId, text, kb);
    const { data: shots } = await sb.from("jigit_messages").select("photo_file_id, created_at").eq("driver_id", driverId).not("photo_file_id", "is", null).order("created_at", {
      ascending: false
    }).limit(4);
    for (const fileId of recentPhotoFileIds([
      ...shots || []
    ].reverse())){
      try {
        await sendPhoto(chat, fileId, "📷 Фото из переписки");
      } catch  {}
    }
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
      thread_key: msgRow.thread_key
    });
    return send(chat, composePromptStaff(`TG ${msgRow.driver_telegram_id}`));
  }
  if (data.startsWith("SAP|") && !data.startsWith("SAPI|") && !data.startsWith("SAPC|") && !data.startsWith("SAPR|")) {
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

  if (data.startsWith("SAPN|")) {
    const approvalId = data.slice(5);
    const pending = await getApproval(sb, approvalId);
    if (!pending || pending.status !== "pending" || pending.execution_result?.protocol !== "decision-v2" || pending.execution_result?.stage !== "planned") {
      return answer(cq.id, "Сумму можно менять только у новой открытой карточки.", true);
    }
    if (pending.execution_result?.plan?.action !== "refund") return answer(cq.id, "Эта карточка не про возврат.", true);
    await setDialog(cq.from.id, "staff_refund_amount", { approval_id: approvalId });
    await answer(cq.id, "Напишите новую сумму");
    await send(chat, "Напишите новую сумму возврата в рублях. Деньги не двинутся, пока снова не подтвердите карточку. Отмена: /cancel.");
    return;
  }
  if (data.startsWith("SAPC|") || data.startsWith("SAPM|") || data.startsWith("SAPQ|")) {
    const approvalId = data.split("|")[1];
    const table = ()=>sb.from("jigit_staff_approvals");
    const show = async ()=>{
      const [text, kb] = await staffApprovalCard(sb, approvalId);
      const edited = cq.message.photo ? null : await edit(chat, msgId, text, kb).catch(()=>null);
      if (!edited?.ok && !String(edited?.description).includes("not modified")) await send(chat, text, {
        inline_keyboard: kb
      });
    };
    const pending = await getApproval(sb, approvalId);
    if (!pending) return answer(cq.id, "Согласование не найдено", true);
    if (data.startsWith("SAPM|")) {
      const close = await table().update({
        status: "confirmed",
        decision_note: "closed manually",
        execution_result: {
          ...pending.execution_result,
          stage: "manual_done",
          closed_by: staff.id,
          closed_at: new Date().toISOString()
        }
      }).eq("id", approvalId).eq("status", "pending").eq("execution_result->>stage", "review").select("id").maybeSingle();
      await answer(cq.id, close.data ? "Отмечено как разобранное вручную" : "Обновляю карточку");
      return show();
    }
    const recheck = data.startsWith("SAPQ|");
    const oldManual = pending.execution_result?.stage === "review" && pending.execution_result.action === "manual" && pending.execution_result.delivery === "none" && pending.kinds.join() === "pricing";
    const planned = pending.execution_result?.protocol === "decision-v2" && pending.execution_result?.stage === "planned";
    const refundRetry = false;
    if (!planned) {
      await answer(cq.id, pending.execution_result?.stage ? "Показываю текущее состояние" : "Старая карточка. Автоматически деньги и настройки не меняю.", true);
      return show();
    }
    if (pending.status !== "pending" || (recheck ? !oldManual : !!pending.execution_result?.stage && pending.execution_result?.stage !== "planned" && !refundRetry)) {
      await answer(cq.id, "Показываю текущее состояние");
      return show();
    }
    const msg = await getMessage(sb, pending.message_id);
    if (!msg || msg.direction !== "in" || msg.thread_key !== pending.thread_key || msg.driver_id !== pending.driver_id || Number(msg.driver_telegram_id) !== pending.driver_telegram_id) return answer(cq.id, "Проверьте привязку обращения", true);
    const target = pending.driver_telegram_id;
    const body = msg.body || "";
    const intent = approvalIntent(body);
    const savedRefund = pending.execution_result?.plan?.action === "refund" && pending.execution_result?.plan?.executable;
    const audit = !savedRefund && pending.kinds.join() === "pricing" && isPriceCheck(body);
    if (recheck && !audit) return answer(cq.id, "Нужно проверить обращение вручную", true);
    const savedPlan = pending.execution_result?.plan || null;
    if (savedPlan?.action === "refund" && data.startsWith("SAPC|")) {
      const parts = data.split("|");
      const shown = parts[3] !== undefined && parts[3] !== "" ? Number(parts[3]) : null;
      const ver = parts[2] || "";
      if (shown == null) {
        const rows = cq.message?.reply_markup?.inline_keyboard || [];
        for (const row of rows) for (const b of row || []) {
          if (String(b.callback_data || "") !== data) continue;
          const m = String(b.text || "").match(/(\d+(?:[.,]\d+)?)/);
          if (m) shown = Number(m[1].replace(",", "."));
        }
      }
      if (shown == null || Math.abs(shown - Number(savedPlan.amount)) > 0.009 || (ver && String(savedPlan.version || 1) !== ver) || (!ver && Number(savedPlan.version || 1) > 1)) {
        await answer(cq.id, "Эта кнопка устарела. Откройте карточку заново. Деньги не менялись.", true);
        return show();
      }
    }
    const started = {
      protocol: "decision-v2",
      stage: "running",
      plan: savedPlan,
      kinds: pending.kinds,
      action: audit ? "price_check" : intent.type
    };
    // A single conditional update wins against all other staff cards, including rejection.
    const claimQuery = table().update({
      execution_result: started,
      decided_by_staff_id: staff.id,
      decided_by_telegram_id: cq.from.id,
      decided_at: new Date().toISOString(),
      decision_note: audit ? "read-only shift check" : intent.type === "manual" ? "manual review" : "approved via staff TG"
    }).eq("id", approvalId).eq("status", "pending");
    const claim = await claimQuery.eq("execution_result->>stage", "planned").select("id").maybeSingle();
    if (!claim.data) {
      await answer(cq.id, claim.error ? "Не удалось принять решение" : "Обновляю карточку", !!claim.error);
      return show();
    }
    await answer(cq.id, audit ? "Сверяю списания в Fleet…" : "Проверяю результат…").catch(()=>{});
    let outcome;
    try {
      const eligible = !!savedRefund || (!!msg.body && pending.kinds.length === 1 && pending.kinds[0] === (intent.type === "off" ? "shift_off" : "pricing"));
      outcome = audit ? await reviewShiftCharge(p, pending.driver_id, target, msg.id, msg.created_at, body) : eligible ? await runApprovedAction(p, pending.driver_id, target, body, msg.created_at, pending.execution_result?.plan) : manualReview("Нужно решение сотрудника. Автоматических изменений нет. Ответьте вручную.");
    } catch  {
      outcome = manualReview("Не удалось проверить результат. Сверьте данные вручную.");
    }
    const result = {
      ...started,
      ...outcome,
      delivery: "none",
      stage: "review",
      outbound: ""
    };
    if (outcome.reply) {
      try {
        if (await driverRepliesPaused(sb)) result.delivery = "paused";
        else {
          const reply = outcome.reply;
          result.reply = reply;
          result.delivery = "unconfirmed";
          const out = await insertMessage(sb, {
            thread_key: msg.thread_key,
            direction: "out",
            body: reply,
            driver_telegram_id: target,
            driver_id: pending.driver_id,
            application_id: pending.application_id,
            staff_id: staff.id,
            staff_telegram_id: Number(cq.from.id),
            reply_to_id: msg.id
          });
          result.outbound = out.id;
          const sent = await send(target, esc(reply), undefined, Number(msg.driver_tg_message_id) || undefined);
          const mid = Number(sent?.result?.message_id);
          if (sent?.ok && sent.result.chat?.id === target && Number.isSafeInteger(mid) && mid > 0) {
            result.delivery = "sent";
            const logged = await sb.from("jigit_messages").update({
              driver_tg_message_id: mid
            }).eq("id", out.id).select("id").single();
            if (logged.error) result.summary += " Проверьте запись отправки в переписке.";
            if (outcome.complete) await sb.from("jigit_messages").update({
              answered_at: new Date().toISOString(),
              answered_by: "staff:" + staff.id
            }).eq("id", msg.id).eq("direction", "in").is("answered_at", null);
          }
        }
      } catch  {
        result.summary += " Проверьте историю отправки.";
      }
    }
    const done = outcome.complete && result.delivery === "sent";
    result.stage = done ? "done" : "review";
    const saved = await table().update({
      execution_result: result,
      status: done ? "confirmed" : "pending"
    }).eq("id", approvalId).eq("status", "pending").eq("execution_result->>stage", "running").select("id").single();
    if (!saved.data) return send(chat, "⚠️ Результат не записан. Не повторяйте действие.\n" + esc(receipt(result)));
    return show();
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
      note: "rejected via staff TG"
    });
    if (!decided) return answer(cq.id, "Уже обработан другим", true);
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
        byLabel: staff.note || staff.phone || `staff:${staff.id}`
      });
    } catch (e) {
      console.error("approval reject driver reply:", e);
    }
    const [text, kb] = await staffApprovalCard(sb, approvalId);
    return edit(chat, msgId, `❌ <b>Отклонено</b>\n\n${text}`, kb);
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
      thread_key: threadKeyForApplication(appId)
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
      thread_key: threadKeyForDriverTg(tgLink.telegram_id)
    });
    return send(chat, composePromptStaff(`TG ${tgLink.telegram_id}`));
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
    const { data: app } = await sb.from("jigit_park_applications").select("*").eq("id", appId).maybeSingle();
    if (!app || app.status !== "pending" && app.status !== "approved") {
      return answer(cq.id, "Заявка уже обработана", true);
    }
    if (app.status === "approved" && app.driver_id) {
      await answer(cq.id, "Уже в парке");
      const [cardText, cardKb] = await staffAppCard(sb, appId);
      return edit(chat, msgId, `✅ <b>${esc(app.full_name)}</b> уже в парке. Повторно профиль не создаю и 3000 ₽ второй раз не списываю.\n\n` + cardText, cardKb);
    }
    const licenseErr = fleetLicenseError({
      licenseNumber: String(app.license_number || ""),
      licenseIssue: String(app.license_issue || "").slice(0, 10),
      licenseExpiry: String(app.license_expiry || "").slice(0, 10)
    });
    if (licenseErr) {
      await answer(cq.id, "ВУ не подходит", true);
      return send(chat, `❌ ${esc(licenseErr)}`);
    }
    await answer(cq.id, "Добавляю в парк…");
    try {
      const city = app.city === "msk" || app.city === "other" || app.city === "spb" ? app.city : "spb";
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
        employmentType: app.employment_type,
        selfemployedPhone: app.selfemployed_phone ? String(app.selfemployed_phone) : undefined,
        taxSystem: app.tax_system,
        idDocAddress: app.id_doc_address ? String(app.id_doc_address) : undefined,
        valueAddedTax: typeof app.value_added_tax === "boolean" ? app.value_added_tax : undefined,
        city,
        parkPercent,
        carBrand: app.car_brand ? String(app.car_brand) : undefined,
        carModel: app.car_model ? String(app.car_model) : undefined,
        carClass: app.car_class ? String(app.car_class) : undefined,
        carClassSource: app.car_class ? "catalog" : undefined
      };
      let driverId = "";
      let linkNote = "";
      try {
        ({ driverId } = await createDriverInPark(sb, p, createInput));
      } catch (createErr) {
        const errText = String(createErr);
        const emp = createInput.employmentType;
        // СМЗ без регистрации в «Мой налог» / адрес — fallback на штатного.
        const seFallback = emp === "selfemployed" && /missing_required_field_address|taxpayer_unregistred|taxpayer_unregistered|FNS_UNAVAILABLE|external_service_error/i.test(errText);
        if (seFallback) {
          console.warn("approve SE→park_employee fallback:", errText.slice(0, 200));
          ({ driverId } = await createDriverInPark(sb, p, {
            ...createInput,
            employmentType: "park_employee",
            selfemployedPhone: undefined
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
            carClass: createInput.carClass || null
          });
          linkNote = " (уже был в Fleet → привязали)";
          console.warn("approve link existing by license:", driverId, existing.workStatus);
        } else {
          throw createErr;
        }
      }
      await sb.from("jigit_park_applications").update({
        status: "approved",
        driver_id: driverId,
        reviewed_by_telegram_id: cq.from.id,
        reviewed_at: new Date().toISOString()
      }).eq("id", appId);
      await finishParkAddAndOpenCabinet(Number(app.telegram_id), Number(app.telegram_id), p, driverId, String(app.yandex_phone));
      // Плата 3000 ₽ только для новых (этот флоу = path=new). Existing сюда не попадает.
      const { data: dRow } = await sb.from("drivers").select("*").eq("id", driverId).maybeSingle();
      let feeLine = "";
      if (dRow) {
        const fee = await chargeConnectFeeAndMaybeBonus(p, {
          ...dRow,
          balance: Number(dRow.balance || 0)
        }, {
          id: appId,
          referrer_staff_id: app.referrer_staff_id ? String(app.referrer_staff_id) : null,
          referral_code_used: app.referral_code_used ? String(app.referral_code_used) : null
        });
        if (fee.charged) {
          const bonusHint = fee.bonus ? " · реф. бонус зачислен" : fee.bonusPending ? " · реф. бонус «в ожидании» (пока баланс водителя &lt; 0)" : "";
          feeLine = `\n💳 Списано <b>${CONNECT_FEE} ₽</b> за подключение` + bonusHint;
          if (!await driverRepliesPaused(sb)) {
            try {
              await send(Number(app.telegram_id), `💳 С баланса списано <b>${CONNECT_FEE} ₽</b> — плата за подключение к парку «Джигит».`);
            } catch  {}
          }
        } else {
          feeLine = `\n⚠️ Плата ${CONNECT_FEE} ₽ не списалась: ${esc((fee.error || "?").slice(0, 160))}`;
        }
        try {
          const { data: dAfter } = await sb.from("drivers").select("balance, work_status").eq("id", driverId).maybeSingle();
          await markDriverReferralApproved(sb, {
            applicationId: appId,
            driverId,
            balance: Number(dAfter?.balance ?? 0),
            workStatus: dAfter?.work_status ? String(dAfter.work_status) : null,
            feeCharged: fee.charged,
            linkedExistingNotFired: linkNote.includes("уже был"),
            lookupLicense: (id)=>fleetDriverLicense(p, id)
          }, notifyDriverReferral, (args)=>creditDriverReferralFleet(p, args));
        } catch (e) {
          console.error("driver referral approve:", e);
        }
      }
      // finishParkAdd sends to driver chat; also confirm to staff
      const [text, kb] = await staffAppsPage(sb, 0);
      return edit(chat, msgId, `✅ <b>${esc(app.full_name)}</b> добавлен в парк.${linkNote}${feeLine}\n\n` + text, kb);
    } catch (e) {
      console.error("approve app:", e);
      const raw = String(e instanceof Error ? e.message : e);
      const staffText = /invalid_driver_license/i.test(raw) ? "Номер или даты водительского удостоверения Яндекс не принял. В парк не добавил. Пусть водитель укажет номер и даты заново." : raw.replace(/\{[^}]*\}/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
      return send(chat, `❌ ${esc(staffText || "Не удалось добавить в парк.")}`);
    }
  }
  if (data.startsWith("SAR|")) {
    const appId = data.slice(4);
    const { data: app } = await sb.from("jigit_park_applications").select("*").eq("id", appId).maybeSingle();
    if (!app || app.status !== "pending") {
      return answer(cq.id, "Заявка уже обработана", true);
    }
    await sb.from("jigit_park_applications").update({
      status: "rejected",
      reviewed_by_telegram_id: cq.from.id,
      reviewed_at: new Date().toISOString(),
      reject_reason: "отклонено сотрудником"
    }).eq("id", appId);
    await answer(cq.id, "Отклонено");
    if (!await driverRepliesPaused(sb)) {
      try {
        await send(Number(app.telegram_id), "❌ Заявку в парк «Джигит» отклонили.\nНапишите /start, чтобы подать снова или связаться с диспетчером.");
      } catch  {}
    }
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
    await setDialog(cq.from.id, "staff_contract_upload", {
      driver_id: driverId
    });
    return send(chat, "📤 Пришлите <b>подписанный файл</b> договора (PDF/DOC) одним сообщением-документом.\n" + "После приёма файла статус станет «подписан» и <b>этот же файл</b> уйдёт водителю.\n" + "Без загрузки файла водитель договор не получит.", staffKeyboard(alsoDriver));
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
  if (data.startsWith("SHB|")) {
    await answer(cq.id);
    const page = Number(data.split("|")[1] || 0);
    const [text, kb] = await staffShiftsPage(sb, p.id, page);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SH|")) {
    const page = Number(data.split("|")[1] || 0);
    await answer(cq.id, "Смены…");
    try {
      const roster = await loadFleetShiftRoster(fleet, p);
      const [text, kb] = await staffShiftRosterPage(sb, p.id, page, roster.drivers, roster.summary);
      return edit(chat, msgId, text, kb);
    } catch (e) {
      console.error("shift roster:", e);
      const [text, kb] = await staffShiftsPage(sb, p.id, 0);
      return edit(chat, msgId, `⚠️ Список смен Fleet не удался: ${esc(String(e).slice(0, 200))}\n\n` + text, kb);
    }
  }
  if (data === "SHRF") {
    await answer(cq.id, "Обновляю статусы…");
    const { data: active } = await sb.from("shifts").select("driver_id").eq("park_id", p.id).eq("status", "active");
    const ids = [
      ...new Set((active || []).map((r)=>String(r.driver_id)))
    ];
    let ok = 0;
    for (const id of ids){
      const { data: d0 } = await sb.from("drivers").select("*").eq("id", id).maybeSingle();
      if (!d0) continue;
      await refresh(p, {
        ...d0,
        balance: Number(d0.balance)
      });
      ok++;
    }
    const [text, kb] = await staffShiftsPage(sb, p.id, 0);
    return edit(chat, msgId, `🔄 Обновлены статусы Fleet для <b>${ok}</b> водителей с активной сменой бота.\n\n` + text, kb);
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
      return edit(chat, msgId, `⚠️ Live Fleet не удался: ${esc(String(e).slice(0, 200))}\n` + "Показан снимок CRM.\n\n" + text, kb);
    }
  }
  if (data.startsWith("SHE|")) {
    // Legacy button from old messages → open confirm (SDE) by shift → driver.
    const shiftId = data.slice(4);
    const { data: sh } = await sb.from("shifts").select("driver_id, charge_count").eq("id", shiftId).maybeSingle();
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
    const carClass = data.slice(4);
    if (!CAR_CLASSES.includes(carClass)) return answer(cq.id, "Неизвестный класс", true);
    await answer(cq.id);
    await setDialog(cq.from.id, `staff_price|${carClass}`, {});
    return send(chat, `💰 Введите стоимость смены для класса <b>${CAR_CLASS_LABEL[carClass]}</b> (числом, ₽):`, staffKeyboard(alsoDriver));
  }
  if (data.startsWith("SD|")) {
    await answer(cq.id);
    const page = Number(data.split("|")[1] || 0);
    const [text, kb] = await staffDriversPage(sb, p.id, page);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SRN|") || data.startsWith("SRE|") || data.startsWith("SR|")) {
    await answer(cq.id);
    const path = data.startsWith("SRE|") ? "existing" : "new";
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
      const parkNow = await park();
      if (!parkNow) return send(chat, "Парк недоступен.");
      if (data.startsWith("SDRI|")) {
        const [cardText, cardKb] = await staffDriverInviteCard(sb, data.slice(5));
        return edit(chat, msgId, cardText, cardKb);
      }
      if (data.startsWith("SDRP|") || data.startsWith("SDRX|")) {
        const id = data.slice(5);
        const decision = await staffDecideDriverInvite(sb, id, Number(cq.from.id), data.startsWith("SDRP|"), notifyDriverReferral, (args)=>creditDriverReferralFleet(parkNow, args));
        const [cardText, cardKb] = await staffDriverInviteCard(sb, id);
        return edit(chat, msgId, (decision.ok ? "✅ " : "⚠️ ") + esc(decision.text) + "\n\n" + cardText, cardKb);
      }
      const parts = data.split("|");
      const filter = parts[1] === "h" ? "h" : "a";
      const page = Number(parts[2] || 0);
      const [listText, listKb] = await staffDriverInvitesPage(sb, filter, page);
      return edit(chat, msgId, listText, listKb);
    } catch (e) {
      console.error("driver invites staff:", e);
      return send(chat, "❌ Приглашения водителей: " + esc(String(e).slice(0, 200)));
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
    const kind = parts[1];
    const period = parts[2];
    const allowedKinds = [
      "drivers",
      "shifts",
      "regs_new",
      "regs_existing",
      "referrals"
    ];
    const allowedPeriods = [
      "1",
      "7",
      "30"
    ];
    if (!allowedKinds.includes(kind) || !allowedPeriods.includes(period)) {
      return answer(cq.id, "Неизвестный отчёт", true);
    }
    await answer(cq.id, "Готовлю xlsx…");
    try {
      const report = await buildReportXlsx(sb, p.id, kind, period);
      const asBlobPart = (u)=>u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
      const form = new FormData();
      form.append("chat_id", String(chat));
      form.append("document", new Blob([
        asBlobPart(report.bytes)
      ], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      }), report.filename);
      form.append("caption", `📊 ${REPORT_KIND_LABEL[kind]} · ${REPORT_PERIOD_LABEL[period]} · строк: ${report.rows}`);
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
    return send(chat, "🔎 Введите <b>ФИО</b> или <b>телефон</b> (фрагмент) для поиска водителя в CRM:", staffKeyboard(alsoDriver));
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
        preferShift: false
      });
    } catch (e) {
      console.error("staff card end shift work rule:", driverId, e);
    }
    await answer(cq.id, result.forced ? "Смена снята (force)" : "Смена снята");
    const [text, kb] = await staffDriverCard(sb, p.id, driverId);
    const forceNote = result.forced ? ` (force, оплачено ${result.charge_count ?? "?"}/${SHIFT_MIN_PAID_DAYS})` : "";
    return edit(chat, msgId, `✅ Смена снята сотрудником${forceNote}. Условия: <b>${SHIFT_OFF_PARK_PERCENT}%</b>.\n\n` + text, kb);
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
    const { data: d0 } = await sb.from("drivers").select("*").eq("id", driverId).eq("park_id", p.id).maybeSingle();
    if (!d0) return answer(cq.id, "Водитель не найден", true);
    if (await activeShift(driverId)) {
      return answer(cq.id, "Смена уже активна", true);
    }
    let d = {
      ...d0,
      balance: Number(d0.balance)
    };
    d = await refresh(p, d);
    const offer = await resolveShiftOffer(p, driverId, d);
    if (!offer.car || !offer.carClass || !(offer.price && offer.price > 0)) {
      await answer(cq.id, "Нужны авто + класс + цена смены", true);
      const [text, kb] = await staffDriverCard(sb, p.id, driverId);
      return edit(chat, msgId, `⚠️ Нельзя включить смену: ${!offer.car ? "нет привязанного авто в Fleet" : !offer.carClass ? "класс авто не определён" : "цена класса не задана в «Цены смен»"}.\n\n` + text, kb);
    }
    if (!canAffordShiftCharge(d.balance, offer.price)) {
      return answer(cq.id, `Баланс ${money(d.balance)} · смена ${money(offer.price)} · лимит ${money(SHIFT_BALANCE_FLOOR)}`, true);
    }
    const parkPercent = parkPercentForCity(city);
    await answer(cq.id);
    const name = [
      d.last_name,
      d.first_name,
      d.middle_name
    ].filter(Boolean).join(" ") || "—";
    const [text, kb] = staffDriverEnableShiftConfirm({
      driverId,
      name,
      city,
      cityLabel: CITY_LABEL[city],
      parkPercent,
      carLabel: carLabel(offer.car),
      classLabel: offer.label,
      price: offer.price,
      balance: d.balance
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
    const { data: d0 } = await sb.from("drivers").select("*").eq("id", driverId).eq("park_id", p.id).maybeSingle();
    if (!d0) return answer(cq.id, "Водитель не найден", true);
    let d = {
      ...d0,
      balance: Number(d0.balance)
    };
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
    const nextCharge = nextShiftDueAfterEnable(now);
    const { data: tgLink } = await sb.from("jigit_telegram").select("telegram_id").eq("driver_id", driverId).maybeSingle();
    await sb.from("shifts").update({
      status: "failed",
      ended_at: now.toISOString(),
      ended_reason: "зависшая покупка",
      error: "auto-fail stale pending before staff enable",
      next_charge_at: null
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
      source: "bot"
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
          error: `bind: ${String(e).slice(0, 400)}`
        }).eq("id", shift.id);
        return edit(chat, msgId, "❌ Не удалось привязать авто. Смена не включена.", [
          [
            btn("⬅️ К карточке", `SDI|${driverId}`)
          ]
        ]);
      }
    }
    try {
      try {
        await ensureShiftBalanceLimit(p, driverId);
      } catch (e) {
        console.error("staff enable balance_limit:", driverId, e);
      }
      await chargeDriver(p, d, price, `Смена Джигит (${label}), день 1, staff, ${fmt(now.toISOString())}`, shiftChargeIdempotency(shift.id, now));
    } catch (e) {
      console.error("staff enable charge:", e);
      await sb.from("shifts").update({
        status: "failed",
        error: String(e).slice(0, 500)
      }).eq("id", shift.id);
      return edit(chat, msgId, `❌ Не удалось списать смену: ${esc(String(e).slice(0, 180))}`, [
        [
          btn("⬅️ К карточке", `SDI|${driverId}`)
        ]
      ]);
    }
    await sb.from("shifts").update({
      status: "active",
      charge_count: 1,
      last_charged_at: now.toISOString(),
      next_charge_at: nextCharge.toISOString(),
      source: "bot"
    }).eq("id", shift.id);
    const shiftPct = parkPercentForCity(city);
    await sb.from("drivers").update({
      balance: d.balance - price,
      city,
      updated_at: now.toISOString()
    }).eq("id", driverId);
    let workPctNote = `${shiftPct}%`;
    try {
      await setDriverWorkPercent(sb, p, driverId, shiftPct, {
        preferShift: true
      });
    } catch (e) {
      console.error("staff enable work rule:", driverId, e);
      workPctNote = `${shiftPct}% (Fleet ошибка — проверьте вручную)`;
    }
    const [text, kb] = await staffDriverCard(sb, p.id, driverId);
    return edit(chat, msgId, `✅ Смена включена сотрудником. Списано ${money(price)}; условия <b>${esc(workPctNote)}</b>.\n\n` + text, kb);
  }
  // Staff driver card: change work rule 3/6/8% with confirm.
  if (data.startsWith("SDW|")) {
    const parts = data.split("|");
    const driverId = parts[1] || "";
    const percent = Number(parts[2]);
    if (!driverId || !STAFF_WORK_RULE_PERCENTS.includes(percent)) {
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
    if (!driverId || !STAFF_WORK_RULE_PERCENTS.includes(percent)) {
      return answer(cq.id, "Некорректный %", true);
    }
    const { data: d0 } = await sb.from("drivers").select("id").eq("id", driverId).eq("park_id", p.id).maybeSingle();
    if (!d0) return answer(cq.id, "Водитель не найден", true);
    await answer(cq.id, `Ставлю ${percent}%…`);
    try {
      const preferShift = percent === 6 || percent === 8;
      const result = await setDriverWorkPercent(sb, p, driverId, percent, {
        preferShift
      });
      const [text, kb] = await staffDriverCard(sb, p.id, driverId);
      return edit(chat, msgId, `✅ Условия: <b>${result.percent}%</b>` + (result.workRuleName ? ` · ${esc(result.workRuleName)}` : "") + `\n\n` + text, kb);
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
    const carClass = parts[2];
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
    const carClass = parts[2];
    if (!driverId || !CAR_CLASSES.includes(carClass)) {
      return answer(cq.id, "Некорректный класс", true);
    }
    const { data: d0 } = await sb.from("drivers").select("id").eq("id", driverId).eq("park_id", p.id).maybeSingle();
    if (!d0) return answer(cq.id, "Водитель не найден", true);
    await answer(cq.id, `Ставлю ${CAR_CLASS_LABEL[carClass]}…`);
    try {
      const result = await setDriverCarClass(sb, p, driverId, carClass);
      const [text, kb] = await staffDriverCard(sb, p.id, driverId);
      const shiftNote = result.shiftUpdated && result.shiftPrice != null ? ` · смена ${Math.round(result.shiftPrice)} ₽/день` : "";
      return edit(chat, msgId, `✅ Класс/тариф: <b>${esc(result.label)}</b>${shiftNote}\n\n` + text, kb);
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
      return edit(chat, msgId, `🔄 Синк из Fleet: загружено <b>${result.count}</b> (это «всего» в CRM, включая уволенных).\n` + `🟢 На линии: <b>${result.online}</b> ` + `(своб. ${result.byStatus.free} · занят ${result.byStatus.busy} · заказ ${onlineOnOrder(result.byStatus)}).\n` + `🏷 Класс: catalog lock — sync <b>не перезаписывает</b> car_class.\n` + `🔧 Починено незалоченных: <b>${repaired}</b> (Kia Rio → эконом и т.п.).\n` + `📚 Классификатор СПб: ${catMeta.models} моделей` + (catalogRows ? ` · seed ${catalogRows} строк` : " · уже в БД") + ".\n" + `Списание идёт только с <b>активных</b> (не fired).\n` + `(TG-привязки не трогаем — они при /start.)\n\n` + text, kb);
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
      const kb = [];
      if (!apply && result.create > 0) {
        kb.push([
          btn(`✅ Применить create (${result.create})`, "SISY")
        ]);
      }
      kb.push([
        btn("🔄 Dry-run ещё раз", "SIS")
      ], [
        btn("⬅️ Синк", "SM|s")
      ]);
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
      const rule = rules.find((r)=>r.id === ruleId);
      const label = rule ? `${rule.name}${rule.percent != null ? ` · ${rule.percent}%` : ""}` : `work_rule ${ruleId.slice(0, 8)}`;
      const [text, kb] = await staffTariffDriversPage(sb, p.id, ruleId, label, page);
      return edit(chat, msgId, text, kb);
    } catch (e) {
      console.error("tariff drivers page:", e);
      return send(chat, `❌ Список тарифа: ${esc(String(e).slice(0, 280))}`);
    }
  }
  if (data === "SB") {
    await answer(cq.id);
    let counts;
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
      "В CRM сейчас (не уволены):"
    ];
    for (const pct of PARK_PERCENTS){
      lines.push(`• <b>${pct}%</b> — ${counts.get(pct) || 0} чел.`);
    }
    lines.push("", "Перед списанием лучше «🔄 Синк водителей» (подтянет %).");
    const kb = [
      PARK_PERCENTS.slice(0, 2).map((pct)=>btn(`${pct}% · ${counts.get(pct) || 0}`, `SB%|${pct}`)),
      PARK_PERCENTS.slice(2).map((pct)=>btn(`${pct}% · ${counts.get(pct) || 0}`, `SB%|${pct}`)),
      [
        btn("⬅️ Админ", "S")
      ]
    ];
    return edit(chat, msgId, lines.join("\n"), kb);
  }
  if (data.startsWith("SB%|") || data.startsWith("SBL|")) {
    const parts = data.split("|");
    const parkPercent = Number(parts[1]);
    const page = data.startsWith("SBL|") ? Number(parts[2] || 0) : 0;
    if (!PARK_PERCENTS.includes(parkPercent)) {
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
    if (!PARK_PERCENTS.includes(parkPercent)) {
      return answer(cq.id, "Неизвестный процент", true);
    }
    await answer(cq.id);
    await setDialog(cq.from.id, "staff_bulk_amount", {
      park_percent: parkPercent
    });
    return send(chat, `💸 <b>Разовое списание · ${parkPercent}%</b>\n\n` + `Введите сумму в ₽ для списания с каждого водителя с условиями <b>${parkPercent}%</b> ` + `(не уволенные). Остальные % не трогаем.`, staffKeyboard(alsoDriver));
  }
  if (data === "SBN") {
    await clearDialog(cq.from.id);
    await answer(cq.id, "Отменено");
    const [text, kb] = await staffHome(sb, p.id, staff, await parkShiftTotal(p));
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
    if (!PARK_PERCENTS.includes(parkPercent)) {
      await clearDialog(cq.from.id);
      return answer(cq.id, "Сначала выберите процент", true);
    }
    await answer(cq.id, "Списываю…");
    await edit(chat, msgId, `⏳ Списываю <b>${money(amount)}</b> с водителей <b>${parkPercent}%</b>…\nЭто может занять минуту.`, []);
    try {
      const report = await bulkChargeParkDrivers(p, amount, parkPercent, cq.from.id);
      await clearDialog(cq.from.id);
      const errBlock = report.errors.length ? "\n\nОшибки (до 15):\n" + report.errors.map((e)=>`• ${esc(e)}`).join("\n") : "";
      const [text, kb] = await staffHome(sb, p.id, staff, await parkShiftTotal(p));
      return edit(chat, msgId, `💸 <b>Разовое списание ${money(amount)} · ${parkPercent}%</b>\n` + `К обработке: <b>${report.total}</b>\n` + `✅ Успех: <b>${report.ok}</b>\n` + `❌ Ошибки: <b>${report.fail}</b>` + errBlock + `\n\n` + text, kb);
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
    return send(chat, "➕ Пришлите одним сообщением:\n" + "• Telegram id числом или <code>tg:123456789</code>\n" + "• или телефон сотрудника\n\n" + (data === "STAO" ? "Роль: <b>владелец</b>." : "Роль: <b>менеджер</b>."), staffKeyboard(alsoDriver));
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
async function onCallback(cq) {
  const chat = cq.message.chat.id;
  const msgId = cq.message.message_id;
  const data = String(cq.data || "");
  const linked = await linkedDriver(cq.from.id);
  const staff = await loadStaff(sb, cq.from.id, linked?.link.phone || linked?.driver.phone);
  if (!staff && await driverRepliesPaused(sb)) {
    await answer(cq.id);
    return;
  }
  if (data === "LANG" || data.startsWith("LANG|")) {
    return onLanguageChoice(cq, linked, staff);
  }
  // админ-колбэки (S…) — только сотрудникам, профиль водителя не обязателен.
  // Не ловить SCY| (выбор города при «Включить смену» у обычного водителя).
  if (data === "S" || data.startsWith("SM|") || data.startsWith("SC|") || data.startsWith("SCR|") || data.startsWith("SCI|") || data.startsWith("SCU|") || data.startsWith("SV") || data.startsWith("SH") || data === "SHRF" || data.startsWith("SW") || data === "SP" || data.startsWith("SPE") || data.startsWith("SA") || data.startsWith("SD") || data.startsWith("SR|") || data.startsWith("SRN|") || data.startsWith("SRE|") || data === "SREF" || data === "SX" || data.startsWith("SX|") || data.startsWith("SXP|") || data === "SSY" || data === "SIS" || data === "SISY" || data === "SF" || data.startsWith("SF|") || data.startsWith("SF0|") || data === "SB" || data.startsWith("SB%") || data.startsWith("SBL|") || data.startsWith("SBA|") || data === "SBY" || data === "SBN" || data === "ST" || data.startsWith("STA") || data.startsWith("STR") || data.startsWith("SMG|") || data.startsWith("SMI|") || data.startsWith("SMT|") || data.startsWith("SAP") || data.startsWith("MSR|") || data.startsWith("MSA|") || data.startsWith("MSD|")) {
    if (!staff) return answer(cq.id, "Нет доступа сотрудника", true);
    return onStaffCallback(cq, staff, !!linked);
  }
  // повторная отправка SMS-кода
  if (data.startsWith("OTP|")) {
    const purpose = data.slice(4);
    if (purpose !== "new_yandex" && purpose !== "exist_yandex") {
      return answer(cq.id, "Неизвестно", true);
    }
    const dialog = await getDialog(cq.from.id);
    const expectStep = purpose === "exist_yandex" ? "exist_otp_code" : "new_otp_code";
    const phoneStep = purpose === "exist_yandex" ? "exist_yandex_phone" : "new_yandex_phone";
    if (!dialog || dialog.step !== expectStep && dialog.step !== phoneStep) {
      return answer(cq.id, "Сначала введите номер", true);
    }
    const phone = String(dialog.payload.yandex_phone || "");
    if (!phone) {
      await setDialog(cq.from.id, phoneStep, dialog.payload);
      await answer(cq.id, "Сначала номер");
      return askYandexPhone(chat);
    }
    if (smsAuthDisabled()) {
      await answer(cq.id, "SMS отключено");
      return completeYandexPhoneAfterOtp(chat, cq.from.id, phone, purpose === "exist_yandex", staff, await park());
    }
    const issued = await issueOtp(sb, cq.from.id, phone, purpose);
    if (!issued.ok) {
      return answer(cq.id, issued.error.replace(/<[^>]+>/g, ""), true);
    }
    await setDialog(cq.from.id, expectStep, {
      ...dialog.payload,
      yandex_phone: issued.phone,
      otp_id: issued.otpId
    });
    await answer(cq.id, "Код отправлен");
    return askOtpCode(chat, issued.phone, purpose);
  }
  // выбор авто из каталога: буква → марка → модель (только кнопки)
  if (data === "NCBR") {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || !String(dialog.step || "").startsWith("new_car")) {
      return answer(cq.id, "Начните с /start", true);
    }
    await answer(cq.id);
    const payload = {
      ...dialog.payload
    };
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
    if (!dialog || dialog.step !== "new_car_letter" && dialog.step !== "new_car_brand") {
      return answer(cq.id, "Начните с /start", true);
    }
    const letter = data.slice(5).slice(0, 1).toUpperCase();
    if (!letter) return answer(cq.id, "Буква?", true);
    await answer(cq.id, letter);
    const payload = {
      ...dialog.payload,
      car_letter: letter,
      brand_page: 0
    };
    await setDialog(cq.from.id, "new_car_brand", payload);
    return askCarBrand(chat, letter, 0);
  }
  if (data.startsWith("NCBL|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_car_brand") {
      return answer(cq.id, "Начните с /start", true);
    }
    const parts = data.split("|");
    const letter = String(parts[1] || dialog.payload.car_letter || "A").toUpperCase();
    const page = Math.max(0, Number(parts[2]) || 0);
    await answer(cq.id);
    const payload = {
      ...dialog.payload,
      car_letter: letter,
      brand_page: page
    };
    await setDialog(cq.from.id, "new_car_brand", payload);
    return askCarBrand(chat, letter, page);
  }
  if (data.startsWith("NCB|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_car_brand") {
      return answer(cq.id, "Начните с /start", true);
    }
    const parts = data.split("|");
    const letter = String(parts[1] || dialog.payload.car_letter || "").toUpperCase();
    const idx = Number(parts[2]);
    const brands = brandsForLetter(letter);
    const brand = brands[idx];
    if (!brand) return answer(cq.id, "Марка не найдена", true);
    await answer(cq.id, brand);
    const payload = {
      ...dialog.payload,
      car_letter: letter,
      car_brand: brand,
      model_page: 0,
      model_choices: listModelsForBrand(brand)
    };
    await setDialog(cq.from.id, "new_car_model", payload);
    return askCarModel(chat, brand, 0);
  }
  if (data.startsWith("NCML|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_car_model") {
      return answer(cq.id, "Начните с /start", true);
    }
    const brand = String(dialog.payload.car_brand || "");
    if (!brand) return answer(cq.id, "Сначала марка", true);
    const page = Math.max(0, Number(data.slice(5)) || 0);
    await answer(cq.id);
    const payload = {
      ...dialog.payload,
      model_page: page,
      model_choices: listModelsForBrand(brand)
    };
    await setDialog(cq.from.id, "new_car_model", payload);
    return askCarModel(chat, brand, page);
  }
  if (data.startsWith("NCM|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_car_model") {
      return answer(cq.id, "Начните с /start", true);
    }
    const brand = String(dialog.payload.car_brand || "");
    const idx = Number(data.slice(4));
    const choices = listModelsForBrand(brand);
    const row = choices[idx];
    if (!row) return answer(cq.id, "Модель не найдена", true);
    await answer(cq.id, `${row.brand} ${row.model}`);
    const payload = {
      ...dialog.payload,
      car_brand: row.brand,
      car_model: row.model,
      car_class: classForYear(row)
    };
    return beginVuAfterCar(chat, cq.from.id, payload);
  }
  if (data === "DIC|k" || data === "DIC|c" || data === "DIC|s") {
    const dialog = await getDialog(cq.from.id);
    const fio = String(dialog?.payload?.full_name || "").trim();
    const fioReady = fio.split(/\s+/).filter(Boolean).length >= 2;
    // Экран кода мог остаться, если шаг не сохранился. ФИО уже есть — продолжаем анкету.
    const onInvite = !!dialog && (dialog.step === "new_invite_code" || dialog.step === "new_fio" && fioReady);
    if (!onInvite) {
      await answer(cq.id);
      if (!dialog || dialog.step === "new_fio" || dialog.step === "path_choice") {
        return beginNewDriver(chat, cq.from.id);
      }
      return send(chat, "Продолжите анкету с текущего шага.");
    }
    await answer(cq.id);
    if (data === "DIC|s") {
      const payload = clearInviteChoice({
        ...dialog.payload
      });
      delete payload.invite_from_link;
      delete payload.invite_code_prefill;
      delete payload.invite_enter_other;
      await setDialog(cq.from.id, "new_city", payload);
      return askCity(chat);
    }
    if (data === "DIC|c") {
      const payload = {
        ...dialog.payload,
        invite_enter_other: true
      };
      await setDialog(cq.from.id, "new_invite_code", payload);
      const view = inviteStepView(payload);
      return send(chat, view.text, {
        inline_keyboard: view.keyboard
      });
    }
    const accepted = await keepLinkedInviteCode(sb, cq.from.id, dialog.payload);
    if (!accepted.ok) {
      await setDialog(cq.from.id, "new_invite_code", accepted.payload);
      return send(chat, accepted.message, {
        inline_keyboard: accepted.keyboard
      });
    }
    await setDialog(cq.from.id, "new_city", accepted.payload);
    await send(chat, accepted.message);
    return askCity(chat);
  }
  // город регистрации нового водителя
  if (data.startsWith("NCY|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_city") {
      return answer(cq.id, "Начните с /start", true);
    }
    const cityRaw = data.slice(4);
    const city = cityRaw === "msk" || cityRaw === "other" || cityRaw === "spb" ? cityRaw : "spb";
    const parkPercent = NEW_DRIVER_PARK_PERCENT;
    await answer(cq.id, CITY_LABEL[city]);
    await setDialog(cq.from.id, "new_employment", {
      ...dialog.payload,
      city,
      park_percent: parkPercent
    });
    return askEmploymentType(chat);
  }
  // тип занятости
  if (data.startsWith("NET|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_employment") {
      return answer(cq.id, "Начните с /start", true);
    }
    const emp = data.slice(4);
    await answer(cq.id);
    const payload = {
      ...dialog.payload,
      employment_type: emp
    };
    if (emp === "selfemployed") {
      await setDialog(cq.from.id, "new_self_phone", payload);
      return send(chat, "🧾 Самозанятый.\nВведите телефон для «Мой налог» (часто тот же, что в Яндекс Про),\n" + "или отправьте контактом:", PHONE_KB);
    }
    if (emp === "individual_entrepreneur") {
      await setDialog(cq.from.id, "new_tax_system", payload);
      return send(chat, "Система налогообложения ИП:", {
        inline_keyboard: [
          [
            btn("ОСН", "NTS|OSN"),
            btn("УСН", "NTS|USN"),
            btn("АУСН", "NTS|AUSN")
          ],
          [
            btn("ОСНП", "NTS|OSNP"),
            btn("УСНП", "NTS|USNP")
          ]
        ]
      });
    }
    await setDialog(cq.from.id, "new_yandex_phone", payload);
    return askYandexPhone(chat);
  }
  if (data.startsWith("NTS|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_tax_system") {
      return answer(cq.id, "Начните с /start", true);
    }
    const tax = data.slice(4);
    await answer(cq.id, tax);
    await setDialog(cq.from.id, "new_ie_address", {
      ...dialog.payload,
      tax_system: tax
    });
    return send(chat, "Введите <b>адрес регистрации ИП</b> (как в документах):");
  }
  if (data.startsWith("NVAT|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_ie_vat") {
      return answer(cq.id, "Начните с /start", true);
    }
    const vat = data.slice(5) === "1";
    await answer(cq.id, vat ? "с НДС" : "без НДС");
    await setDialog(cq.from.id, "new_yandex_phone", {
      ...dialog.payload,
      value_added_tax: vat
    });
    return askYandexPhone(chat);
  }
  // выбор страны ВУ на онбординге
  if (data.startsWith("NVC|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_vu_country") {
      return answer(cq.id, "Начните с /start", true);
    }
    const country = data.slice(4);
    await answer(cq.id, country.toUpperCase());
    await setDialog(cq.from.id, "new_vu_issue", {
      ...dialog.payload,
      license_country: country
    });
    return send(chat, "Дата выдачи ВУ в формате <b>ДД.ММ.ГГГГ</b>:");
  }
  // выбор режима — можно без привязки к парку
  if (data === "MSG") {
    await answer(cq.id);
    return beginDriverDispatchCompose(chat, cq.from.id);
  }
  if (data === "P" || data === "P|new" || data === "P|existing") {
    if (data === "P") {
      await answer(cq.id);
      const name = linked ? linked.driver.first_name || fullName(linked.driver) : "Водитель";
      const [text, kb] = pathChoiceText(name);
      return edit(chat, msgId, text, kb);
    }
    await answer(cq.id, data === "P|existing" ? "Уже работаю" : "Новый водитель");
    if (data === "P|new") {
      if (linked) {
        await setDriverPath(cq.from.id, "new");
        const p = await park();
        if (!p) return send(chat, "Парк недоступен.");
        const d = await refresh(p, linked.driver);
        const freshLink = {
          ...linked.link,
          path: "new",
          is_existing: false
        };
        const [text, kb] = await cabinet(p, d, freshLink);
        return edit(chat, msgId, "Кабинет (договор можно оформить позже):\n\n" + text, kb);
      }
      return beginNewDriver(chat, cq.from.id);
    }
    if (linked) {
      await setDriverPath(cq.from.id, "existing");
      const p = await park();
      if (!p) return send(chat, "Парк недоступен.");
      const d = await refresh(p, linked.driver);
      const freshLink = {
        ...linked.link,
        path: "existing",
        is_existing: true
      };
      const [text, kb] = await cabinet(p, d, freshLink);
      return edit(chat, msgId, "✅ Кабинет смены:\n\n" + text, kb);
    }
    return beginExistingDriver(chat, cq.from.id);
  }
  if (!linked) {
    if (staff) {
      await answer(cq.id);
      return openStaffHome(chat, staff, false);
    }
    await answer(cq.id, "Выберите режим");
    return askPhone(chat);
  }
  const { link } = linked;
  let d = linked.driver;
  const p = await park();
  if (!p) return answer(cq.id, "Парк недоступен");
  if (!link.path) {
    await answer(cq.id);
    const [text, kb] = pathChoiceText(d.first_name || fullName(d));
    return edit(chat, msgId, text, kb);
  }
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
  if (data === "V" || data === "VSHOW" || data === "VOK") {
    await answer(cq.id);
    if (data === "VSHOW") {
      const vpn = await getVpn(d.id);
      if (vpn?.access_uri) return sendVpnKey(chat, vpn.access_uri);
      return send(chat, "Ключ не найден. Нажмите «Получить VPN».", driverKb(!!staff));
    }
    if (data === "V") {
      return askVpnPaymentConfirm(chat, p, d, link);
    }
    // VOK — подтвердили оплату
    return issueVpn(chat, cq.from.id, p, d, link);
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
      const [invText, invKb] = await driverInviteScreen(sb, d.id, link.telegram_id, username);
      return edit(chat, msgId, invText, invKb);
    } catch (e) {
      console.error("driver invite screen:", e);
      return send(chat, t("Не удалось открыть приглашение. Попробуйте ещё раз."));
    }
  }
  if (data === "B") {
    const contract = await getContract(d.id);
    if (!unlocked(link, contract)) {
      return answer(cq.id, "Сначала нужен подписанный договор", true);
    }
    await answer(cq.id);
    // Город и 6%/8% — только в этом флоу, не при «Уже работаю».
    return askShiftCity(chat, msgId);
  }
  // город при «Включить смену» → далее выбор авто; % применится после оплаты
  if (data.startsWith("SCY|")) {
    const contract = await getContract(d.id);
    if (!unlocked(link, contract)) {
      return answer(cq.id, "Сначала нужен подписанный договор", true);
    }
    const city = parseCityCode(data.slice(4));
    await answer(cq.id, CITY_LABEL[city]);
    await sb.from("drivers").update({
      city,
      updated_at: new Date().toISOString()
    }).eq("id", d.id);
    d = {
      ...d,
      city
    };
    await setDialog(cq.from.id, "shift_city", {
      city
    });
    const cars = await carsForShift(p, d);
    if (cars.length === 1) {
      const car = cars[0];
      const screen = await shiftConfirmScreen(p, d, car);
      if ("error" in screen) {
        return edit(chat, msgId, `💳 ${esc(screen.error)}`, [
          [
            btn("🔍 Найти авто по номеру", "BS")
          ],
          [
            btn("⬅️ Назад", "R")
          ]
        ]);
      }
      const offer = await resolveShiftOfferForCar(car, d);
      if (offer.carClass) {
        try {
          await persistCatalogClass(d.id, {
            carClass: offer.carClass,
            brand: car.brand || d.car_brand,
            model: car.model || d.car_model,
            car: [
              car.brand,
              car.model
            ].filter(Boolean).join(" ") || d.car,
            carNumber: car.number || d.car_number
          });
        } catch (e) {
          console.error("persist card car class:", e);
        }
      }
      await setDialog(cq.from.id, "shift_confirm", {
        car_id: car.id,
        car_class: offer.carClass,
        price: offer.price,
        car_label: carLabel(car),
        city
      });
      const [text, kb] = screen;
      return edit(chat, msgId, text, kb);
    }
    if (cars.length === 0) {
      await setDialog(cq.from.id, "shift_car_search", {
        city
      });
      return edit(chat, msgId, "🚗 <b>В карточке нет авто.</b>\n\nЧтобы включить смену, введите госномер машины из Яндекс Про.", [
        [
          btn("🔍 Ввести госномер", "BS")
        ],
        [
          btn("⬅️ Назад", "R")
        ]
      ]);
    }
    const [text, kb] = await shiftCarPickScreen(cars);
    return edit(chat, msgId, text, kb);
  }
  if (data === "BS") {
    await answer(cq.id);
    await setDialog(cq.from.id, "shift_car_search", {
      city: parseCityCode(d.city)
    });
    return send(chat, plateSearchPrompt(), driverKb(!!staff));
  }
  if (data === "CA") {
    await answer(cq.id);
    await setDialog(cq.from.id, "add_car_plate", {});
    return send(chat, plateSearchPrompt(), driverKb(!!staff));
  }
  // --- создание авто в Fleet (если номера нет в парке) ---
  if (data.startsWith("CCN|") || data === "CCBR" || data.startsWith("CCLT|") || data.startsWith("CCBL|") || data.startsWith("CCB|") || data.startsWith("CCML|") || data.startsWith("CCM|") || data.startsWith("CCCOL|") || data.startsWith("CCTR|") || data.startsWith("CCFU|") || data === "CCY") {
    return onCreateCarCallback(cq, p, d, link, staff);
  }
  if (data.startsWith("BC|")) {
    const carId = data.slice(3);
    await answer(cq.id);
    let car = null;
    try {
      car = await getCarById(p, carId);
    } catch (e) {
      console.error("get car:", e);
    }
    if (!car) {
      return edit(chat, msgId, "❌ Авто не найдено. Выберите снова.", [
        [
          btn("⬅️ Назад", "B")
        ]
      ]);
    }
    const screen = await shiftConfirmScreen(p, d, car);
    if ("error" in screen) {
      return edit(chat, msgId, `💳 ${esc(screen.error)}`, [
        [
          btn("⬅️ Назад", "B")
        ]
      ]);
    }
    const offer = await resolveShiftOfferForCar(car, d);
    if (offer.carClass) {
      await persistCatalogClass(d.id, {
        carClass: offer.carClass,
        brand: car.brand || d.car_brand,
        model: car.model || d.car_model,
        car: [
          car.brand,
          car.model
        ].filter(Boolean).join(" ") || d.car,
        carNumber: car.number || d.car_number
      });
    }
    await setDialog(cq.from.id, "shift_confirm", {
      car_id: car.id,
      car_class: offer.carClass,
      price: offer.price,
      car_label: carLabel(car),
      city: parseCityCode(d.city)
    });
    const [text, kb] = screen;
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("AC|")) {
    const carId = data.slice(3);
    await answer(cq.id);
    let car = null;
    try {
      car = await getCarById(p, carId);
    } catch (e) {
      console.error("get car for add:", e);
    }
    if (!car) {
      return edit(chat, msgId, "❌ Авто не найдено. Выберите снова.", [
        [
          btn("⬅️ Назад", "CA")
        ]
      ]);
    }
    const screen = await addCarConfirmScreen(car);
    if ("error" in screen) {
      return edit(chat, msgId, `❌ ${esc(screen.error)}`, [
        [
          btn("🔍 Другой номер", "CA")
        ],
        [
          btn("⬅️ В кабинет", "R")
        ]
      ]);
    }
    const resolved = resolveClassFromCar(car.brand, car.model, undefined, undefined, carLabel(car), car.year);
    await setDialog(cq.from.id, "add_car_confirm", {
      car_id: car.id,
      car_class: resolved.carClass,
      car_label: carLabel(car)
    });
    const [text, kb] = screen;
    return edit(chat, msgId, text, kb);
  }
  if (data === "ACY") {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "add_car_confirm") {
      return answer(cq.id, "Сначала найдите авто по номеру", true);
    }
    const carId = String(dialog.payload.car_id || "");
    const carClass = dialog.payload.car_class;
    if (!carId || !carClass || !CAR_CLASSES.includes(carClass)) {
      await clearDialog(cq.from.id);
      return answer(cq.id, "Данные устарели — найдите авто снова", true);
    }
    await answer(cq.id, "⏳ Привязываю авто…");
    let car = null;
    try {
      car = await getCarById(p, carId);
    } catch (e) {
      console.error("get car before add:", e);
    }
    if (!car) {
      await clearDialog(cq.from.id);
      return edit(chat, msgId, "❌ Авто не найдено в парке.", [
        [
          btn("⬅️ В кабинет", "R")
        ]
      ]);
    }
    try {
      await bindCarToDriver(p, d.id, carId);
    } catch (e) {
      console.error("bind car add:", e);
      const bound = await driverBoundCar(p, d.id);
      if (!bound || bound.id !== carId) {
        await clearDialog(cq.from.id);
        return edit(chat, msgId, `❌ Не удалось привязать авто: ${esc(String(e).slice(0, 180))}`, [
          [
            btn("🔍 Другой номер", "CA")
          ],
          [
            btn("⬅️ В кабинет", "R")
          ]
        ]);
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
    return edit(chat, msgId, `✅ Авто добавлено: <b>${esc(carLabel(car))}</b> · класс <b>${esc(CAR_CLASS_LABEL[carClass])}</b>\n\n` + text, kb);
  }
  if (data === "Y" || data.startsWith("Y|")) return buyShift(cq, p, d, link);
  if (data === "X") {
    const contract = await getContract(d.id);
    if (!unlocked(link, contract)) return answer(cq.id, "Нет доступа к смене", true);
    const shift = await activeShift(d.id);
    if (shift && !canSelfEndShift(shift.started_at)) {
      return answer(cq.id, "🔒 Отключить можно с " + selfEndLabel(shift.started_at), true);
    }
    if (!shift) {
      await answer(cq.id, "Смена не подключена");
    } else {
      await answer(cq.id);
      return edit(chat, msgId, "⛔ <b>Отключить смену?</b>\n\nДеньги за смену не возвращаются.", [
        [
          btn("✅ Отключить", "XY"),
          btn("❌ Отмена", "R")
        ]
      ]);
    }
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId, text, kb);
  }
  if (data === "XY") {
    const shift = await activeShift(d.id);
    if (shift && !canSelfEndShift(shift.started_at)) {
      return answer(cq.id, "🔒 Отключить можно с " + selfEndLabel(shift.started_at), true);
    }
    if (shift) {
      await sb.from("shifts").update({
        status: "ended",
        ended_at: new Date().toISOString(),
        ended_reason: "водитель отключил",
        next_charge_at: null
      }).eq("id", shift.id);
      try {
        await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, {
          preferShift: false
        });
      } catch (e) {
        console.error("shift off work rule:", d.id, e);
      }
    }
    await answer(cq.id, "Смена отключена");
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId, `✅ <b>Смена отключена.</b> Условия работы: <b>${SHIFT_OFF_PARK_PERCENT}%</b>.\n\n` + text, kb);
  }
  await answer(cq.id);
}
async function onCreateCarCallback(cq, p, d, link, staff) {
  const chat = cq.message.chat.id;
  const msgId = cq.message.message_id;
  const data = String(cq.data || "");
  const dialog = await getDialog(cq.from.id);
  const payload = {
    ...dialog?.payload || {}
  };
  if (data.startsWith("CCN|")) {
    const purpose = data.slice(4) === "shift" ? "shift" : "add";
    const plate = normalizePlate(String(payload.plate || ""));
    if (!plate) {
      await answer(cq.id, "Сначала введите госномер", true);
      await setDialog(cq.from.id, purpose === "shift" ? "shift_car_search" : "add_car_plate", purpose === "shift" ? {
        city: parseCityCode(String(payload.city || d.city || "spb"))
      } : {});
      return send(chat, plateSearchPrompt(), driverKb(!!staff));
    }
    payload.purpose = purpose;
    payload.plate = plate;
    await answer(cq.id);
    await setDialog(cq.from.id, "add_car_create_letter", payload);
    return askCreateCarLetter(chat, plate);
  }
  if (!dialog || !String(dialog.step || "").startsWith("add_car")) {
    return answer(cq.id, "Начните с поиска по номеру", true);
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
    await setDialog(cq.from.id, "add_car_create_brand", {
      ...payload,
      brand_letter: letter
    });
    return askCreateCarBrand(chat, letter, page);
  }
  if (data.startsWith("CCB|")) {
    const parts = data.split("|");
    const letter = parts[1] || "";
    const idx = Number(parts[2]);
    const brands = brandsForLetter(letter);
    const brand = brands[idx];
    if (!brand) return answer(cq.id, "Марка не найдена", true);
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
    if (!brand) return answer(cq.id, "Сначала марка", true);
    await answer(cq.id);
    return askCreateCarModel(chat, brand, page);
  }
  if (data.startsWith("CCM|")) {
    const idx = Number(data.slice(4));
    const brand = String(payload.car_brand || "");
    const models = listModelsForBrand(brand);
    const row = models[idx];
    if (!row) return answer(cq.id, "Модель не найдена", true);
    await answer(cq.id, row.model);
    payload.car_brand = row.brand;
    payload.car_model = row.model;
    payload.car_class = row.default_class;
    await setDialog(cq.from.id, "add_car_year", payload);
    return send(chat, `✅ ${esc(row.brand)} ${esc(row.model)} · ${esc(formatCatalogClass(row.default_class))}\n\n` + "📅 Введите <b>год выпуска</b> (как в СТС), например <code>2018</code>:");
  }
  if (data.startsWith("CCCOL|")) {
    const idx = Number(data.slice(6));
    const color = CAR_COLORS[idx];
    if (!color) return answer(cq.id, "Цвет не найден", true);
    await answer(cq.id, color);
    payload.color = color;
    await setDialog(cq.from.id, "add_car_vin", payload);
    return send(chat, "🔢 Введите <b>VIN</b> (11–17 символов, латиница/цифры):\n" + "Пример: <code>XW8ZZZ61ZHG012345</code>");
  }
  if (data.startsWith("CCTR|")) {
    const code = data.slice(5);
    if (!TRANSMISSIONS.some((t)=>t.code === code)) {
      return answer(cq.id, "Неизвестная КПП", true);
    }
    await answer(cq.id, transmissionLabel(code));
    payload.transmission = code;
    await setDialog(cq.from.id, "add_car_fuel", payload);
    return askCreateCarFuel(chat);
  }
  if (data.startsWith("CCFU|")) {
    const code = data.slice(5);
    if (!FUEL_TYPES.some((t)=>t.code === code)) {
      return answer(cq.id, "Неизвестное топливо", true);
    }
    await answer(cq.id, fuelLabel(code));
    payload.fuel_type = code;
    await setDialog(cq.from.id, "add_car_create_confirm", payload);
    return edit(chat, msgId, createCarSummary(payload), [
      [
        btn("✅ Создать и привязать", "CCY"),
        btn("❌ Отмена", "R")
      ]
    ]);
  }
  if (data === "CCY") {
    if (!dialog || dialog.step !== "add_car_create_confirm") {
      return answer(cq.id, "Сначала заполните данные авто", true);
    }
    const plate = normalizePlate(String(payload.plate || ""));
    const brand = String(payload.car_brand || "");
    const model = String(payload.car_model || "");
    const color = String(payload.color || "");
    const year = Number(payload.year);
    const vin = normalizeVin(String(payload.vin || ""));
    const sts = normalizeSts(String(payload.sts || ""));
    const transmission = String(payload.transmission || "");
    const fuelType = String(payload.fuel_type || "");
    const carClass = payload.car_class;
    if (!plate || !brand || !model || !color || !year || !vin || !sts || !TRANSMISSIONS.some((t)=>t.code === transmission) || !FUEL_TYPES.some((t)=>t.code === fuelType) || !carClass || !CAR_CLASSES.includes(carClass)) {
      await clearDialog(cq.from.id);
      return answer(cq.id, "Данные неполные — начните снова", true);
    }
    await answer(cq.id, "⏳ Создаю авто в Яндекс Про…");
    let vehicleId = "";
    try {
      // если успели завести вручную — переиспользуем
      const existing = await findCarsByPlate(p, plate);
      const exact = existing.find((c)=>normalizePlate(c.number || "") === plate) || existing[0];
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
          carClass
        });
        vehicleId = created.vehicle_id;
      }
    } catch (e) {
      console.error("create car:", e);
      return edit(chat, msgId, `❌ Не удалось создать авто в Fleet: ${esc(String(e).slice(0, 280))}\n\n` + "Проверьте VIN/СТС/цвет или обратитесь к диспетчеру.", [
        [
          btn("🔍 Другой номер", "CA")
        ],
        [
          btn("⬅️ В кабинет", "R")
        ]
      ]);
    }
    try {
      await bindCarToDriver(p, d.id, vehicleId);
    } catch (e) {
      console.error("bind after create:", e);
      const bound = await driverBoundCar(p, d.id);
      if (!bound || bound.id !== vehicleId) {
        await clearDialog(cq.from.id);
        return edit(chat, msgId, `Авто создано, но привязка не удалась: ${esc(String(e).slice(0, 180))}`, [
          [
            btn("⬅️ В кабинет", "R")
          ]
        ]);
      }
    }
    const car = {
      id: vehicleId,
      brand,
      model,
      number: plate,
      category: [
        carClass
      ]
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
        return edit(chat, msgId, `✅ Авто создано и привязано: <b>${esc(carLabel(car))}</b> · ${esc(CAR_CLASS_LABEL[carClass])}\n` + `⚠️ Смена: ${esc(screen.error)}\n\n` + text, kb);
      }
      const offer = await resolveShiftOfferForCar(car);
      await setDialog(cq.from.id, "shift_confirm", {
        car_id: car.id,
        car_class: offer.carClass,
        price: offer.price,
        car_label: carLabel(car),
        city: parseCityCode(String(payload.city || d.city || "spb"))
      });
      const [text, kb] = screen;
      return edit(chat, msgId, `✅ Авто создано и привязано.\n\n` + text, kb);
    }
    d = await refresh(p, d);
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId, `✅ Авто создано в парке и привязано: <b>${esc(carLabel(car))}</b> · класс <b>${esc(CAR_CLASS_LABEL[carClass])}</b>\n\n` + text, kb);
  }
  return answer(cq.id);
}
async function buyShift(cq, p, d, link) {
  const chat = cq.message.chat.id;
  const msgId = cq.message.message_id;
  const contract = await getContract(d.id);
  if (!unlocked(link, contract)) return answer(cq.id, "Нужен подписанный договор", true);
  const dialog = await getDialog(cq.from.id);
  const fromButton = String(cq.data || "").startsWith("Y|") ? String(cq.data).slice(2) : "";
  let carId = fromButton || (dialog?.step === "shift_confirm" ? String(dialog.payload?.car_id || "") : "");
  if (!carId) {
    const cars = await carsForShift(p, d);
    if (cars.length === 1) carId = cars[0].id;
  }
  if (!carId) return answer(cq.id, "Сначала выберите авто", true);
  let car = null;
  try {
    car = await getCarById(p, carId);
  } catch (e) {
    console.error("pay car:", e);
  }
  if (!car) {
    const bound = await driverBoundCar(p, d.id);
    if (bound && bound.id === carId) car = bound;
  }
  if (!car) return answer(cq.id, "Авто с экрана не найдено. Откройте смену ещё раз.", true);
  const offer = await resolveShiftOfferForCar(car, d);
  const carClass = offer.carClass;
  const price = Number(offer.price);
  if (!carClass || !CAR_CLASSES.includes(carClass) || !(price > 0)) {
    return answer(cq.id, !carClass ? "Класс авто не определён — спросите диспетчера" : "Цена смены не задана — спросите диспетчера", true);
  }
  const label = offer.label;
  if (await activeShift(d.id)) {
    await clearDialog(cq.from.id);
    await answer(cq.id, "Смена уже подключена");
    const [text, kb] = await cabinet(p, d, link);
    return edit(chat, msgId, text, kb);
  }
  d = await refresh(p, d);
  if (!canAffordShiftCharge(d.balance, price)) {
    if (isBelowShiftBalanceFloor(d.balance)) {
      try {
        await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, {
          preferShift: false
        });
      } catch (e) {
        console.error("below floor work rule on buy:", d.id, e);
      }
      return answer(cq.id, `Пополните баланс: на счёте ${money(d.balance)}, лимит смены ${money(SHIFT_BALANCE_FLOOR)}. ` + `Условия переключены на ${SHIFT_OFF_PARK_PERCENT}%.`, true);
    }
    return answer(cq.id, `Недостаточно средств с учётом лимита ${money(SHIFT_BALANCE_FLOOR)}: ` + `баланс ${money(d.balance)}, смена ${money(price)}. Пополните баланс.`, true);
  }
  const now = new Date();
  const nextCharge = nextShiftDueAfterEnable(now);
  // Снять зависшие pending (падение Edge / таймаут до failed), иначе unique shifts_one_open.
  await sb.from("shifts").update({
    status: "failed",
    ended_at: now.toISOString(),
    ended_reason: "зависшая покупка",
    error: "auto-fail stale pending before retry",
    next_charge_at: null
  }).eq("driver_id", d.id).eq("status", "pending");
  // Единственная точка включения bot-биллинга: «Включить смену» в боте.
  // charge_count / next_charge_at всегда с нуля при повторном включении.
  const { data: shift, error } = await sb.from("shifts").insert({
    driver_id: d.id,
    park_id: p.id,
    price,
    status: "pending",
    telegram_id: cq.from.id,
    started_at: now.toISOString(),
    min_end_at: new Date(now.getTime() + MIN_DAYS * 86400_000).toISOString(),
    charge_count: 0,
    last_charged_at: null,
    next_charge_at: nextCharge.toISOString(),
    source: "bot"
  }).select().single();
  if (error || !shift) {
    console.error("shift insert:", error);
    const msg = String(error?.message || error?.code || "unknown");
    const isBusy = /shifts_one_open|duplicate key|unique/i.test(msg);
    return answer(cq.id, isBusy ? "Покупка уже обрабатывается или смена уже активна. Обновите кабинет." : `Не удалось создать смену: ${msg.slice(0, 160)}`, true);
  }
  await answer(cq.id, "⏳ Включаю смену…");
  try {
    await bindCarToDriver(p, d.id, carId);
  } catch (e) {
    console.error("bind car before shift:", e);
    // если уже привязано к этому водителю — ок; иначе отменим
    const bound = await driverBoundCar(p, d.id);
    if (!bound || bound.id !== carId) {
      await sb.from("shifts").update({
        status: "failed",
        error: `bind: ${String(e).slice(0, 400)}`
      }).eq("id", shift.id);
      await clearDialog(cq.from.id);
      return edit(chat, msgId, "❌ Не удалось привязать авто к профилю. Выберите другое или обратитесь к диспетчеру.", [
        [
          btn("⬅️ Выбрать авто", "B")
        ]
      ]);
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
    await chargeDriver(p, d, price, `Смена Джигит (${label}), день 1, ${fmt(now.toISOString())}`, shiftChargeIdempotency(shift.id, now));
  } catch (e) {
    console.error("списание смены:", e);
    await sb.from("shifts").update({
      status: "failed",
      error: String(e).slice(0, 500)
    }).eq("id", shift.id);
    await clearDialog(cq.from.id);
    return edit(chat, msgId, `❌ Не удалось оплатить смену: ${esc(String(e).slice(0, 180))}`, [
      [
        btn("⬅️ В кабинет", "R")
      ]
    ]);
  }
  await sb.from("shifts").update({
    status: "active",
    charge_count: 1,
    last_charged_at: now.toISOString(),
    next_charge_at: nextCharge.toISOString()
  }).eq("id", shift.id);
  d = {
    ...d,
    balance: d.balance - price
  };
  const carMeta = await getCarById(p, carId).catch(()=>null);
  const driverPatch = {
    balance: d.balance
  };
  if (carMeta) {
    driverPatch.car = [
      carMeta.brand,
      carMeta.model
    ].filter(Boolean).join(" ") || null;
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
  const dialogCity = parseCityCode(String(dialog?.payload?.city || d.city || "spb"));
  if (d.city !== dialogCity) {
    driverPatch.city = dialogCity;
  }
  await sb.from("drivers").update(driverPatch).eq("id", d.id);
  d = {
    ...d,
    city: dialogCity
  };
  // Москва → 8% («8 смена»), СПб/другой → 6% («6 смена»). Только после оплаты смены.
  const shiftPct = parkPercentForCity(dialogCity);
  let workPctNote = `${shiftPct}%`;
  try {
    await setDriverWorkPercent(sb, p, d.id, shiftPct, {
      preferShift: true
    });
  } catch (e) {
    console.error("shift on work rule:", d.id, e);
    workPctNote = `${shiftPct}% (не удалось сменить в Fleet — диспетчер)`;
  }
  await clearDialog(cq.from.id);
  const [text, kb] = await cabinet(p, d, link);
  const carName = carMeta ? carLabel(carMeta) : car ? carLabel(car) : "";
  return edit(chat, msgId, `✅ <b>Смена включена</b> (${esc(label)}${carName ? ` · ${esc(carName)}` : ""}).\n` + `Списано сегодня ${money(price)}; дальше — каждый день с 23:58 МСК, пока смена включена.\n` + `Отключить можно через 144 часа с момента включения.\n` + `Условия работы: <b>${esc(workPctNote)}</b>.\n\n` + text, kb);
}
function envTrim(name) {
  return (Deno.env.get(name) || "").trim();
}
async function ensureBotSettings() {
  if (settings) return;
  let token = "";
  let webhookSecret = "";
  const { data, error } = await sb.rpc("jigit_bot_settings").single();
  if (!error && data) {
    const row = data;
    token = String(row.token ?? "").trim();
    webhookSecret = String(row.webhook_secret ?? "").trim();
  }
  // В private.settings ключей может не быть: Алексей кладёт их в секреты функции.
  // Фактические имена env: jigit_bot_token, jigit_bot_webhook_secret.
  if (!token) token = envTrim("jigit_bot_token");
  if (!webhookSecret) webhookSecret = envTrim("jigit_bot_webhook_secret");
  if (!token || !webhookSecret) throw new Error("not configured");
  settings = {
    token,
    webhook_secret: webhookSecret
  };
}
function taskSecretOk(secret) {
  const billing = Deno.env.get("JIGIT_BILLING_SECRET") || "";
  const webhook = settings?.webhook_secret || "";
  return !!secret && (secret === billing || !!webhook && secret === webhook);
}
/** Секрет cron лежит в private.settings, не в env функции. */ async function dbBillingSecretOk(secret) {
  if (!secret) return false;
  const { data, error } = await sb.rpc("jigit_bot_billing_secret");
  if (error) return false;
  const expected = String(data ?? "").trim();
  if (!expected || expected.length !== secret.length) return false;
  let diff = 0;
  for(let i = 0; i < expected.length; i++)diff |= expected.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0;
}
async function processShiftReport() {
  const p = await park();
  if (!p) throw new Error("no park");
  const text = await buildShiftReport(sb, p.id, 12);
  const ids = await listStaffTelegramIds(sb);
  for (const chatId of ids){
    try {
      await send(chatId, text);
    } catch (e) {
      console.error("shift report send:", chatId, e);
    }
  }
  return {
    staff: ids.length
  };
}
async function processImportActiveShifts(p, dryRun) {
  return importActiveFleetShifts({
    sb,
    park: p,
    helpers: {
      nextMoscowMidnight,
      moscowDateKey
    },
    fleetPost: fleet,
    resolveClassPrice: async (driverId)=>{
      try {
        const offer = await resolveShiftOffer(p, driverId);
        if (offer.price && offer.carClass) {
          return {
            price: offer.price,
            carClass: offer.carClass,
            label: offer.label
          };
        }
        // fallback: разбор CRM car «Brand Model» через каталог (без колонки car_class)
        const { data: d } = await sb.from("drivers").select("car").eq("id", driverId).maybeSingle();
        const resolved = resolveClassFromCar(null, null, undefined, undefined, d?.car || "");
        if (resolved.carClass) {
          const price = await classShiftPrice(resolved.carClass);
          return {
            price,
            carClass: resolved.carClass,
            label: CAR_CLASS_LABEL[resolved.carClass]
          };
        }
        return {
          price: offer.price,
          carClass: offer.carClass,
          label: offer.label
        };
      } catch (e) {
        console.error("resolveClassPrice import:", driverId, e);
        return {
          price: null,
          carClass: null,
          label: "—"
        };
      }
    },
    dryRun,
    sampleLimit: 20
  });
}
/**
 * Ежедневные списания смен (старт 23:58 МСК): только source=bot, пока status=active.
 * Сутки по-прежнему полуночь МСК: в 23:58 ключ — уже завтрашняя дата.
 * Лимита 6 дней нет — после 6 водитель может выключить; ended не биллим.
 * source=import никогда не биллим.
 */ async function processShiftBilling(p, limit = 8) {
  const now = new Date();
  const nowIso = now.toISOString();
  const batch = Math.max(1, Math.min(48, limit));
  const { data: due } = await sb.from("shifts").select("*").eq("status", "active").eq("park_id", p.id).eq("source", "bot").lte("next_charge_at", nowIso).order("next_charge_at", {
    ascending: true
  }).limit(batch);
  // shift_billing lease 45s: короче минуты между 23:58 и 23:59.
  // В конце пачки непройденные строки снова due.
  const lease = new Date(now.getTime() + 45_000).toISOString();
  const claimIds = (due || []).map((row)=>String(row.id)).filter(Boolean);
  if (claimIds.length) {
    await sb.from("shifts").update({
      next_charge_at: lease
    }).in("id", claimIds).eq("status", "active").eq("park_id", p.id);
  }
  let charged = 0;
  let ended = 0;
  let skipped = 0;
  // Safety net: снять next_charge_at у импортированных (диспетчер), если ещё не очищено.
  const { data: importedDue } = await sb.from("shifts").select("id").eq("status", "active").eq("park_id", p.id).eq("source", "import").not("next_charge_at", "is", null).limit(1000);
  for (const row of importedDue || []){
    await sb.from("shifts").update({
      next_charge_at: null
    }).eq("id", row.id);
    skipped++;
  }
  try {
    const rows = due || [];
    const width = 12;
    for(let i = 0; i < rows.length; i += width){
      await Promise.all(rows.slice(i, i + width).map(async (row)=>{
        if (String(row.source || "") !== "bot") {
          await sb.from("shifts").update({
            next_charge_at: null
          }).eq("id", row.id);
          skipped++;
          return;
        }
        const storedPrice = Number(row.price);
        if (!(storedPrice > 0)) {
          await sb.from("shifts").update({
            next_charge_at: null
          }).eq("id", row.id);
          skipped++;
          return;
        }
        const count = Number(row.charge_count || 0);
        const { data: d0 } = await sb.from("drivers").select("*").eq("id", row.driver_id).maybeSingle();
        if (!d0) {
          await sb.from("shifts").update({
            next_charge_at: null
          }).eq("id", row.id);
          skipped++;
          return;
        }
        let d = {
          ...d0,
          balance: Number(d0.balance)
        };
        d = await refresh(p, d);
        // shift charge uses class price: карточка, не застрявшая цена смены.
        let price = storedPrice;
        const cardClass = d.car_class && CAR_CLASSES.includes(d.car_class) ? d.car_class : null;
        if (cardClass) {
          try {
            const classPrice = await classShiftPrice(cardClass);
            if (classPrice != null && classPrice > 0) {
              price = classPrice;
              if (Math.abs(storedPrice - classPrice) > 0.01) {
                await sb.from("shifts").update({
                  price: classPrice
                }).eq("id", row.id).eq("status", "active").eq("park_id", p.id);
              }
            }
          } catch (e) {
            console.error("shift billing class price:", row.id, e);
          }
        }
        const dayNum = count + 1;
        const endShift = async (reason, notify)=>{
          await sb.from("shifts").update({
            status: "ended",
            ended_at: nowIso,
            ended_reason: reason,
            next_charge_at: null,
            error: reason.slice(0, 500)
          }).eq("id", row.id);
          ended++;
          const tgId = row.telegram_id ? Number(row.telegram_id) : null;
          if (tgId && !await driverRepliesPaused(sb)) {
            try {
              await send(tgId, notify);
            } catch (e) {
              console.error("shift billing notify:", row.id, e);
            }
          }
        };
        if (isBelowShiftBalanceFloor(d.balance) || !canAffordShiftCharge(d.balance, price)) {
          await endShift("баланс ниже лимита −8000", `💰 Пополните баланс: на счёте ${money(d.balance)}, лимит смены ${money(SHIFT_BALANCE_FLOOR)}. ` + `Смена отключена; условия работы: <b>${SHIFT_OFF_PARK_PERCENT}%</b>.`);
          try {
            await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, {
              preferShift: false
            });
          } catch (e) {
            console.error("shift billing floor work rule:", d.id, e);
          }
          return;
        }
        const idem = shiftBillingIdempotency(String(row.id), now);
        const chargeOnce = ()=>chargeDriver(p, d, price, `Смена Джигит (ежедневно), день ${dayNum}, ${fmt(nowIso)}`, idem);
        try {
          try {
            await ensureShiftBalanceLimit(p, d.id);
          } catch (e) {
            console.error("shift billing balance_limit:", d.id, e);
          }
          await chargeOnce();
        } catch (e) {
          console.error("shift billing charge:", row.id, e);
          if (fleetChargeRetryable(e)) {
            await new Promise((r)=>setTimeout(r, 800));
            try {
              await chargeOnce();
            } catch (e2) {
              console.error("shift billing charge retry:", row.id, e2);
              // shift_billing retry 429: временный отказ Fleet не снимает смену.
              // +90с снаружи окна left, следующий cron добирает тем же ключом суток.
              const again = new Date(Date.now() + 90_000).toISOString();
              await sb.from("shifts").update({
                next_charge_at: again
              }).eq("id", row.id).eq("status", "active");
              skipped++;
              return;
            }
          } else {
            await endShift("ошибка списания", `🕐 Смена отключена: не удалось списать ${money(price)} (день ${dayNum}). ` + `Условия: <b>${SHIFT_OFF_PARK_PERCENT}%</b>. Обратитесь к диспетчеру.`);
            try {
              await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, {
                preferShift: false
              });
            } catch (e2) {
              console.error("shift billing charge-fail work rule:", d.id, e2);
            }
            return;
          }
        }
        const newCount = count + 1;
        const next = nextShiftBillingAt(now).toISOString();
        const reopened = String(row.ended_reason || "") === "ошибка списания";
        await sb.from("shifts").update({
          status: "active",
          charge_count: newCount,
          last_charged_at: nowIso,
          next_charge_at: next,
          ended_at: null,
          ended_reason: null,
          error: null
        }).eq("id", row.id);
        if (Number(d.park_percent) === SHIFT_OFF_PARK_PERCENT) {
          try {
            await setDriverWorkPercent(sb, p, d.id, parkPercentForCity(d.city), {
              preferShift: true
            });
          } catch (e) {
            console.error("shift billing restore percent:", d.id, e);
          }
        }
        await sb.from("drivers").update({
          balance: d.balance - price
        }).eq("id", d.id);
        charged++;
        const tgId = row.telegram_id ? Number(row.telegram_id) : null;
        if (tgId && !await driverRepliesPaused(sb)) {
          try {
            const canEnd = canSelfEndShift(row.started_at) ? "\n✅ Смену можно отключить в кабинете." : "";
            await send(tgId, `💳 Списание смены: <b>${money(price)}</b> (день ${newCount}).` + `\nСледующее: ${fmt(next)}.` + (reopened ? "\nСмена снова включена." : "") + canEnd);
          } catch (e) {
            console.error("shift billing receipt:", row.id, e);
          }
        }
      }));
    }
  } finally{
    // Снять аренду с строк, которые пачка взяла и не дописала.
    // Следующий cron */5 видит их как due сразу, а не через 20 минут.
    if (claimIds.length) {
      await sb.from("shifts").update({
        next_charge_at: nowIso
      }).in("id", claimIds).eq("status", "active").eq("park_id", p.id).eq("next_charge_at", lease);
    }
  }
  // shift_billing left includes lease: аренда 45с не выглядит как пустая очередь,
  // иначе параллельный запуск останавливает continue.
  const leftUntil = new Date(Date.now() + 50_000).toISOString();
  const { count: left } = await sb.from("shifts").select("id", {
    count: "exact",
    head: true
  }).eq("status", "active").eq("park_id", p.id).eq("source", "bot").lte("next_charge_at", leftUntil);
  return {
    charged,
    ended,
    skipped,
    left: left ?? 0
  };
}
// ---------- 6/8 смена → 3% и 1500 ₽ в 08:00 МСК 10 декабря 2026 ----------
// Только парк Джигит. Fleet не принимает время, поэтому cron вызывает это
// не раньше 2026-12-10 05:00 UTC (08:00 МСК) и не позже 08:00 UTC.
const DEFERRED_OP = "shift68_to3_charge1500_20261210";
const DEFERRED_START_MS = Date.parse("2026-12-10T05:00:00.000Z");
const DEFERRED_END_MS = Date.parse("2026-12-10T08:00:00.000Z");
const DEFERRED_AMOUNT = 1500;
const DEFERRED_BATCH = 12;
const DEFERRED_MAX_ATTEMPTS = 3;
const DEFERRED_SEED_ID = "__seed__";
function shift68Kind(name) {
  const pct = parseWorkRulePercent(name);
  const shift = /смена/i.test(name);
  if (shift && pct === 6) return "from6";
  if (shift && pct === 8) return "from8";
  if (!shift && pct === 3) return "already3";
  return null;
}
async function listIdsOnRule(p, ruleId) {
  const ids = [];
  let offset = 0;
  for(;;){
    const resp = await fleet(p, "/v1/parks/driver-profiles/list", {
      query: {
        park: {
          id: p.fleet_park_id,
          driver_profile: {
            work_rule_id: [
              ruleId
            ]
          }
        }
      },
      fields: {
        driver_profile: [
          "id"
        ]
      },
      limit: 1000,
      offset
    });
    const page = resp.driver_profiles ?? [];
    for (const item of page){
      const id = String(item?.driver_profile?.id || "");
      if (id) ids.push(id);
    }
    const total = Number(resp.total ?? 0);
    offset += page.length;
    if (!page.length || offset >= total) break;
  }
  return ids;
}
async function seedShift68(p) {
  const { data: seeded, error: seedErr } = await sb.from("jigit_deferred_fleet_ops").select("driver_id").eq("op", DEFERRED_OP).eq("park_id", p.id).eq("driver_id", DEFERRED_SEED_ID).maybeSingle();
  if (seedErr) throw new Error(seedErr.message);
  if (seeded) return;
  const rules = await listWorkRules(p);
  const byDriver = new Map();
  for (const rule of rules){
    const kind = shift68Kind(String(rule.name || ""));
    if (!kind || !rule.id) continue;
    const ids = await listIdsOnRule(p, String(rule.id));
    for (const id of ids){
      const prev = byDriver.get(id);
      if (prev === "from6" || prev === "from8") continue;
      byDriver.set(id, kind);
    }
  }
  const rows = [
    ...byDriver.entries()
  ].map(([driver_id, source])=>({
      op: DEFERRED_OP,
      driver_id,
      park_id: p.id,
      source,
      percent_ok: source === "already3",
      charge_ok: false,
      attempts: 0
    }));
  for(let i = 0; i < rows.length; i += 400){
    const { error } = await sb.from("jigit_deferred_fleet_ops").upsert(rows.slice(i, i + 400), {
      onConflict: "op,driver_id",
      ignoreDuplicates: true
    });
    if (error) throw new Error(error.message);
  }
  const { error: markErr } = await sb.from("jigit_deferred_fleet_ops").upsert({
    op: DEFERRED_OP,
    driver_id: DEFERRED_SEED_ID,
    park_id: p.id,
    source: "seed",
    percent_ok: true,
    charge_ok: true,
    attempts: 0
  }, {
    onConflict: "op,driver_id"
  });
  if (markErr) throw new Error(markErr.message);
}
async function countShift68(source, extra) {
  let q = sb.from("jigit_deferred_fleet_ops").select("driver_id", {
    count: "exact",
    head: true
  }).eq("op", DEFERRED_OP).eq("park_id", JIGIT_PARK_ONLY).neq("driver_id", DEFERRED_SEED_ID);
  if (source) q = q.in("source", source);
  if (extra.percentOk != null) q = q.eq("percent_ok", extra.percentOk);
  if (extra.chargeOk != null) q = q.eq("charge_ok", extra.chargeOk);
  if (extra.pendingAttempts) q = q.lt("attempts", DEFERRED_MAX_ATTEMPTS);
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return count ?? 0;
}
/** Сначала 6/8 смена → 3%, затем 1500 ₽ всем, кто на 3%. До 08:00 МСК — пустой выход. */ async function processDeferredPercent3Charge(p, cont = false) {
  if (p.id !== JIGIT_PARK_ONLY) {
    return {
      ok: false,
      skipped: "wrong_park",
      switched: 0,
      charged: 0,
      errors: 0
    };
  }
  const now = Date.now();
  if (now < DEFERRED_START_MS || now >= DEFERRED_END_MS) {
    return {
      ok: true,
      skipped: now < DEFERRED_START_MS ? "before_0800_msk" : "after_window",
      at: "2026-12-10T08:00:00+03:00",
      switched: 0,
      charged: 0,
      errors: 0
    };
  }
  await seedShift68(p);
  if (!cont) {
    const { error: unschedErr } = await sb.rpc("jigit_unschedule_shift68_to3");
    if (unschedErr) console.error("unschedule shift68:", unschedErr.message);
    const { data: started, error: startErr } = await sb.from("jigit_deferred_fleet_ops").update({
      last_error: "started",
      updated_at: new Date().toISOString()
    }).eq("op", DEFERRED_OP).eq("park_id", JIGIT_PARK_ONLY).eq("driver_id", DEFERRED_SEED_ID).is("last_error", null).select("driver_id");
    if (startErr) throw new Error(startErr.message);
    if (!started?.length) {
      return {
        ok: true,
        skipped: "already_started",
        at: "2026-12-10T08:00:00+03:00",
        switched: 0,
        charged: 0,
        errors: 0,
        left_switch: 0,
        left_charge: 0
      };
    }
  }
  let switched = 0;
  let charged = 0;
  let errors = 0;
  let leftSwitch = 0;
  let leftCharge = 0;
  let hitLimit = false;
  const budgetEnd = Date.now() + 90_000;
  const desc = `Разовое списание 3% (бот Джигит), ${DEFERRED_AMOUNT.toFixed(2)} ₽`;
  do {
    const switchesLeft = await countShift68([
      "from6",
      "from8"
    ], {
      percentOk: false,
      pendingAttempts: true
    });
    const switching = switchesLeft > 0;
    let q = sb.from("jigit_deferred_fleet_ops").select("driver_id, source, percent_ok, charge_ok, attempts").eq("op", DEFERRED_OP).eq("park_id", JIGIT_PARK_ONLY).neq("driver_id", DEFERRED_SEED_ID).lt("attempts", DEFERRED_MAX_ATTEMPTS).order("updated_at", {
      ascending: true
    }).limit(DEFERRED_BATCH);
    q = switching ? q.in("source", [
      "from6",
      "from8"
    ]).eq("percent_ok", false) : q.eq("charge_ok", false).or("source.eq.already3,percent_ok.eq.true");
    const { data: pending, error: pendErr } = await q;
    if (pendErr) throw new Error(pendErr.message);
    if (!(pending ?? []).length) break;
    for (const row of pending ?? []){
      const driverId = String(row.driver_id);
      const source = String(row.source || "");
      let percentOk = !!row.percent_ok;
      let chargeOk = !!row.charge_ok;
      let attempts = Number(row.attempts) || 0;
      let lastError = null;
      let owned = false;
      try {
        if (!chargeOk) {
          const { data: claimed, error: claimErr } = await sb.from("jigit_deferred_fleet_ops").update({
            last_error: "inflight",
            updated_at: new Date().toISOString()
          }).eq("op", DEFERRED_OP).eq("park_id", JIGIT_PARK_ONLY).eq("driver_id", driverId).eq("charge_ok", false).eq("percent_ok", percentOk).select("driver_id");
          if (claimErr) throw new Error(claimErr.message);
          owned = !!claimed?.length;
        }
        if (owned && !percentOk && (source === "from6" || source === "from8")) {
          await setDriverWorkPercent(sb, p, driverId, 3, {
            preferShift: false
          });
          percentOk = true;
          switched++;
          attempts = 0;
        }
        if (owned && !switching && percentOk && !chargeOk) {
          const { data: fresh, error: freshErr } = await sb.from("jigit_deferred_fleet_ops").select("charge_ok").eq("op", DEFERRED_OP).eq("driver_id", driverId).maybeSingle();
          if (freshErr) throw new Error(freshErr.message);
          if (fresh?.charge_ok) {
            chargeOk = true;
          } else {
            const idem = fleetIdempotencyToken(`mb68150020261210${driverId}`);
            await chargeDriver(p, {
              id: driverId
            }, DEFERRED_AMOUNT, desc, idem);
            chargeOk = true;
            charged++;
          }
        }
      } catch (e) {
        const msg = String(e instanceof Error ? e.message : e).replace(/^Error:\s*/, "").slice(0, 200);
        lastError = msg;
        errors++;
        const limited = /Fleet HTTP 429/i.test(msg);
        if (limited) hitLimit = true;
        else attempts += 1;
        console.error("shift68:", source, driverId.slice(0, 8), msg.slice(0, 160));
        if (/нет условия работы/i.test(msg)) {
          return {
            ok: false,
            stopped: "no_3_percent_rule",
            switched,
            charged,
            errors
          };
        }
      }
      if (!owned) continue;
      if (!lastError && percentOk && !chargeOk && switching) attempts = 0;
      const { error: updErr } = await sb.from("jigit_deferred_fleet_ops").update({
        percent_ok: percentOk,
        charge_ok: chargeOk,
        attempts,
        last_error: lastError,
        updated_at: new Date().toISOString()
      }).eq("op", DEFERRED_OP).eq("driver_id", driverId);
      if (updErr) console.error("shift68 row:", driverId.slice(0, 8), updErr.message);
      if (hitLimit) break;
    }
    if (hitLimit) break;
  }while (Date.now() < budgetEnd && Date.now() < DEFERRED_END_MS)
  leftSwitch = await countShift68([
    "from6",
    "from8"
  ], {
    percentOk: false,
    pendingAttempts: true
  });
  const { count: leftChargeCount, error: leftErr } = await sb.from("jigit_deferred_fleet_ops").select("driver_id", {
    count: "exact",
    head: true
  }).eq("op", DEFERRED_OP).eq("park_id", JIGIT_PARK_ONLY).neq("driver_id", DEFERRED_SEED_ID).eq("charge_ok", false).lt("attempts", DEFERRED_MAX_ATTEMPTS).or("source.eq.already3,percent_ok.eq.true");
  if (leftErr) throw new Error(leftErr.message);
  leftCharge = leftChargeCount ?? 0;
  if (leftSwitch === 0 && leftCharge === 0) {
    const { error: unschedErr } = await sb.rpc("jigit_unschedule_shift68_to3");
    if (unschedErr) console.error("unschedule shift68:", unschedErr.message);
  }
  console.log(`shift68: switched=${switched} charged=${charged} errors=${errors} leftSwitch=${leftSwitch} leftCharge=${leftCharge ?? 0}`);
  return {
    ok: true,
    at: "2026-12-10T08:00:00+03:00",
    switched,
    charged,
    errors,
    left_switch: leftSwitch,
    left_charge: leftCharge ?? 0,
    pause_ms: hitLimit ? 20000 : 0
  };
}
const MOVED_NOTICE_TEXT = "Ваш баланс перенесён в парк Империя.\nБот парка: @Imperiataksi_bot";
const JIGIT_MOVE_NOTICE_TEXT = "Вас перевели в парк Джигит.";
const HALVA_MOVE_NOTICE_TEXT = "Вас перевели в парк Халва. Бот парка: @halvapark_bot";
const FINIK_MOVE_NOTICE_TEXT = "Вас перевели в парк Финик.";
const PARK_MOVE_NOTICE_TEXTS = new Set([
  MOVED_NOTICE_TEXT,
  JIGIT_MOVE_NOTICE_TEXT,
  HALVA_MOVE_NOTICE_TEXT,
  FINIK_MOVE_NOTICE_TEXT
]);
async function sendPlainWithRetry(chat, text) {
  for(let attempt = 0; attempt < 4; attempt++){
    const data = await tg("sendMessage", {
      chat_id: chat,
      text,
      disable_web_page_preview: true
    });
    if (data?.ok) {
      const messageId = Number(data.result?.message_id);
      return {
        ok: true,
        reason: "",
        message_id: Number.isFinite(messageId) ? messageId : null
      };
    }
    const desc = String(data?.description || "telegram error").slice(0, 160);
    if (data?.error_code === 429 || /too many requests/i.test(desc)) {
      const wait = Math.min(20, Number(data?.parameters?.retry_after || 1));
      await new Promise((r)=>setTimeout(r, wait * 1000));
      continue;
    }
    return {
      ok: false,
      reason: desc,
      message_id: null
    };
  }
  return {
    ok: false,
    reason: "too many requests",
    message_id: null
  };
}
/** Точечная рассылка только по переданным id парка Джигит. Паузу не читает и не меняет. */ async function broadcastToParkDrivers(body) {
  const text = String(body.text ?? "");
  if (!PARK_MOVE_NOTICE_TEXTS.has(text)) throw new Error("текст рассылки не совпал");
  const raw = Array.isArray(body.driver_ids) ? body.driver_ids : [];
  const ids = [
    ...new Set(raw.map((id)=>String(id ?? "").trim().toLowerCase()))
  ];
  if (!ids.length || ids.length > 80) throw new Error("список водителей пуст или длиннее 80");
  if (ids.some((id)=>!/^[0-9a-f]{32}$/.test(id))) throw new Error("некорректный id водителя");
  const { data: drivers, error: driverErr } = await sb.from("drivers").select("id").eq("park_id", JIGIT_PARK_ONLY).in("id", ids);
  if (driverErr) throw new Error(driverErr.message);
  const allowed = new Set((drivers || []).map((row)=>String(row.id)));
  const allowedIds = [
    ...allowed
  ];
  const chats = allowedIds.length ? await sb.from("jigit_telegram").select("telegram_id, driver_id").in("driver_id", allowedIds) : {
    data: [],
    error: null
  };
  if (chats.error) throw new Error(chats.error.message);
  const byDriver = new Map();
  for (const row of chats.data || []){
    const id = String(row.driver_id);
    const list = byDriver.get(id) || [];
    list.push(Number(row.telegram_id));
    byDriver.set(id, list);
  }
  const noChat = [];
  const sent = new Set();
  const failed = [];
  for (const id of ids){
    const tgIds = allowed.has(id) ? byDriver.get(id) || [] : [];
    if (!tgIds.length) {
      noChat.push(id);
      continue;
    }
    let ok = false;
    let reason = "";
    for (const chat of tgIds){
      const result = await sendPlainWithRetry(chat, text);
      if (!result.ok) {
        reason = result.reason;
        continue;
      }
      ok = true;
      try {
        await insertMessage(sb, {
          thread_key: threadKeyForDriverTg(chat),
          direction: "out",
          body: text,
          driver_telegram_id: chat,
          driver_id: id,
          driver_tg_message_id: result.message_id
        });
      } catch (e) {
        console.error("broadcast log:", id.slice(0, 8), String(e).slice(0, 120));
      }
    }
    if (ok) sent.add(id);
    else failed.push({
      driver_id: id,
      reason: reason || "не ушло"
    });
  }
  return {
    ok: true,
    requested: ids.length,
    sent: sent.size,
    no_chat: noChat,
    failed,
    pause_unchanged: true
  };
}

async function processDispatchProbe(body) {
  const dialogs = Array.isArray(body?.dialogs) ? body.dialogs.slice(0, 4) : [];
  const results = [];
  for (const dialog of dialogs) {
    const probeKey = "probe-" + crypto.randomUUID();
    const claim = await sb.from("park_dispatch_log").insert({ park: dispatchPark, event_key: probeKey, pilot: true }).select("id").single();
    if (claim.error || !claim.data?.id) {
      results.push({ language: dialog.language || "ru", grok: false, chars: 0, text: "", debug: { stage: "log" } });
      continue;
    }
    const requestId = claim.data.id;
    const text = await askDispatcherGrok({
      config: grokConfig(dispatchPark),
      language: dialog.language || "ru",
      body: String(dialog.body || ""),
      history: Array.isArray(dialog.history) ? dialog.history : [],
      facts: dialog.facts && typeof dialog.facts === "object" ? dialog.facts : {},
      sb,
      requestId
    });
    results.push({
      language: dialog.language || "ru",
      grok: !!text,
      chars: text ? text.length : 0,
      text: text || ""
    });
  }
  return { park: dispatchPark, results };
}

// ---------- HTTP ----------
Deno.serve(async (req)=>{
  const url = new URL(req.url);
  const task = url.searchParams.get("task");
  if (task === "bot_profile") {
    try {
      await ensureBotSettings();
    } catch  {
      return new Response("not configured", {
        status: 500
      });
    }
    const secret = req.headers.get("x-jigit-secret") || "";
    if (!taskSecretOk(secret) && !serviceRoleOk(req)) {
      return new Response("forbidden", {
        status: 403
      });
    }
    try {
      const result = await applyBotProfile();
      return new Response(JSON.stringify(result), {
        headers: {
          "Content-Type": "application/json"
        }
      });
    } catch (e) {
      console.error("bot_profile:", e);
      return new Response(JSON.stringify({
        ok: false,
        error: String(e instanceof Error ? e.message : e).slice(0, 300)
      }), {
        status: 500,
        headers: {
          "Content-Type": "application/json"
        }
      });
    }
  }
  // Live probe: webhook + askPhone reply_markup (+ optional send to chat_id).
  if (task === "staff_login_probe") {
    try {
      await ensureBotSettings();
    } catch  {
      return new Response("not configured", {
        status: 500
      });
    }
    const secret = req.headers.get("x-jigit-secret") || "";
    if (!taskSecretOk(secret) && !serviceRoleOk(req) && !await dbBillingSecretOk(secret)) {
      return new Response("forbidden", {
        status: 403
      });
    }
    try {
      const me = await tg("getMe", {});
      const wh = await tg("getWebhookInfo", {});
      const staffPhones = [
        "+79627049891",
        "+79932212131"
      ];
      const staffRows = [];
      for (const phone of staffPhones){
        // Read-only lookup — do NOT call jigit_bot_staff(0, phone): TG id 0 would stick on the row.
        const key = phone.replace(/\D/g, "").slice(-10);
        const { data: row } = await sb.from("jigit_staff").select("id, role, phone, phone_key, telegram_id, active, note, referral_code").eq("phone_key", key).eq("active", true).maybeSingle();
        staffRows.push({
          phone,
          by_phone: row
        });
      }
      const askPhoneText = "Сотрудникам из whitelist: нажмите <b>«📱 Отправить номер телефона»</b> внизу.\n" + "Telegram передаст номер этого аккаунта (не текст). Кабинет откроется сразу, дальше хватит /start.";
      const payload = {
        ok: true,
        version_hint: "staff_login_probe",
        me: me?.result ?? me,
        webhook: wh?.result ?? wh,
        phone_kb: PHONE_KB,
        ask_phone_text: askPhoneText,
        request_contact: true,
        staff_rows: staffRows
      };
      const chatId = Number(url.searchParams.get("chat_id") || "");
      if (Number.isFinite(chatId) && chatId > 0) {
        const sent1 = await send(chatId, "👋 <b>Бот парка «Джигит»</b>\n\n(probe) Нажмите кнопку контакта ниже.", {
          inline_keyboard: pathChoiceText("Водитель")[1]
        });
        const sent2 = await send(chatId, askPhoneText, PHONE_KB);
        payload.sent = {
          chat_id: chatId,
          first: sent1,
          second: sent2,
          second_reply_markup: PHONE_KB
        };
      }
      return new Response(JSON.stringify(payload), {
        headers: {
          "Content-Type": "application/json"
        }
      });
    } catch (e) {
      return new Response(JSON.stringify({
        ok: false,
        error: String(e instanceof Error ? e.message : e).slice(0, 400)
      }), {
        status: 500,
        headers: {
          "Content-Type": "application/json"
        }
      });
    }
  }
  if (task === "driver_broadcast") {
    try {
      await ensureBotSettings();
    } catch  {
      return new Response("not configured", {
        status: 500
      });
    }
    const secret = req.headers.get("x-jigit-secret") || "";
    if (!taskSecretOk(secret) && !await dbBillingSecretOk(secret)) {
      return new Response("forbidden", {
        status: 403
      });
    }
    try {
      const body = req.method === "POST" ? await req.json().catch(()=>({})) : {};
      // driver broadcast bypasses reply pause: только переданный список, ключ не меняет.
      const result = await broadcastToParkDrivers(body);
      return new Response(JSON.stringify(result), {
        headers: {
          "Content-Type": "application/json"
        }
      });
    } catch (e) {
      return new Response(JSON.stringify({
        ok: false,
        error: String(e instanceof Error ? e.message : e).slice(0, 300)
      }), {
        status: 400,
        headers: {
          "Content-Type": "application/json"
        }
      });
    }
  }
  // Внутренние задачи (cron / ручной вызов).
  if (task === "vpn_billing" || task === "shift_report" || task === "shift_billing" || task === "import_active_shifts" || task === "referral_settle" || task === "driver_referral_settle" || task === "percent3_charge1500" || task === "dispatch_inbox" || task === "dispatch_thread" || task === "dispatch_reply" || task === "dispatch_mark" || task === "dispatch_stale_ack" || task === "staff_approval_backfill" || task === "dispatch_probe") {
    try {
      await ensureBotSettings();
    } catch  {
      return new Response("not configured", {
        status: 500
      });
    }
    const secret = req.headers.get("x-jigit-secret") || "";
    // Cron шлёт jigit_billing_secret из private.settings. В env функции его нет.
    const allowed = taskSecretOk(secret) || await dbBillingSecretOk(secret);
    if (!allowed) return new Response("forbidden", {
      status: 403
    });
    try {
      if (task === "staff_approval_backfill") {
        const since = url.searchParams.get("since") || new Date(Date.now() - 6 * 3600_000).toISOString();
        const result = await backfillStaffApprovals(since);
        return new Response(JSON.stringify({
          ok: true,
          ...result
        }), {
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      if (task === "vpn_billing") {
        const p = await park();
        if (!p) return new Response("no park", {
          status: 500
        });
        await processVpnBilling(p);
        return new Response("ok");
      }
      if (task === "shift_billing") {
        // shift_billing accepts x-jigit-secret: dbBillingSecretOk (private.settings
        // jigit_billing_secret via jigit_bot_billing_secret) OR env
        // JIGIT_BILLING_SECRET (taskSecretOk). Do not narrow this to env only.
        const p = await park();
        if (!p) return new Response("no park", {
          status: 500
        });
        // shift_billing drain: одна минута cron дожимает очередь, не одну пачку.
        const started = Date.now();
        let result = await processShiftBilling(p, 48);
        const totals = {
          ...result
        };
        while(result.left > 0 && result.charged + result.ended + result.skipped > 0 && Date.now() - started < 55_000){
          result = await processShiftBilling(p, 48);
          totals.charged += result.charged;
          totals.ended += result.ended;
          totals.skipped += result.skipped;
          totals.left = result.left;
        }
        result = totals;
        // shift_billing continue: small batch, then a fresh request.
        // chain=0 lets a manual catch-up drive the loop without a second chain.
        const chain = url.searchParams.get("chain") !== "0";
        if (chain && result.left > 0) {
          const next = new URL(req.url);
          next.searchParams.set("cont", "1");
          next.searchParams.delete("chain");
          const promise = (async ()=>{
            try {
              await new Promise((r)=>setTimeout(r, 200));
              const res = await fetch(next.toString(), {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  "x-jigit-secret": secret
                },
                body: "{}"
              });
              if (!res.ok) {
                console.error("shift_billing continue error:", res.status);
              }
            } catch (e) {
              console.error("shift_billing continue error:", String(e).slice(0, 200));
            }
          })();
          const runtime = globalThis.EdgeRuntime;
          if (runtime?.waitUntil) runtime.waitUntil(promise);
          else void promise;
        }
        const minute = new Date().getUTCMinutes();
        if (url.searchParams.get("cont") !== "1" && result.left > 0 && minute === 0) {
          try {
            const ids = await listStaffTelegramIds(sb);
            const text = `⚠️ <b>Списание смен</b>: пачка прошла, в очереди ещё <b>${result.left}</b>. ` + `Продолжаю само. Хвост после 00:00 — только если очередь ещё не пуста, до 00:10 МСК.`;
            for (const id of ids){
              try {
                await send(id, text);
              } catch  {}
            }
          } catch (e) {
            console.error("shift billing alert:", e);
          }
        }
        return new Response(JSON.stringify({
          ok: true,
          ...result
        }), {
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      if (task === "referral_settle") {
        const p = await park();
        if (!p) return new Response("no park", {
          status: 500
        });
        const result = await processReferralSettle(p);
        return new Response(JSON.stringify({
          ok: true,
          ...result
        }), {
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      if (task === "driver_referral_settle") {
        const p = await park();
        if (!p) return new Response("no park", {
          status: 500
        });
        const result = await processDriverReferralCron(sb, {
          refresh: async (driverId)=>{
            const { data: d0 } = await sb.from("drivers").select("*").eq("id", driverId).maybeSingle();
            if (!d0) return null;
            const fresh = await refresh(p, {
              ...d0,
              balance: Number(d0.balance || 0)
            });
            return {
              balance: fresh.balance,
              workStatus: fresh.work_status ?? null
            };
          },
          notify: notifyDriverReferral,
          credit: (args)=>creditDriverReferralFleet(p, args),
          lookupLicense: (id)=>fleetDriverLicense(p, id)
        });
        return new Response(JSON.stringify({
          ok: true,
          ...result
        }), {
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      if (task === "percent3_charge1500") {
        const p = await park();
        if (!p) return new Response("no park", {
          status: 500
        });
        const result = await processDeferredPercent3Charge(p, url.searchParams.get("cont") === "1");
        const left = ("left_switch" in result ? Number(result.left_switch || 0) : 0) + ("left_charge" in result ? Number(result.left_charge || 0) : 0);
        if (result.ok !== false && !("skipped" in result && result.skipped) && left > 0) {
          const next = new URL(req.url);
          next.searchParams.set("cont", "1");
          const pause = "pause_ms" in result ? Number(result.pause_ms || 0) : 0;
          const promise = (async ()=>{
            if (pause > 0) await new Promise((r)=>setTimeout(r, pause));
            await fetch(next.toString(), {
              method: "POST",
              headers: {
                "content-type": "application/json",
                "x-jigit-secret": secret
              },
              body: "{}"
            });
          })();
          const runtime = globalThis.EdgeRuntime;
          if (runtime?.waitUntil) runtime.waitUntil(promise);
          else void promise.catch((e)=>console.error("shift68 continue:", String(e).slice(0, 120)));
        }
        return new Response(JSON.stringify(result), {
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      if (task === "import_active_shifts") {
        const p = await park();
        if (!p) return new Response("no park", {
          status: 500
        });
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
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      if ([
        "dispatch_reply",
        "dispatch_mark",
        "dispatch_stale_ack",
        "dispatch_inbox",
        "dispatch_thread"
      ].includes(String(task)) && !await allowOldDispatcher()) return new Response("dispatcher inactive", {
        status: 409
      });

      if (task === "dispatch_probe") {
        const body = req.method === "POST" ? await req.json().catch(()=>({})) : {};
        const result = await processDispatchProbe(body);
        return new Response(JSON.stringify({ ok: true, ...result }), {
          headers: { "Content-Type": "application/json" }
        });
      }
      if (task === "dispatch_inbox") {
        const result = await processDispatchInbox(url);
        return new Response(JSON.stringify({
          ok: true,
          park: "jigit",
          ...result
        }), {
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      if (task === "dispatch_thread") {
        const result = await processDispatchThread(url);
        return new Response(JSON.stringify({
          ok: true,
          park: "jigit",
          ...result
        }), {
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      if (task === "dispatch_reply") {
        const body = req.method === "POST" ? await req.json().catch(()=>({})) : {};
        const result = await processDispatchReply(url, body);
        return new Response(JSON.stringify({
          ok: true,
          park: "jigit",
          ...result
        }), {
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      if (task === "dispatch_mark") {
        const body = req.method === "POST" ? await req.json().catch(()=>({})) : {};
        const result = await processDispatchMark(url, body);
        return new Response(JSON.stringify({
          ok: true,
          park: "jigit",
          ...result
        }), {
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      if (task === "dispatch_stale_ack") {
        const olderThanSec = Number(url.searchParams.get("older_than_sec") || "30");
        const limit = Number(url.searchParams.get("limit") || "20");
        const stale = await listStaleUnansweredNeedingAck(sb, {
          olderThanSec: Number.isFinite(olderThanSec) ? olderThanSec : 30,
          limit: Number.isFinite(limit) ? limit : 20
        });
        const results = [];
        for (const row of stale){
          try {
            const r = await sendDispatchFirstAck({
              id: row.id,
              thread_key: row.thread_key,
              driver_telegram_id: row.driver_telegram_id,
              driver_id: row.driver_id,
              application_id: row.application_id,
              driver_tg_message_id: row.driver_tg_message_id
            });
            results.push({
              message_id: row.id,
              ...r
            });
          } catch (e) {
            console.error("dispatch_stale_ack:", row.id, e);
            results.push({
              message_id: row.id,
              ok: false
            });
          }
        }
        return new Response(JSON.stringify({
          ok: true,
          park: "jigit",
          count: results.length,
          results
        }), {
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      const result = await processShiftReport();
      return new Response(JSON.stringify({
        ok: true,
        ...result
      }), {
        headers: {
          "Content-Type": "application/json"
        }
      });
    } catch (e) {
      console.error(`${task}:`, e);
      return new Response(JSON.stringify({
        ok: false,
        error: String(e instanceof Error ? e.message : e).slice(0, 500)
      }), {
        status: 500,
        headers: {
          "Content-Type": "application/json"
        }
      });
    }
  }
  try {
    await ensureBotSettings();
  } catch  {
    return new Response("not configured", {
      status: 500
    });
  }
  if (req.headers.get("x-telegram-bot-api-secret-token") !== settings.webhook_secret) {
    return new Response("forbidden", {
      status: 403
    });
  }
  try {
    const update = await req.json();
    if (update.callback_query) {
      const tgId = Number(update.callback_query.from?.id);
      const lang = Number.isFinite(tgId) ? await readLanguage(sb, tgId) : null;
      await withLanguage(lang, ()=>onCallback(update.callback_query));
    } else if (update.message) {
      const tgId = Number(update.message.from?.id);
      const lang = Number.isFinite(tgId) ? await readLanguage(sb, tgId) : null;
      await withLanguage(lang, ()=>onMessage(update.message));
    }
  } catch (e) {
    console.error("ошибка обработки:", e);
  }
  return new Response("ok");
});
