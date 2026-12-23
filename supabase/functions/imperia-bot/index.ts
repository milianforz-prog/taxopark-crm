import { buildDecision, decisionCard, needsStaff, requestKind } from "./decision.ts";
import { classifyDriverRequest, getApproval, getApprovalByMessageId, insertApproval } from "./approvals.ts";
import { answerMatchesLanguage, askDispatcherGrok, cashlessDoneNotice, detectReplyLanguage, photoBurstSkip, waitNotice } from "./dispatcher.ts";
import { factAnswer, factTopic } from "./dispatcher_facts.ts";
import { refundDuplicateCharge } from "./refund.ts";
import { checkPrice } from "./price_check.ts";
import { isPriceCheck } from "./approval_actions.ts";
import { askGrok, config as grokConfig } from "./bridge.ts";
import { safeQuestion } from "./protocol.ts";
import { approvalIntent, approvalPreview, receipt } from "./approval_actions.ts";
async function driverRepliesPaused(sb) {
  const env = Deno.env.get("IMPERIA_DRIVER_REPLIES")?.trim().toLowerCase();
  if (env) return env === "off" || env === "0" || env === "false";
  try {
    const { data, error } = await sb.rpc("imperia_driver_replies_setting");
    if (!error && data != null) {
      const setting = String(data).trim().toLowerCase();
      return setting === "off" || setting === "0" || setting === "false";
    }
  } catch {}
  return false;
}
// Telegram-бот парка «Империя».
// Клон intercity2-bot: заявка, кабинет, смена, авто, трудовой договор ООО «БЕКЕТ».
// Таблицы и RPC — imperia_*. Бот «Интерсити 2» этим кодом не вызывается.
// Смена · регистрация · VPN 249 ₽/мес.
// Токен, webhook secret и ключи Fleet сначала берутся из секретов функции (Deno.env),
// затем из БД (private.settings / private.park_keys). В репозитории значений нет.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { BTN_LANGUAGE, isLanguage, currentLanguage, languageButton, languageKeyboard, languagePrompt, localizeOutgoing, localizeReason, needsLanguageChoice, readLanguage, replyAliases, saveLanguage, t, translator, translatorFor, withLanguage } from "./i18n/index.ts";
import { addStaffMember, buildShiftReport, BTN_ADMIN, BTN_DRIVER, BTN_STAFF_HOME, BTN_STAFF_TEAM, CAR_CLASS_LABEL, CAR_CLASSES, CITY_LABEL, EMP_LABEL, listStaffTelegramIds, loadStaff, PARK_PERCENTS, parseWorkRulePercent, removeStaffMember, SB_ROW_PAGE, setClassPrice, staffAppCard, staffAppsPage, staffBotRegsPage, staffBulkDriversPage, staffDriverCard, staffDriverCarClassConfirm, staffDriverCarClassPicker, staffDriverEnableShiftCity, staffDriverEnableShiftConfirm, staffDriverEndShiftConfirm, staffDriverThreadPage, staffDriverWorkRuleConfirm, staffEndShiftByDriver, STAFF_WORK_RULE_PERCENTS, staffDriverSearch, staffDriversPage, staffEndShift, staffHome, staffKeyboard, staffPricesPage, staffReferralPage, staffReportPeriodPage, staffReportsHome, staffSection, staffOnShiftPage, staffTgDriversHome, staffContractsPage, markContractSignedWithFile, contractInfo, staffTariffDriversPage, staffTariffsHome, staffTeamPage, staffVpnPage, staffWorkingPage, isFleetOnline, summarizeOnline } from "./staff.ts";
import { buildReportXlsx, REPORT_KIND_LABEL, REPORT_PERIOD_LABEL } from "./reports_xlsx.ts";
import { createVpnIssuer } from "./vpn/index.ts";
import { canAffordShiftCharge, createDriverInPark, ensureShiftBalanceLimit, findInParkByPhone, isBelowShiftBalanceFloor, listWorkRules, NEW_DRIVER_PARK_PERCENT, parkPercentForCity, resolveWorkRuleByPercent, setDriverCarClass, enableExpressCategory, setDriverWorkPercent, SHIFT_BALANCE_FLOOR, SHIFT_OFF_PARK_PERCENT, SHIFT_ON_PARK_PERCENT, toFleetPhone, normalizePersonInn, normalizeFleetAddress } from "./park_add.ts";
import { issueOtp, smsAuthDisabled, smsConfigured, verifyOtp } from "./sms_otp.ts";
import { catalogMeta, classForYear, formatCatalogClass, listCatalogBrands, listModelsForBrand, normalizeCarToken, resolveClassFromCar, seedCarCatalog } from "./car_catalog.ts";
import { CAR_COLORS, createCarInFleet, FUEL_TYPES, fuelLabel, isValidSts, isValidVin, normalizePlate, normalizeSts, normalizeVin, parseCarYear, TRANSMISSIONS, transmissionLabel } from "./car_create.ts";
import { formatImportReport, importActiveFleetShifts } from "./import_shifts.ts";
import { generateContractFiles } from "./contract/generate.ts";
import { AVATAR_JPEG_B64 } from "./brand/avatar_b64.ts";
import { defaultContractDates, EMPLOYER } from "./contract/employer.ts";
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
function avatarJpeg() {
  const bin = atob(AVATAR_JPEG_B64);
  const out = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++)out[i] = bin.charCodeAt(i);
  return out;
}
/** Имя, описание, команды и аватар. Токен не логируется. */ async function applyBotBrand() {
  await ensureBotSettings();
  const title = "Империя";
  const short = "Таксопарк «Империя»: смена, кабинет, договор";
  const description = [
    "Таксопарк «Империя».",
    "",
    "Новый водитель или уже работаете в парке — нажмите /start.",
    "Здесь заявка в парк, кабинет, смена, VPN и трудовой договор."
  ].join("\n");
  const steps = {};
  const nameRes = await tg("setMyName", {
    name: title
  });
  steps.name = !!nameRes?.ok;
  const shortRes = await tg("setMyShortDescription", {
    short_description: short
  });
  steps.short = !!shortRes?.ok;
  const descRes = await tg("setMyDescription", {
    description
  });
  steps.description = !!descRes?.ok;
  const cmdRes = await tg("setMyCommands", {
    commands: [
      {
        command: "start",
        description: "Главное меню"
      },
      {
        command: "admin",
        description: "Кабинет сотрудника"
      },
      {
        command: "contract",
        description: "Трудовой договор"
      },
      {
        command: "vpn",
        description: "Получить VPN"
      }
    ]
  });
  steps.commands = !!cmdRes?.ok;
  const jpeg = avatarJpeg();
  const form = new FormData();
  form.append("photo", JSON.stringify({
    type: "static",
    photo: "attach://avatar"
  }));
  const part = jpeg.buffer.slice(jpeg.byteOffset, jpeg.byteOffset + jpeg.byteLength);
  form.append("avatar", new Blob([
    part
  ], {
    type: "image/jpeg"
  }), "avatar.jpg");
  const photoRes = await fetch(`https://api.telegram.org/bot${settings.token}/setMyProfilePhoto`, {
    method: "POST",
    body: form
  });
  const photoJson = await photoRes.json();
  if (!photoJson.ok) console.error("setMyProfilePhoto:", photoJson.description);
  steps.photo = !!photoJson.ok;
  const me = await tg("getMe", {});
  const gotName = await tg("getMyName", {});
  const gotShort = await tg("getMyShortDescription", {});
  return {
    ok: !!(steps.name && steps.short && steps.description && steps.photo && steps.commands),
    steps,
    username: me?.result?.username ? String(me.result.username) : null,
    title: gotName?.result?.name ? String(gotName.result.name) : null,
    short: gotShort?.result?.short_description ? String(gotShort.result.short_description) : null
  };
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
  const { data } = await sb.from("imperia_staff").select("id, referral_code, active").ilike("referral_code", code).eq("active", true).maybeSingle();
  if (!data?.id || !data.referral_code) return null;
  return {
    staff_id: String(data.id),
    code: String(data.referral_code)
  };
}
/** Парсит /start payload: ref_<code> */ async function referralFromStartArg(startArg) {
  const raw = String(startArg || "").trim();
  if (!raw) return {};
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
const send = (chat, text, markup)=>{
  const params = {
    chat_id: chat,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true
  };
  // не слать reply_markup: undefined — и всегда передавать валидную клавиатуру целиком
  if (markup != null) params.reply_markup = markup;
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
const BTN_CABINET = "👤 Кабинет";
const BTN_CONTRACT = "📄 Трудовой договор";
const BTN_VPN = "🔐 Получить VPN";
const BTN_LOGOUT = "🚪 Выйти";
const BTN_PHONE = "📱 Поделиться номером";
const BTN_DISPATCH = "💬 Связаться с диспетчером";
const menuAliases = replyAliases([
  BTN_DISPATCH,
  BTN_CABINET,
  BTN_CONTRACT,
  BTN_VPN,
  BTN_LOGOUT,
  BTN_LANGUAGE
]);
function canonicalMenu(text) {
  const raw = String(text || "").trim();
  return menuAliases.get(raw) || raw;
}
async function showUnlinkedEntry(chat, refPayload) {
  if (refPayload.referral_code_used) {
    await send(chat, t("🎁 Вы открыли бота по приглашению (<code>{0}</code>).\nПосле регистрации и подтверждения сотрудником с баланса спишется <b>{1} ₽</b> за подключение.", esc(String(refPayload.referral_code_used)), CONNECT_FEE));
  }
  return askPhone(chat);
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
  await send(chat, languagePrompt, languageKeyboard());
}
async function withDriverLanguage(telegramId, fn) {
  const language = await readLanguage(sb, telegramId);
  return await withLanguage(language, fn);
}
function shownReason(reason) {
  return localizeReason(currentLanguage() ?? "ru", reason);
}
function driverKb(isStaffMember, tr = t) {
  const rows = [
    [
      {
        text: tr(BTN_CABINET)
      },
      {
        text: tr(BTN_CONTRACT)
      }
    ],
    [
      {
        text: tr(BTN_VPN)
      },
      {
        text: tr(BTN_LANGUAGE)
      }
    ],
    [
      {
        text: tr(BTN_DISPATCH)
      }
    ],
    ...isStaffMember ? [
      [
        {
          text: BTN_ADMIN
        },
        {
          text: tr(BTN_LOGOUT)
        }
      ]
    ] : [
      [
        {
          text: tr(BTN_LOGOUT)
        }
      ]
    ]
  ];
  return {
    keyboard: rows,
    resize_keyboard: true,
    is_persistent: true
  };
}
/** Контакт TG — только для whitelist сотрудников / «Мой налог», не для Яндекс Про. */ const PHONE_KB = ()=>({
    keyboard: [
      [
        {
          text: t(BTN_PHONE),
          request_contact: true
        }
      ]
    ],
    resize_keyboard: true,
    one_time_keyboard: true
  });
function otpResendKb(purpose) {
  return {
    inline_keyboard: [
      [
        btn(t("🔄 Отправить код ещё раз"), `OTP|${purpose}`)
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
/** Minutes since Moscow midnight. */ function moscowMinutes(d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(d);
  const hour = Number(parts.find((p)=>p.type === "hour")?.value || 0);
  const minute = Number(parts.find((p)=>p.type === "minute")?.value || 0);
  return hour * 60 + minute;
}
/** Night charge that starts at 23:58 belongs to the upcoming Moscow date. */ function shiftBillingDateKey(when = new Date()) {
  if (moscowMinutes(when) >= 23 * 60 + 58) {
    return moscowDateKey(new Date(when.getTime() + 24 * 3600_000));
  }
  return moscowDateKey(when);
}
/** From 23:58 MSK, shifts scheduled for the upcoming midnight are already due. */ function shiftBillingDueBefore(now = new Date()) {
  if (moscowMinutes(now) >= 23 * 60 + 58) return nextMoscowMidnight(now).toISOString();
  return now.toISOString();
}
/** Следующее списание смены: ближайшие 23:58 Europe/Moscow строго после from. */ function nextShiftChargeAt(from = new Date()) {
  const mskMin = 3 * 60;
  const shifted = new Date(from.getTime() + mskMin * 60_000);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth();
  const d = shifted.getUTCDate();
  let at = new Date(Date.UTC(y, m, d, 23, 58, 0, 0) - mskMin * 60_000);
  if (at.getTime() <= from.getTime()) {
    at = new Date(Date.UTC(y, m, d + 1, 23, 58, 0, 0) - mskMin * 60_000);
  }
  return at;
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
  offline: "⚫ офлайн"
};
// ---------- данные ----------
function envTrim(name) {
  return Deno.env.get(name)?.trim() || "";
}
async function park() {
  let row = null;
  const { data, error } = await sb.rpc("imperia_bot_park");
  if (!error) {
    const found = Array.isArray(data) ? data[0] : data;
    if (found?.id) row = found;
  }
  const fleetParkId = envTrim("IMPERIA_FLEET_PARK_ID") || String(row?.fleet_park_id || "").trim();
  const clientId = envTrim("IMPERIA_FLEET_CLIENT_ID") || String(row?.client_id || "").trim();
  const apiKey = envTrim("IMPERIA_FLEET_API_KEY") || String(row?.api_key || "").trim();
  if (!fleetParkId || !clientId || !apiKey) {
    if (error && !row) throw error;
    return null;
  }
  let id = row?.id ? String(row.id) : "";
  let name = row?.name ? String(row.name) : "Империя";
  if (!id) {
    const { data: byFleet } = await sb.from("parks").select("id, name").eq("fleet_park_id", fleetParkId).eq("active", true).maybeSingle();
    if (byFleet?.id) {
      id = String(byFleet.id);
      name = String(byFleet.name || name);
    }
  }
  if (!id) {
    const { data: byName } = await sb.from("parks").select("id, name").ilike("name", "%империя%").eq("active", true).limit(1);
    const first = Array.isArray(byName) ? byName[0] : null;
    if (first?.id) {
      id = String(first.id);
      name = String(first.name || name);
    }
  }
  // Секреты Fleet живут в окружении функции. Локальный parks.id нужен кабинету:
  // без него openStaffHome пишет «парк не настроен» или считает по пустому uuid.
  if (!id && fleetParkId) {
    const { data: created } = await sb.from("parks").insert({
      name: "Империя",
      fleet_park_id: fleetParkId,
      active: true
    }).select("id, name").maybeSingle();
    if (created?.id) {
      id = String(created.id);
      name = String(created.name || name);
    } else {
      const { data: again } = await sb.from("parks").select("id, name").eq("fleet_park_id", fleetParkId).maybeSingle();
      if (again?.id) {
        id = String(again.id);
        name = String(again.name || name);
        await sb.from("parks").update({
          active: true
        }).eq("id", id);
      }
    }
  }
  if (!id) return null;
  return {
    id,
    name,
    fleet_park_id: fleetParkId,
    client_id: clientId,
    api_key: apiKey
  };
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
    }
    return fresh;
  } catch (e) {
    console.error("refresh:", e);
    return d;
  }
}
async function getLink(tgId) {
  const { data } = await sb.from("imperia_telegram").select("*").eq("telegram_id", tgId).maybeSingle();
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
    await sb.from("imperia_telegram").delete().eq("telegram_id", tgId);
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
  return {
    id: String(raw.id),
    brand: raw.brand ? String(raw.brand) : null,
    model: raw.model ? String(raw.model) : null,
    number: raw.number ? String(raw.number) : null,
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
      btn(t("🆕 Завести новое авто"), `CCN|${purpose}`)
    ],
    [
      btn(t("🔍 Другой номер"), purpose === "add" ? "CA" : "BS")
    ],
    [
      btn(t("⬅️ Назад"), purpose === "add" ? "R" : "B")
    ]
  ];
}
async function plateSearchResultsKb(plate, cars, selectPrefix, againData, backData) {
  const kb = cars.map((c)=>{
    const offerClass = resolveClassFromCar(c.brand, c.model, undefined, undefined, carLabel(c)).carClass;
    const label = offerClass ? CAR_CLASS_LABEL[offerClass] : "?";
    return [
      btn(`${carLabel(c).slice(0, 48)} · ${label}`, `${selectPrefix}|${c.id}`)
    ];
  });
  kb.push([
    btn(t("🔍 Другой номер"), againData)
  ], [
    btn("⬅️ Назад", backData)
  ]);
  return [
    `🔍 Найдено по «${esc(plate)}» — выберите авто:`,
    kb
  ];
}
async function addCarConfirmScreen(car) {
  const resolved = resolveClassFromCar(car.brand, car.model, undefined, undefined, carLabel(car));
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
        btn(t("✅ Добавить"), "ACY"),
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
    btn(t("❌ Отмена"), "R")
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
    btn(t("↩️ К буквам"), "CCBR")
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
    btn(t("↩️ К маркам"), "CCBR")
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
      btn(t(CAR_COLORS[i]), `CCCOL|${i}`)
    ];
    if (CAR_COLORS[i + 1]) row.push(btn(t(CAR_COLORS[i + 1]), `CCCOL|${i + 1}`));
    kb.push(row);
  }
  kb.push([
    btn(t("❌ Отмена"), "R")
  ]);
  await send(chat, t("🎨 Выберите <b>цвет</b> авто (как в СТС / справочнике Яндекс):"), {
    inline_keyboard: kb
  });
}
async function askCreateCarTransmission(chat) {
  const kb = TRANSMISSIONS.map((row)=>[
      btn(t(row.label), `CCTR|${row.code}`)
    ]);
  kb.push([
    btn(t("❌ Отмена"), "R")
  ]);
  await send(chat, t("⚙️ Выберите <b>коробку передач</b>:"), {
    inline_keyboard: kb
  });
}
async function askCreateCarFuel(chat) {
  const kb = FUEL_TYPES.map((row)=>[
      btn(t(row.label), `CCFU|${row.code}`)
    ]);
  kb.push([
    btn(t("❌ Отмена"), "R")
  ]);
  await send(chat, t("⛽ Выберите <b>тип топлива</b>:"), {
    inline_keyboard: kb
  });
}
function createCarSummary(payload) {
  const cls = payload.car_class && CAR_CLASSES.includes(payload.car_class) ? CAR_CLASS_LABEL[payload.car_class] : "—";
  return [
    t("🆕 <b>Создать авто в Яндекс Про?</b>"),
    "",
    t("Номер: <b>{0}</b>", esc(String(payload.plate || ""))),
    t("Марка/модель: <b>{0}</b>", esc(`${String(payload.car_brand || "")} ${String(payload.car_model || "")}`.trim())),
    t("Класс: <b>{0}</b>", esc(t(cls))),
    t("Год: <b>{0}</b>", esc(String(payload.year || ""))),
    t("Цвет: <b>{0}</b>", esc(t(String(payload.color || "")))),
    `VIN: <b>${esc(String(payload.vin || ""))}</b>`,
    t("СТС: <b>{0}</b>", esc(String(payload.sts || ""))),
    t("КПП: <b>{0}</b>", esc(t(transmissionLabel(String(payload.transmission || ""))))),
    t("Топливо: <b>{0}</b>", esc(t(fuelLabel(String(payload.fuel_type || ""))))),
    "",
    t("После создания авто привяжется к вашему профилю.")
  ].join("\n");
}
async function getVpn(driverId) {
  const { data } = await sb.from("imperia_vpn").select("*").eq("driver_id", driverId).maybeSingle();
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
  const { data } = await sb.from("imperia_shift_class_prices").select("price").eq("car_class", carClass).maybeSingle();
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
 * Класс смены: 1) залоченный catalog у водителя, 2) каталог по марке/модели авто.
 * Fleet category не используется.
 */ async function resolveShiftOfferForCar(car, driver) {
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
  const resolved = resolveClassFromCar(car.brand, car.model, undefined, undefined, [
    car.brand,
    car.model
  ].filter(Boolean).join(" "));
  if (!resolved.carClass) {
    return {
      carClass: null,
      price: null,
      label: "класс авто не определён",
      car,
      source: null
    };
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
 * Класс кабинета: залоченный catalog в CRM — источник истины.
 * Fleet category никогда не пишет car_class. Sync тоже не трогает.
 */ async function resolveDriverDisplayClass(p, d) {
  const bound = await driverBoundCar(p, d.id).catch(()=>null);
  // 1) Уже назначен каталогом (регистрация) — не даём Fleet/sync перебить
  if (isCatalogLocked(d)) {
    return {
      carClass: d.car_class,
      label: CAR_CLASS_LABEL[d.car_class],
      car: bound,
      source: "catalog"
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
        car: [
          bound.brand,
          bound.model
        ].filter(Boolean).join(" ") || null,
        carNumber: bound.number
      });
      return {
        carClass: offer.carClass,
        label: offer.label,
        car: bound,
        source: "catalog"
      };
    }
  }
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
async function shiftCarPickScreen(p, d) {
  const bound = await driverBoundCar(p, d.id);
  const lines = [
    t("🛒 <b>Включить смену</b>"),
    t("Выберите авто — цена по классу из каталога (зафиксирован при регистрации)."),
    ""
  ];
  const kb = [];
  if (bound) {
    const offer = await resolveShiftOfferForCar(bound, d);
    const pricePart = offer.price ? ` · ${t(offer.label)} · ${money(offer.price)}` : offer.carClass ? t(" · {0} · цена не задана", t(offer.label)) : t(" · класс не определён");
    lines.push(t("Сейчас привязано: <b>{0}</b>{1}", esc(carLabel(bound)), pricePart));
    kb.push([
      btn(`✅ ${carLabel(bound).slice(0, 40)}`, `BC|${bound.id}`)
    ]);
  } else {
    lines.push(t("Авто не привязано в Яндекс Про — найдите по госномеру."));
  }
  lines.push("", t("Или найдите другое авто по госномеру."));
  kb.push([
    btn(t("🔍 Найти авто по номеру"), "BS")
  ]);
  kb.push([
    btn(t("⬅️ Назад"), "R")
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
      error: t("Класс авто не определён — спросите диспетчера")
    };
  }
  if (!offer.price) {
    return {
      error: t("Цена для класса «{0}» не задана — спросите диспетчера", offer.label)
    };
  }
  d = await refresh(p, d);
  const city = parseCityCode(d.city);
  const shiftPct = parkPercentForCity(city);
  const cityLabel = CITY_LABEL[city];
  const after = d.balance - offer.price;
  const floorHint = after < 0 ? `\n${t("📉 Допустимый минус на смене: до <b>{0}</b>", money(SHIFT_BALANCE_FLOOR))}` : "";
  const text = t("🛒 <b>Включить смену?</b>") + "\n\n" + `🚗 ${esc(carLabel(car))}\n` + t("🏷 Класс: <b>{0}</b>", esc(t(offer.label))) + "\n" + t("🏙 Город: <b>{0}</b>", esc(t(cityLabel))) + "\n" + t("💳 Сегодня к оплате: <b>{0}</b> (день 1)", money(offer.price)) + "\n" + t("📅 Далее: каждый день с <b>23:58 МСК</b>, пока смена включена") + "\n" + t("💰 Баланс: {0} → {1}", money(d.balance), money(after)) + "\n" + t("📊 Условия: <b>{0}%</b> на время смены", shiftPct) + floorHint + "\n" + t("Отключить смену можно через 144 часа с момента включения. Уже списанный день не возвращается.");
  return [
    text,
    [
      [
        btn(t("✅ Оплатить и включить"), "Y"),
        btn(t("❌ Отмена"), "R")
      ],
      [
        btn(t("🏙 Сменить город"), "B")
      ]
    ]
  ];
}
function pathChoiceText(name) {
  const skipSms = smsAuthDisabled();
  const text = [
    t("🚕 <b>«Империя»</b>"),
    t("👤 {0}", esc(name)),
    "",
    t("Выберите, как продолжить:"),
    "",
    skipSms ? t("• <b>Новый водитель</b> — анкета → телефон Яндекс Про → заявка → в парк после подтверждения.") : t("• <b>Новый водитель</b> — анкета → SMS-код на телефон Яндекс Про → заявка → в парк после подтверждения."),
    skipSms ? t("• <b>Уже работаю</b> — телефон Яндекс Про текстом → кабинет смены и VPN") : t("• <b>Уже работаю</b> — телефон Яндекс Про текстом → SMS-код → кабинет смены и VPN")
  ].join("\n");
  const kb = [
    [
      btn(t("🆕 Новый водитель"), "P|new")
    ],
    [
      btn(t("✅ Уже работаю"), "P|existing")
    ]
  ];
  return [
    text,
    kb
  ];
}
async function setDriverPath(tgId, path) {
  await sb.from("imperia_telegram").update({
    path,
    is_existing: path === "existing"
  }).eq("telegram_id", tgId);
}
async function clearDialog(tgId) {
  await sb.from("imperia_dialog").delete().eq("telegram_id", tgId);
}
async function setDialog(tgId, step, payload = {}) {
  await sb.from("imperia_dialog").upsert({
    telegram_id: tgId,
    step,
    payload,
    updated_at: new Date().toISOString()
  });
}
async function getDialog(tgId) {
  const { data } = await sb.from("imperia_dialog").select("step, payload").eq("telegram_id", tgId).maybeSingle();
  return data;
}
// ---------- экраны ----------
async function getContract(driverId) {
  const { data } = await sb.from("imperia_contracts").select("status, full_name").eq("driver_id", driverId).maybeSingle();
  return data;
}
async function cabinet(p, d, _link) {
  const [shift, display, vpn, contract] = await Promise.all([
    activeShift(d.id),
    resolveDriverDisplayClass(p, d),
    getVpn(d.id),
    getContract(d.id)
  ]);
  // цена смены — тем же каталожным классом, что и в шапке кабинета
  const offer = display.car ? await resolveShiftOfferForCar(display.car, d) : {
    carClass: display.carClass,
    price: display.carClass ? await classShiftPrice(display.carClass) : null,
    label: display.label,
    car: null,
    source: display.source
  };
  const carTitle = display.car ? carLabel(display.car) : [
    [
      d.car_brand,
      d.car_model
    ].filter(Boolean).join(" ") || d.car,
    d.car_number
  ].filter(Boolean).join(" · ") || "—";
  const statusKey = STATUS[d.current_status || "offline"] || STATUS.offline;
  const lines = [
    t("🚕 <b>«Империя»</b>"),
    `👤 <b>${esc(fullName(d))}</b>`,
    "",
    `${d.balance < 0 ? "🔴" : "🟢"} ${t("Баланс: <b>{0}</b>", money(d.balance))}`,
    `🚗 ${esc(carTitle)}`,
    display.carClass ? t("🏷 Класс: <b>{0}</b>", esc(t(display.label))) : t("🏷 Класс авто: не определён"),
    t("📍 Сейчас: {0}", t(statusKey)),
    ""
  ];
  const kb = [];
  if (shift) {
    // День смены = число списаний (1 при включении, далее cron с 23:58 МСК), не «полные сутки».
    // source=import: диспетчерская смена — бот не биллит (даже после привязки TG).
    const charged = Math.max(0, shift.charge_count || 0);
    const fromDispatcher = shift.source === "import";
    lines.push(fromDispatcher ? t("🕐 <b>Смена активна</b> (диспетчер / Fleet) · {0}/день", money(shift.price)) : t("🕐 <b>Смена активна</b> · {0}/день", money(shift.price)));
    lines.push(t("📅 С {0} · оплачено <b>{1}</b> дн.", fmt(shift.started_at), charged));
    if (fromDispatcher) {
      lines.push(t("💳 Списания — как в диспетчерской Yandex Fleet (бот не списывает автоматически)"));
    } else if (shift.next_charge_at) {
      lines.push(t("💳 Следующее списание: <b>{0}</b> (23:58 МСК)", fmt(shift.next_charge_at)));
    }
    if (!fromDispatcher) lines.push(t("Смена списывается каждый день, пока вы её не отключите."));
    lines.push(canSelfEndShift(shift.started_at) ? t("✅ Смену можно отключить") : t("🔒 Отключить можно с <b>{0}</b>", selfEndLabel(shift.started_at)));
    kb.push([
      btn(t("⛔ Отключить смену"), "X")
    ]);
  } else {
    lines.push(t("🕐 Смена не подключена"));
    if (offer.car && offer.price) {
      lines.push(t("💳 Смена · {0} · {1}: <b>{2}</b>", esc(carLabel(offer.car)), esc(t(offer.label)), money(offer.price)));
    } else if (offer.car && offer.carClass && !offer.price) {
      lines.push(t("Цена для класса «{0}» не задана — спросите диспетчера", t(offer.label)));
    } else if (offer.car && !offer.carClass) {
      lines.push(t("Класс авто не определён — спросите диспетчера"));
    } else {
      lines.push(t("💳 Чтобы включить смену — выберите авто"));
    }
    kb.push([
      btn(t("🛒 Включить смену"), "B")
    ]);
  }
  if (await dispatchMode() === "live") kb.push([
    btn(t(BTN_DISPATCH), "CLOUD_HELP")
  ]);
  kb.push([
    btn(t(display.car ? "🚗 Сменить авто по номеру" : "🚗 Добавить авто по номеру"), "CA")
  ]);
  lines.push("");
  if (vpn?.status === "active") {
    lines.push(t("🔐 VPN активен · {0}/мес", money(vpn.price)));
    if (vpn.next_charge_at) lines.push(t("📅 Следующее списание: {0}", fmt(vpn.next_charge_at)));
    kb.push([
      btn(t("🔐 Показать ключ VPN"), "VSHOW")
    ]);
  } else if (vpn?.status === "disabled") {
    lines.push(t("🔐 VPN отключён: {0}", shownReason(vpn.disabled_reason)));
    kb.push([
      btn(t("🔐 Получить VPN"), "V")
    ]);
  } else {
    lines.push(t("🔐 VPN не подключён · {0}/мес", money(VPN_PRICE)));
    kb.push([
      btn(t("🔐 Получить VPN"), "V")
    ]);
  }
  lines.push("");
  if (!contract) lines.push(t("📄 Трудовой договор: не заполнен"));
  else if (contract.status === "signed") lines.push(t("📄 Договор подписан · {0}", esc(contract.full_name || "")));
  else if (contract.status === "issued") lines.push(t("📄 Договор на подписи у администрации"));
  else lines.push(t("📄 Анкета договора не завершена"));
  kb.push([
    btn(t("📄 Трудовой договор"), "C")
  ]);
  kb.push([
    btn(t("🔄 Обновить"), "R")
  ]);
  kb.push([
    btn(t("↩️ Сменить режим (новый / уже работаю)"), "P")
  ]);
  kb.push([
    languageButton()
  ]);
  return [
    lines.join("\n"),
    kb
  ];
}
// ---------- регистрация ----------
const FIELD_STEPS = [
  {
    key: "full_name",
    prompt: "ФИО полностью, как в паспорте:"
  },
  {
    key: "citizenship",
    prompt: "Гражданство в родительном падеже (например: Киргизии, Узбекистана, России):"
  },
  {
    key: "sex",
    prompt: "Пол: <b>М</b> или <b>Ж</b>:"
  },
  {
    key: "birth_date",
    prompt: "Дата рождения <b>ДД.ММ.ГГГГ</b>:"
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
    prompt: "Адрес учёта / временного пребывания в России:"
  }
];
function parseRuDate(text) {
  const m = text.trim().match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
async function startContract(chat, tgId, d, alsoStaff = false) {
  const existing = await getContract(d.id);
  if (existing?.status === "signed") {
    return send(chat, `✅ Договор уже <b>подписан</b> (${esc(existing.full_name || "")}).`, driverKb(alsoStaff));
  }
  if (existing?.status === "issued") {
    return send(chat, "📄 Договор на подписи у администрации.\n" + "Черновик уже у сотрудников. Вы получите <b>подписанный файл</b> в боте только после того, " + "как админ загрузит его обратно.", driverKb(alsoStaff));
  }
  const dates = defaultContractDates();
  await sb.from("imperia_contracts").upsert({
    driver_id: d.id,
    telegram_id: tgId,
    status: "requested",
    salary: EMPLOYER.salary,
    employer_name: "ООО «БЕКЕТ»",
    contract_start: dates.contract_start,
    contract_end: dates.contract_end,
    requested_at: new Date().toISOString()
  }, {
    onConflict: "driver_id"
  });
  await setDialog(tgId, "f0", {
    ...dates
  });
  await send(chat, "📄 <b>Трудовой договор</b>\n\n" + `Работодатель: <b>${esc(EMPLOYER.shortName)}</b>\n` + `Должность: ${esc(EMPLOYER.position)} · оклад <b>${EMPLOYER.salary.toLocaleString("ru-RU")} ₽</b> · срок <b>1 год</b>\n\n` + "Заполните свои данные. В бланке не останется чужих ФИО.\n\n" + t(FIELD_STEPS[0].prompt), {
    remove_keyboard: true
  });
}
async function finishContract(chat, tgId, d, payload, alsoStaff = false) {
  const dates = defaultContractDates();
  const fields = {
    full_name: String(payload.full_name || ""),
    citizenship: String(payload.citizenship || ""),
    sex: String(payload.sex || ""),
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
  await send(chat, t("⏳ Формирую договор (PDF и Word)…"));
  let files;
  try {
    files = await generateContractFiles(fields);
  } catch (e) {
    console.error("generateContractFiles:", e);
    return send(chat, `❌ Не удалось сформировать PDF: ${esc(String(e).slice(0, 200))}\nПопробуйте ещё раз или напишите диспетчеру.`, driverKb(alsoStaff));
  }
  const now = new Date().toISOString();
  await sb.from("imperia_contracts").upsert({
    driver_id: d.id,
    telegram_id: tgId,
    status: "issued",
    ...fields,
    salary: EMPLOYER.salary,
    employer_name: "ООО «БЕКЕТ»",
    issued_at: now
  }, {
    onConflict: "driver_id"
  });
  await clearDialog(tgId);
  const asBlobPart = (u)=>u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
  const staffIds = await listStaffTelegramIds(sb);
  for (const staffChat of staffIds){
    try {
      const pdf = new FormData();
      pdf.append("chat_id", String(staffChat));
      pdf.append("caption", `📄 <b>Договор на подпись</b>\n` + `${fields.full_name}\n` + `Водитель TG: <code>${tgId}</code>\n` + `Подпишите и загрузите файл: Админ → очереди «📄 К подписи» → «📤 Загрузить».`);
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
    } catch (e) {
      console.error("contract notify staff:", e);
    }
  }
  await send(chat, "✅ Анкета принята. Черновик договора <b>отправлен сотрудникам на подпись</b>.\n\n" + "Вам придёт <b>подписанный файл</b> в этот чат только после того, как админ загрузит его в бота.\n" + "Смена и VPN доступны и без подписи.", driverKb(alsoStaff));
}
// ---------- VPN ----------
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
  const { data: ledger, error: ledErr } = await sb.from("imperia_staff_bonus_ledger").insert({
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
    const { data: existing } = await sb.from("imperia_staff_bonus_ledger").select("id").eq("connect_fee_id", payout.connect_fee_id).eq("kind", "referral_credit").maybeSingle();
    ledgerId = existing?.id ? String(existing.id) : null;
    if (!ledgerId) return false;
  } else if (ledgerId) {
    const { data: st } = await sb.from("imperia_staff").select("bonus_balance").eq("id", payout.staff_id).maybeSingle();
    const nextBal = Number(st?.bonus_balance || 0) + amount;
    await sb.from("imperia_staff").update({
      bonus_balance: nextBal
    }).eq("id", payout.staff_id);
  }
  const paidAt = new Date().toISOString();
  await sb.from("imperia_referral_payouts").update({
    status: "paid",
    paid_at: paidAt,
    bonus_ledger_id: ledgerId
  }).eq("id", payout.id).eq("status", "pending");
  if (ledgerId) {
    await sb.from("imperia_connect_fees").update({
      bonus_ledger_id: ledgerId
    }).eq("id", payout.connect_fee_id);
  }
  return true;
}
/** Переводит pending-payouts водителя в paid, если баланс ≥ 0. */ async function settleReferralPayoutsForDriver(driverId, balance) {
  if (!(balance >= 0)) return {
    settled: 0
  };
  const { data: pending, error } = await sb.from("imperia_referral_payouts").select("id, staff_id, driver_id, application_id, connect_fee_id, amount, note").eq("driver_id", driverId).eq("status", "pending");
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
  const { data: pending, error } = await sb.from("imperia_referral_payouts").select("id, driver_id").eq("status", "pending").limit(200);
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
    const { data: stillPending } = await sb.from("imperia_referral_payouts").select("id").in("id", [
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
  const { data: already } = await sb.from("imperia_connect_fees").select("id, status, bonus_ledger_id").eq("driver_id", d.id).eq("status", "charged").maybeSingle();
  if (already?.id) {
    const { data: po } = await sb.from("imperia_referral_payouts").select("id, status").eq("connect_fee_id", already.id).maybeSingle();
    return {
      charged: true,
      bonus: po?.status === "paid" || !!already.bonus_ledger_id,
      bonusPending: po?.status === "pending",
      feeId: String(already.id)
    };
  }
  const idemRaw = `cf${String(app.id).replace(/-/g, "")}`;
  const idem = fleetIdempotencyToken(idemRaw);
  const { data: feeRow, error: insErr } = await sb.from("imperia_connect_fees").insert({
    driver_id: d.id,
    application_id: app.id,
    amount: CONNECT_FEE,
    status: "pending",
    fleet_idempotency_key: idem,
    referrer_staff_id: app.referrer_staff_id || null
  }).select("id").single();
  if (insErr || !feeRow) {
    const { data: race } = await sb.from("imperia_connect_fees").select("id, status, bonus_ledger_id").eq("driver_id", d.id).eq("status", "charged").maybeSingle();
    if (race?.id) {
      const { data: po } = await sb.from("imperia_referral_payouts").select("id, status").eq("connect_fee_id", race.id).maybeSingle();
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
    await chargeDriver(p, d, CONNECT_FEE, "Подключение к парку «Империя», 3000 ₽", idem);
  } catch (e) {
    const msg = String(e).slice(0, 500);
    await sb.from("imperia_connect_fees").update({
      status: "failed",
      error: msg
    }).eq("id", feeRow.id);
    return {
      ...empty,
      error: msg,
      feeId: String(feeRow.id)
    };
  }
  await sb.from("imperia_connect_fees").update({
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
      const { data: payout, error: poErr } = await sb.from("imperia_referral_payouts").insert({
        staff_id: app.referrer_staff_id,
        driver_id: d.id,
        application_id: app.id,
        connect_fee_id: feeRow.id,
        amount: CONNECT_FEE,
        status: "pending",
        note
      }).select("id").single();
      if (poErr && /duplicate|unique/i.test(poErr.message)) {
        const { data: existing } = await sb.from("imperia_referral_payouts").select("id, status").eq("connect_fee_id", feeRow.id).maybeSingle();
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
  return fleetIdempotencyToken(`s${shiftBillingDateKey(when)}${shiftId}`);
}
/**
 * Live «на линии»: статусы из Fleet → CRM, список free/busy/in_order.
 * Дешевле полного синка: только профиль + current_status + авто.
 */ async function refreshOnlineFromFleet(p) {
  const statusRows = [];
  const online = [];
  let offset = 0;
  let scanned = 0;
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
async function showOnShift(chat, msgId, parkId, page, prefix = "") {
  const [text, kb] = await staffOnShiftPage(sb, parkId, page);
  return edit(chat, msgId, prefix ? `${prefix}\n\n${text}` : text, kb);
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
  const desc = `Разовое списание ${parkPercent}% (бот «Империя»), ${amount.toFixed(2)} ₽`;
  const batch = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  let ok = 0;
  let fail = 0;
  const errors = [];
  for (const d of drivers){
    const idem = `imb${batch}${String(d.id).replace(/-/g, "").slice(0, 16)}`.slice(0, 32);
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
/** Один проход 10.12.2026 08:00 МСК, только парк «Империя». */ const MORNING_FLAT_JOB = "2026-12-10-3pct-1500";
const MORNING_FLAT_DATE = "2026-12-10";
const MORNING_FLAT_AMOUNT = 1500;
function moscowClock(d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(d);
  const get = (type)=>parts.find((part)=>part.type === type)?.value || "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")),
    minute: Number(get("minute"))
  };
}
/** До 10.12 08:00 МСК и после 10:00 МСК этого дня списаний нет. */ function morningFlatWindow(d = new Date()) {
  const clock = moscowClock(d);
  if (clock.date < MORNING_FLAT_DATE || clock.date === MORNING_FLAT_DATE && clock.hour < 8) return "before";
  if (clock.date > MORNING_FLAT_DATE || clock.date === MORNING_FLAT_DATE && clock.hour >= 10) return "closed";
  return "open";
}
async function storeMorningFlatSecret() {
  const secret = envTrim("IMPERIA_WEBHOOK_SECRET");
  if (secret.length < 8) return false;
  const { error } = await sb.rpc("imperia_put_setting", {
    p_key: "imperia_morning_flat_secret",
    p_value: secret
  });
  if (error) throw new Error("put setting failed");
  return true;
}
function flatDriverName(d) {
  return [
    d.last_name,
    d.first_name,
    d.middle_name
  ].filter(Boolean).join(" ") || "Водитель";
}
async function processMorningFlat(p) {
  if (!/импери/i.test(p.name || "")) return {
    skipped: "park"
  };
  const window = morningFlatWindow();
  if (window === "before") {
    const clock = moscowClock();
    return {
      skipped: "before",
      date: clock.date,
      hour: clock.hour,
      minute: clock.minute
    };
  }
  if (window === "closed") {
    await sb.rpc("imperia_unschedule_morning_flat");
    return {
      skipped: "window_closed"
    };
  }
  const rules = await listWorkRules(p);
  const shiftRuleIds = new Set();
  const shiftRuleNames = [];
  for (const rule of rules){
    const name = String(rule.name || "");
    const percent = parseWorkRulePercent(name);
    if ((percent === 6 || percent === 8) && /смена/i.test(name) && rule.id) {
      shiftRuleIds.add(String(rule.id));
      shiftRuleNames.push(name);
    }
  }
  const offRule = await resolveWorkRuleByPercent(p, SHIFT_OFF_PARK_PERCENT, {
    preferShift: false
  });
  const ruleNameById = new Map(rules.filter((rule)=>rule.id).map((rule)=>[
      String(rule.id),
      String(rule.name || "")
    ]));
  await sb.from("imperia_flat_charge_jobs").upsert({
    job_key: MORNING_FLAT_JOB
  }, {
    onConflict: "job_key",
    ignoreDuplicates: true
  });
  const { data: job } = await sb.from("imperia_flat_charge_jobs").select("finished_at").eq("job_key", MORNING_FLAT_JOB).maybeSingle();
  if (job?.finished_at) return {
    skipped: "finished"
  };
  const drivers = [];
  for(let from = 0;; from += SB_ROW_PAGE){
    const { data, error } = await sb.from("drivers").select("id, first_name, last_name, middle_name, phone, work_status, balance, park_percent, work_rule_id").eq("park_id", p.id).order("id").range(from, from + SB_ROW_PAGE - 1);
    if (error) throw new Error(error.message);
    drivers.push(...data || []);
    if (!data || data.length < SB_ROW_PAGE) break;
  }
  const desc = "Списание 1500 ₽ · условие 3% · 10.12.2026";
  for (const d of drivers){
    const name = flatDriverName(d);
    const fromPercent = d.park_percent == null ? null : Number(d.park_percent);
    const { data: claimRows, error: claimErr } = await sb.rpc("imperia_flat_claim", {
      p_job: MORNING_FLAT_JOB,
      p_driver: d.id,
      p_name: name,
      p_phone: d.phone,
      p_from_percent: fromPercent
    });
    if (claimErr) throw new Error(claimErr.message);
    const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows;
    if (!claim?.claimed || claim.charge_ok || claim.skip_reason) continue;
    const ruleIsShift = !!d.work_rule_id && shiftRuleIds.has(String(d.work_rule_id));
    const onShiftRule = ruleIsShift || (fromPercent === 6 || fromPercent === 8) && !d.work_rule_id;
    let percentFine = Boolean(claim.percent_ok);
    let chargeFine = false;
    let switched = false;
    let skip = "";
    let err = "";
    if (d.work_status === "fired") {
      skip = "уволен";
    } else if (!percentFine && onShiftRule) {
      try {
        await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, {
          preferShift: false,
          rule: offRule
        });
        percentFine = true;
        switched = true;
      } catch (e) {
        err = e instanceof Error ? e.message : String(e);
      }
    } else if (!percentFine && fromPercent === SHIFT_OFF_PARK_PERCENT) {
      percentFine = true;
    } else if (!percentFine) {
      const ruleName = d.work_rule_id ? ruleNameById.get(String(d.work_rule_id)) : "";
      skip = fromPercent === 6 || fromPercent === 8 ? `остался на ${fromPercent}%${ruleName ? ` (${ruleName})` : ""}` : `условие ${fromPercent ?? "без %"}`;
    }
    if (!skip && percentFine) {
      try {
        const idem = `f20261210${d.id.replace(/-/g, "")}`;
        await chargeDriver(p, {
          id: d.id,
          balance: Number(d.balance ?? 0)
        }, MORNING_FLAT_AMOUNT, desc, idem);
        chargeFine = true;
      } catch (e) {
        err = e instanceof Error ? e.message : String(e);
      }
    }
    const patch = {
      percent_ok: percentFine,
      charge_ok: chargeFine,
      skip_reason: skip || null,
      error: err ? err.slice(0, 300) : null,
      claimed_at: null
    };
    if (switched) patch.switched = true;
    const { error: logWriteErr } = await sb.from("imperia_flat_charge_log").update(patch).eq("job_key", MORNING_FLAT_JOB).eq("driver_id", d.id);
    if (logWriteErr) throw new Error(logWriteErr.message);
    if (chargeFine) {
      await sb.from("drivers").update({
        balance: Number(d.balance ?? 0) - MORNING_FLAT_AMOUNT
      }).eq("id", d.id).eq("park_id", p.id);
    }
  }
  const { data: logRows, error: logErr } = await sb.from("imperia_flat_charge_log").select("driver_id, driver_name, phone, from_percent, switched, percent_ok, charge_ok, skip_reason, error").eq("job_key", MORNING_FLAT_JOB);
  if (logErr) throw new Error(logErr.message);
  const rows = logRows || [];
  const byId = new Map(rows.map((row)=>[
      String(row.driver_id),
      row
    ]));
  const switchedCount = rows.filter((row)=>row.switched && row.percent_ok).length;
  const charged = rows.filter((row)=>row.charge_ok).length;
  const notCharged = rows.filter((row)=>!row.charge_ok).map((row)=>({
      name: row.driver_name,
      phone: row.phone,
      from_percent: row.from_percent,
      reason: row.skip_reason || row.error || "не списано"
    }));
  const report = {
    park: p.name,
    shift_rules: shiftRuleNames,
    switched: switchedCount,
    charged,
    sum: charged * MORNING_FLAT_AMOUNT,
    not_charged: notCharged
  };
  const pending = drivers.filter((d)=>{
    const row = byId.get(d.id);
    return !row?.charge_ok && !row?.skip_reason;
  }).length;
  const clock = moscowClock();
  const lastChance = clock.hour > 8 || clock.minute >= 55;
  const done = pending === 0 || lastChance;
  await sb.from("imperia_flat_charge_jobs").update({
    report,
    finished_at: done ? new Date().toISOString() : null
  }).eq("job_key", MORNING_FLAT_JOB);
  if (done) await sb.rpc("imperia_unschedule_morning_flat");
  return {
    switched: switchedCount,
    charged,
    sum: charged * MORNING_FLAT_AMOUNT,
    not_charged: notCharged.length,
    finished: done
  };
}
/** До конца 10.12.2026 МСК: если у рабочего водителя «Империи» снова 6% или 8%, вернуть 3%. Без списаний. */ async function processKeepFlat3(p) {
  if (!/импери/i.test(p.name || "")) return {
    skipped: "park"
  };
  const clock = moscowClock();
  if (clock.date !== MORNING_FLAT_DATE) {
    await sb.rpc("imperia_unschedule_keep_flat_3");
    return {
      skipped: "date",
      date: clock.date
    };
  }
  const rules = await listWorkRules(p);
  const highIds = new Set();
  for (const rule of rules){
    const percent = parseWorkRulePercent(String(rule.name || ""));
    if ((percent === 6 || percent === 8) && rule.id) highIds.add(String(rule.id));
  }
  const offRule = await resolveWorkRuleByPercent(p, SHIFT_OFF_PARK_PERCENT, {
    preferShift: false
  });
  const fleetRule = new Map();
  let offset = 0;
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
      fleetRule.set(String(dp.id), dp.work_rule_id ? String(dp.work_rule_id) : null);
    }
    offset += page.length;
    const total = Number(resp.total ?? 0);
    if (!page.length || offset >= total) break;
  }
  const drivers = [];
  for(let from = 0;; from += SB_ROW_PAGE){
    const { data, error } = await sb.from("drivers").select("id, first_name, last_name, middle_name, phone, work_status, balance, park_percent, work_rule_id").eq("park_id", p.id).order("id").range(from, from + SB_ROW_PAGE - 1);
    if (error) throw new Error(error.message);
    drivers.push(...data || []);
    if (!data || data.length < SB_ROW_PAGE) break;
  }
  const switched = [];
  const errors = [];
  for (const d of drivers){
    if (d.work_status === "fired") continue;
    const fromPercent = d.park_percent == null ? null : Number(d.park_percent);
    const liveRule = fleetRule.get(d.id) ?? (d.work_rule_id ? String(d.work_rule_id) : null);
    const high = fromPercent === 6 || fromPercent === 8 || !!liveRule && highIds.has(liveRule);
    if (!high) continue;
    const name = flatDriverName(d);
    try {
      await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, {
        preferShift: false,
        rule: offRule
      });
      switched.push({
        name,
        phone: d.phone,
        from_percent: fromPercent
      });
    } catch (e) {
      errors.push({
        name,
        phone: d.phone,
        error: (e instanceof Error ? e.message : String(e)).slice(0, 180)
      });
    }
  }
  const { data: left } = await sb.from("drivers").select("last_name, first_name, phone, park_percent, current_status").eq("park_id", p.id).neq("work_status", "fired").in("park_percent", [
    6,
    8
  ]);
  return {
    switched,
    errors,
    on_shift: (left || []).map((row)=>({
        name: [
          row.last_name,
          row.first_name
        ].filter(Boolean).join(" "),
        phone: row.phone,
        percent: row.park_percent,
        fleet: row.current_status
      }))
  };
}
/** Показать подтверждение оплаты VPN (без списания). */ async function askVpnPaymentConfirm(chat, p, d, _link) {
  const vpn = await getVpn(d.id);
  if (vpn?.status === "active" && vpn.access_uri) {
    return sendVpnKey(chat, vpn.access_uri);
  }
  d = await refresh(p, d);
  if (d.balance < VPN_PRICE) {
    return send(chat, t("❌ Недостаточно средств для VPN: нужно {0}, на балансе {1}.", money(VPN_PRICE), money(d.balance)), driverKb(false));
  }
  return send(chat, t("🔐 <b>Подтверждение платежа VPN</b>\n\nС баланса Яндекс Про будет списано <b>{0}</b> за первый месяц.\nНа балансе сейчас: <b>{1}</b>\nПосле списания: <b>{2}</b>\n\nДалее — автопродление раз в ~30 дней. При нехватке средств доступ отключится.\n\nПодтверждаете оплату?", money(VPN_PRICE), money(d.balance), money(d.balance - VPN_PRICE)), {
    inline_keyboard: [
      [
        btn(t("✅ Оплатить {0}", money(VPN_PRICE)), "VOK"),
        btn(t("❌ Отмена"), "R")
      ]
    ]
  });
}
/** После подтверждения: создать ключ, списать, отправить чек и ключ. */ async function issueVpn(chat, tgId, p, d, _link) {
  let vpn = await getVpn(d.id);
  if (vpn?.status === "active" && vpn.access_uri) {
    return sendVpnKey(chat, vpn.access_uri);
  }
  d = await refresh(p, d);
  if (d.balance < VPN_PRICE) {
    return send(chat, t("❌ Недостаточно средств для VPN: нужно {0}, на балансе {1}.", money(VPN_PRICE), money(d.balance)), driverKb(false));
  }
  await send(chat, t("⏳ Выдаю VPN-ключ и списываю первый месяц…"));
  let creds;
  try {
    creds = await vpnIssuer.createUser({
      driverId: d.id,
      telegramId: tgId,
      displayName: fullName(d)
    });
  } catch (e) {
    console.error("vpn create:", e);
    return send(chat, t("❌ Не удалось создать VPN-ключ. Попробуйте позже или обратитесь к диспетчеру."), driverKb(false));
  }
  const { data: row, error } = await sb.from("imperia_vpn").upsert({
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
    return send(chat, t("❌ Ошибка записи VPN. Попробуйте позже."), driverKb(false));
  }
  const now = new Date();
  try {
    await chargeDriver(p, d, VPN_PRICE, `VPN «Империя» (бот), ${fmt(now.toISOString())}`, row.id);
  } catch (e) {
    console.error("vpn charge:", e);
    try {
      await vpnIssuer.disableUser(creds.providerUserId);
    } catch  {}
    await sb.from("imperia_vpn").update({
      status: "disabled",
      disabled_reason: "списание не прошло"
    }).eq("id", row.id);
    return send(chat, t("❌ Не удалось списать оплату VPN. Ключ не активирован."), driverKb(false));
  }
  const next = new Date(now.getTime() + 30 * 86400_000);
  const balAfter = d.balance - VPN_PRICE;
  await sb.from("imperia_vpn").update({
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
  await send(chat, t("💳 <b>Платёж подтверждён</b>") + "\n\n" + t("Услуга: VPN «Империя» (1 месяц)") + "\n" + t("Списано: <b>{0}</b>", money(VPN_PRICE)) + "\n" + t("Баланс после оплаты: <b>{0}</b>", money(balAfter)) + "\n" + t("Следующее списание: {0}", fmt(next.toISOString())), driverKb(false));
  await send(chat, `✅ VPN подключён.` + stubNote);
  await sendVpnKey(chat, creds.accessUri);
}
async function sendVpnKey(chat, uri) {
  await send(chat, t("🔐 <b>Ваш ключ (Hiddify / VLESS)</b>\n\nИмпортируйте в Happ, v2rayNG, Hiddify или похожий клиент:") + "\n\n" + `<code>${esc(uri)}</code>`);
}
async function processVpnBilling(p) {
  const now = new Date().toISOString();
  const { data: due } = await sb.from("imperia_vpn").select("*").eq("status", "active").lte("next_charge_at", now).limit(50);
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
      await sb.from("imperia_vpn").update({
        status: "disabled",
        disabled_reason: `недостаточно средств на балансе (${money(d.balance)}), нужно ${money(price)}`
      }).eq("id", row.id);
      if (row.telegram_id) {
        const tgId = Number(row.telegram_id);
        await withDriverLanguage(tgId, async ()=>{
          await send(tgId, t("🔐 VPN отключён: на балансе {0}, нужно {1} для продления.", money(d.balance), money(price)));
        });
      }
      continue;
    }
    const vpnDay = String(row.next_charge_at || now).slice(0, 10);
    const idem = fleetIdempotencyToken(`v${vpnDay}${row.id}`);
    try {
      await chargeDriver(p, d, price, `VPN «Империя» (ежемесячно), ${fmt(now)}`, idem);
    } catch (e) {
      console.error("vpn rebill:", e);
      try {
        if (row.provider_user_id) await vpnIssuer.disableUser(row.provider_user_id);
      } catch  {}
      await sb.from("imperia_vpn").update({
        status: "disabled",
        disabled_reason: "ошибка списания"
      }).eq("id", row.id);
      continue;
    }
    const next = new Date(Date.now() + 30 * 86400_000).toISOString();
    await sb.from("imperia_vpn").update({
      last_charged_at: now,
      next_charge_at: next
    }).eq("id", row.id);
    await sb.from("drivers").update({
      balance: d.balance - price
    }).eq("id", d.id);
  }
}
// ---------- обработка ----------
async function askPhone(chat) {
  await send(chat, t("👋 <b>Бот парка «Империя»</b>\n\nСотрудник: нажмите <b>📱 Поделиться номером</b> — если номер в списке, откроется кабинет.\nВодитель: выберите режим кнопками ниже."), PHONE_KB());
  const [text, kb] = pathChoiceText("Водитель");
  await send(chat, text, {
    inline_keyboard: kb
  });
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
    } : {}
  });
  const refHint = keep.referral_code_used ? "\n" + t("🎁 Приглашение: код <code>{0}</code>", esc(keep.referral_code_used)) + "\n" : "";
  await send(chat, t("🆕 <b>Новый водитель</b>\n\nЗаполните анкету → заявка уйдёт сотрудникам парка.\nВ парк добавим <b>только после подтверждения</b> админом или сотрудником.\nПосле добавления спишется <b>3000 ₽</b> — плата за подключение.") + refHint + "\n" + t("Введите <b>ФИО</b> как в водительском удостоверении (Фамилия Имя Отчество):"), {
    remove_keyboard: true
  });
}
async function askCity(chat) {
  await send(chat, t("Выберите <b>город</b> работы."), {
    inline_keyboard: [
      [
        btn(t("🏙 Санкт-Петербург"), "NCY|spb")
      ],
      [
        btn(t("🏙 Москва"), "NCY|msk")
      ],
      [
        btn(t("Другой город → СПб"), "NCY|other")
      ]
    ]
  });
}
/** Город при «Включить смену»: СПб/другой → 6%, Москва → 8% (после оплаты). */ function shiftCityKeyboard() {
  return [
    [
      btn(t("🏙 Санкт-Петербург"), "SCY|spb")
    ],
    [
      btn(t("🏙 Москва"), "SCY|msk")
    ],
    [
      btn(t("Другой город → СПб"), "SCY|other")
    ],
    [
      btn(t("⬅️ Назад"), "R")
    ]
  ];
}
async function askShiftCity(chat, msgId) {
  const text = t("🛒 <b>Включить смену</b>\n\nВыберите <b>город</b> работы.\nЕсли вы в другом городе — выбирайте Санкт-Петербург.");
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
  const smsHint = smsAuthDisabled() ? t("SMS-подтверждение временно отключено — после номера откроется кабинет.") : t("На этот номер придёт SMS с кодом подтверждения.");
  await send(chat, t("✅ <b>Уже работаю</b>") + "\n\n" + t("Введите <b>номер телефона из Яндекс Про</b> текстом (+7… / 8…).") + "\n" + t("Telegram может быть на другом номере — это нормально.") + "\n" + smsHint, {
    remove_keyboard: true
  });
}
async function finishParkAddAndOpenCabinet(chat, tgId, p, driverId, phone) {
  const fleetPhone = toFleetPhone(phone) || phone;
  await sb.from("imperia_telegram").upsert({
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
  const link = {
    telegram_id: tgId,
    driver_id: driverId,
    phone: fleetPhone,
    is_existing: false,
    path: "new"
  };
  await withDriverLanguage(tgId, async ()=>{
    await send(chat, t("✅ <b>Вы в парке «Империя»</b>. Можно включать смену."), driverKb(!!staffMember));
    const [text, kb] = await cabinet(p, await refresh(p, d), link);
    await send(chat, text, {
      inline_keyboard: kb
    });
  });
}
async function askYandexPhone(chat) {
  const smsHint = smsAuthDisabled() ? t("SMS-подтверждение временно отключено.") : t("На этот номер придёт SMS с кодом подтверждения.");
  await send(chat, t("Введите <b>номер телефона из Яндекс Про</b> текстом (+7… / 8…).") + "\n" + t("Если Telegram на другом номере — это нормально.") + "\n" + smsHint, {
    remove_keyboard: true
  });
}
async function addPendingImperiaApplication(app) {
  const p = await park();
  if (!p || !/импери/i.test(p.name || "")) throw new Error("no park");
  const appId = String(app.id || "");
  const phone = String(app.yandex_phone || "");
  const address = normalizeFleetAddress(app.id_doc_address ? String(app.id_doc_address) : "");
  if (!appId || !phone || !address) throw new Error("Нужен адрес регистрации или пребывания");
  const crm = await findInParkByPhone(sb, phone);
  let fleetId = "";
  const listed = await fleet(p, "/v1/parks/driver-profiles/list", {
    query: {
      park: {
        id: p.fleet_park_id
      },
      text: phone
    },
    fields: {
      driver_profile: [
        "id",
        "phones",
        "first_name",
        "last_name",
        "work_status"
      ]
    },
    limit: 20
  });
  const want = phone.replace(/\D/g, "").slice(-10);
  for (const item of listed.driver_profiles || []){
    const dp = item.driver_profile || {};
    const phones = Array.isArray(dp.phones) ? dp.phones : [];
    if (phones.some((ph)=>String(ph).replace(/\D/g, "").slice(-10) === want) && dp.id) {
      fleetId = String(dp.id);
      break;
    }
  }
  if (crm?.id || fleetId) return "already";
  const city = app.city === "msk" || app.city === "other" || app.city === "spb" ? app.city : "spb";
  const payloadInn = app.payload && typeof app.payload === "object" ? app.payload.inn : "";
  const inn = normalizePersonInn(payloadInn ? String(payloadInn) : "");
  const { driverId } = await createDriverInPark(sb, p, {
    phone,
    fullName: String(app.full_name),
    licenseNumber: String(app.license_number),
    licenseCountry: String(app.license_country || "kgz"),
    licenseIssue: String(app.license_issue).slice(0, 10),
    licenseExpiry: String(app.license_expiry).slice(0, 10),
    telegramId: Number(app.telegram_id),
    employmentType: app.employment_type,
    selfemployedPhone: app.selfemployed_phone ? String(app.selfemployed_phone) : undefined,
    taxSystem: app.tax_system,
    inn: inn || undefined,
    idDocAddress: address,
    valueAddedTax: typeof app.value_added_tax === "boolean" ? app.value_added_tax : undefined,
    city,
    parkPercent: NEW_DRIVER_PARK_PERCENT,
    carBrand: app.car_brand ? String(app.car_brand) : undefined,
    carModel: app.car_model ? String(app.car_model) : undefined,
    carClass: app.car_class ? String(app.car_class) : undefined,
    carClassSource: app.car_class ? "catalog" : undefined
  });
  await sb.from("imperia_park_applications").update({
    status: "approved",
    driver_id: driverId,
    reviewed_at: new Date().toISOString()
  }).eq("id", appId).eq("status", "pending");
  await finishParkAddAndOpenCabinet(Number(app.telegram_id), Number(app.telegram_id), p, driverId, phone);
  const { data: dRow } = await sb.from("drivers").select("*").eq("id", driverId).maybeSingle();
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
      try {
        await withDriverLanguage(Number(app.telegram_id), async ()=>{
          await send(Number(app.telegram_id), t("💳 С баланса списано <b>{0} ₽</b> — плата за подключение к парку «Империя».", CONNECT_FEE));
        });
      } catch  {}
    }
  }
  try {
    const ids = await listStaffTelegramIds(sb);
    for (const staffId of ids){
      await send(staffId, `✅ <b>${esc(String(app.full_name || ""))}</b> добавлен в парк после адреса. Реферал сохранён.`);
    }
  } catch  {}
  return "added";
}
async function askOtpCode(chat, phone, purpose) {
  const masked = phone.length >= 4 ? `***${phone.slice(-4)}` : phone;
  await send(chat, t("📨 На номер <b>{0}</b> отправили SMS с <b>4-значным</b> кодом.\nВведите код из сообщения:", esc(masked)), otpResendKb(purpose));
}
async function askEmploymentType(chat) {
  await send(chat, t("Выберите <b>тип занятости</b> (как в Яндекс Диспетчерской):") + "\n\n" + t("• <b>Штатный</b> — нет ИП и нет самозанятости (обычный водитель парка)") + "\n" + t("• <b>Самозанятый</b> — стоит на учёте «Мой налог»") + "\n" + t("• <b>ИП</b> — индивидуальный предприниматель"), {
    inline_keyboard: [
      [
        btn(t("👔 Штатный (без ИП/СМЗ)"), "NET|park_employee")
      ],
      [
        btn(t("🧾 Самозанятый"), "NET|selfemployed")
      ],
      [
        btn(t("🏢 ИП"), "NET|individual_entrepreneur")
      ]
    ]
  });
}
/** После ручного ввода телефона Яндекс Про — шлём SMS-код, не шарим контакт TG.
 *  Временно: SMS_AUTH_DISABLED=1 → сразу в кабинет/анкету без OTP. */ async function handleYandexPhoneInput(chat, tgId, rawPhone, existingPath, staffByPhone, p) {
  if (!p) return send(chat, t("Парк «Империя» не настроен."));
  const phone = toFleetPhone(rawPhone);
  if (!phone) {
    return send(chat, t("Не понял номер. Введите ещё раз, например <code>+79991234567</code>."));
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
  if (!p) return send(chat, t("Парк «Империя» не настроен."));
  if (existingPath) {
    const existing = await findInParkByPhone(sb, phone);
    if (existing) {
      const d = {
        ...existing,
        balance: Number(existing.balance)
      };
      await sb.from("imperia_telegram").upsert({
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
    return send(chat, `😔 Номер <b>${esc(phone)}</b> не найден в парке «Империя».\n` + "Проверьте номер в Яндекс Про или /start → «🆕 Новый водитель».");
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
    await sb.from("imperia_telegram").upsert({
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
    btn(t("↩️ К буквам"), "NCBR")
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
    btn(t("↩️ К маркам"), "NCBR")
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
async function openStaffHome(chat, staff, alsoDriver) {
  const p = await park();
  if (!p) return send(chat, "Парк «Империя» не настроен.", staffKeyboard(alsoDriver));
  const [text, kb] = await staffHome(sb, p.id, staff);
  await send(chat, "🛠 Кабинет сотрудника 👇", staffKeyboard(alsoDriver));
  await send(chat, text, {
    inline_keyboard: kb
  });
}
const dispatchPark = "imperia";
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
    const link = ()=>sb.from("imperia_telegram").select("driver_id").eq("telegram_id", chat).maybeSingle();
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
  const link = p ? (await sb.from("imperia_telegram").select("driver_id").eq("telegram_id", chat).maybeSingle()).data : null;
  const driverId = link?.driver_id || "";
  const driver = driverId && p ? (await sb.from("drivers").select("car_class, car_class_source, balance").eq("id", driverId).eq("park_id", p.id).maybeSingle()).data : null;
  const shift = driverId && p ? (await sb.from("shifts").select("price,status,ended_at").eq("driver_id", driverId).eq("park_id", p.id).eq("status", "active").maybeSingle()).data : null;
  const ended = !shift && driverId && p ? (await sb.from("shifts").select("ended_at,price,status").eq("driver_id", driverId).eq("park_id", p.id).eq("status", "ended").order("ended_at", { ascending: false }).limit(1).maybeSingle()).data : null;
  const car = driverId && p ? await driverBoundCar(p, driverId) : null;
  const carClass = driver?.car_class || "";
  const priceRow = carClass ? (await sb.from("imperia_shift_class_prices").select("price").eq("car_class", carClass).maybeSingle()).data : null;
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
  if ("" && driverId) {
    const { data } = await sb.from("").select("status, amount").eq("inviter_driver_id", driverId).limit(200);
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
  const table = "imperia_staff_approvals";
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
      const found = await sb.from("imperia_messages").select("id").eq("driver_telegram_id", chat).eq("driver_tg_message_id", tgId).eq("direction", "in").order("created_at", { ascending: false }).limit(1).maybeSingle();
      messageId = found.data?.id ? String(found.data.id) : "";
    }
    if (!messageId && event) messageId = String(event);
    if (!messageId) return null;
    const { data } = await sb.from("imperia_staff_approvals").select("id, body_preview, message_id").eq("message_id", messageId).eq("status", "pending").maybeSingle();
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
  if (!pilot) await logDispatch(chat, body, "in", Number(event), claim.id);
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
            const prevPhotos = await sb.from("imperia_messages").select("id, body").eq("driver_telegram_id", chat).eq("direction", "in").order("created_at", { ascending: false }).limit(8);
            const rows = prevPhotos.data || [];
            const previousBodies = rows.slice(1).map((r)=>r.body);
            if (photoBurstSkip(previousBodies, body)) return finish("photo_burst");
          } catch {}
        }
        try {
          const latest = await sb.from("imperia_messages").select("driver_tg_message_id").eq("driver_telegram_id", chat).eq("direction", "in").order("created_at", { ascending: false }).limit(1).maybeSingle();
          const latestTg = Number(latest.data?.driver_tg_message_id);
          const eventTg = Number(event);
          if (Number.isSafeInteger(latestTg) && Number.isSafeInteger(eventTg) && latestTg > eventTg) return finish("coalesced", { model: "coalesced" });
        } catch {}
        let history = [];
        try {
          const prev = await sb.from("imperia_messages").select("body,direction").eq("driver_telegram_id", chat).order("created_at", { ascending: false }).limit(10);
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
            const lastOut = await sb.from("imperia_messages").select("body, created_at").eq("driver_telegram_id", chat).eq("direction", "out").order("created_at", { ascending: false }).limit(1).maybeSingle();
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

    if (!pilot) {
      await logDispatch(chat, text, "out", mid, claim.id);
      await copyDispatch(chat, text, undefined, "out");
    }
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
function dispatchPrompt() {
  const prompts = {
    ru: "Напишите вопрос одним сообщением от 2 до 2000 символов. Отмена — /cancel.",
    uz: "Savolingizni bitta xabarda yozing (2–2000 belgi). Bekor qilish — /cancel.",
    tg: "Саволро дар як паём нависед (2–2000 аломат). Бекор кардан — /cancel.",
    ky: "Сурооңузду бир билдирүү менен жазыңыз (2–2000 белги). Жокко чыгаруу — /cancel."
  };
  return prompts[currentLanguage() ?? "ru"];
}
function inDispatch(step) {
  return step === "dispatch_compose" || !!step?.startsWith("dispatch_compose|");
}
async function beginDispatch(chat) {
  if (await dispatchMode() !== "live") {
    return dispatchTelegram(chat, "Диспетчер временно недоступен.");
  }
  const state = await getDialog(chat);
  if (state && /^(staff_|.*otp|new_|exist_)/.test(state.step)) {
    return dispatchTelegram(chat, "Завершите текущий шаг или напишите /dispatch и вопрос одним сообщением.");
  }
  if (state && !inDispatch(state.step)) {
    // Preserve the original payload in place. Never copy it into a message.
    const { data, error } = await sb.from("imperia_dialog").update({
      step: "dispatch_compose|" + state.step
    }).eq("telegram_id", chat).eq("step", state.step).select("step").maybeSingle();
    if (error || !data) return dispatchTelegram(chat, "Шаг изменился. Нажмите кнопку ещё раз.");
  } else if (!state) {
    const { error } = await sb.from("imperia_dialog").insert({
      telegram_id: chat,
      step: "dispatch_compose",
      payload: {},
      updated_at: new Date().toISOString()
    });
    if (error) return dispatchTelegram(chat, "Не удалось открыть чат. Напишите /dispatch и вопрос одним сообщением.");
  }
  return dispatchTelegram(chat, dispatchPrompt());
}
async function endDispatch(chat) {
  const state = await getDialog(chat);
  if (!inDispatch(state?.step)) return;
  if (state?.step.startsWith("dispatch_compose|")) {
    await sb.from("imperia_dialog").update({
      step: state.step.slice("dispatch_compose|".length)
    }).eq("telegram_id", chat).eq("step", state.step);
    return;
  }
  await sb.from("imperia_dialog").delete().eq("telegram_id", chat).eq("step", "dispatch_compose");
}
function staffEsc(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
async function staffDriverWho(chat) {
  const link = (await sb.from("imperia_telegram").select("driver_id, phone").eq("telegram_id", chat).maybeSingle()).data;
  const driverId = link?.driver_id ? String(link.driver_id) : "";
  let name = "";
  let phone = link?.phone ? String(link.phone) : "";
  if (driverId) {
    const d = (await sb.from("drivers").select("last_name, first_name, middle_name, phone").eq("id", driverId).maybeSingle()).data;
    name = [d?.last_name, d?.first_name, d?.middle_name].filter(Boolean).join(" ");
    if (d?.phone) phone = String(d.phone);
  }
  const label = phone ? (name || "Водитель") + " · " + phone : (name || "Водитель");
  return { driverId, label };
}
function staffMessageKb(driverId) {
  const kb = [];
  if (driverId) kb.push([{ text: "🚕 Водитель", callback_data: "SDI|" + driverId }]);
  kb.push([{ text: "💬 Переписка", callback_data: "SMG|0" }]);
  return { inline_keyboard: kb };
}
function staffInboundCard(who, body) {
  return ["💬 <b>Сообщение от водителя</b>", staffEsc(who.label), "", staffEsc(body)].join("\n");
}
function staffOutboundCard(who, body) {
  return ["💬 <b>Сообщение от диспетчера</b>", staffEsc(who.label), "Отправил: agent", "", staffEsc(body)].join("\n");
}
async function staffDispatchPage() {
  const { data } = await sb.from("imperia_messages").select("direction, body, driver_telegram_id, driver_id, created_at").order("created_at", { ascending: false }).limit(8);
  const lines = ["💬 <b>Переписка</b>", ""];
  for (const row of data || []) {
    const who = row.driver_id ? await staffDriverWho(Number(row.driver_telegram_id)) : { label: "TG " + row.driver_telegram_id };
    const side = row.direction === "in" ? "водитель" : "диспетчер";
    lines.push("<b>" + side + "</b> · " + staffEsc(who.label));
    lines.push(staffEsc(String(row.body || "").replace(/\s+/g, " ").slice(0, 180)));
    lines.push("");
  }
  if (!(data || []).length) lines.push("Пока пусто.");
  return lines.join("\n");
}
async function copyDispatch(chat, text, sender, kind) {
  const who = await staffDriverWho(chat);
  const card = kind === "out" ? staffOutboundCard(who, text) : staffInboundCard(who, text);
  for (const id of new Set(await listStaffTelegramIds(sb))){
    if (id === chat || id === sender) continue;
    const r = await tg("sendMessage", {
      chat_id: id,
      text: card,
      parse_mode: "HTML",
      reply_markup: staffMessageKb(who.driverId)
    }).catch(()=>null);
    if (!r?.ok) console.warn("dispatch staff copy unconfirmed");
  }
}
async function logDispatch(chat, body, direction, mid, id, staff) {
  const contact = direction === "in" ? (await sb.from("imperia_telegram").select("driver_id").eq("telegram_id", chat).maybeSingle()).data : null;
  const { error } = await sb.from("imperia_messages").insert({
    ...contact?.driver_id ? {
      driver_id: contact.driver_id
    } : {},
    thread_key: "tg:" + chat,
    direction,
    body,
    driver_telegram_id: chat,
    driver_tg_message_id: mid,
    ...direction === "in" ? {
      id
    } : {
      reply_to_id: id,
      staff_telegram_id: staff ?? null
    }
  });
  if (error) console.warn("dispatch history write failed");
}
async function dispatchCommand(msg, chat) {
  if (!Number.isSafeInteger(chat) || chat <= 0 || msg.from?.id !== chat || msg.from?.is_bot || !Number.isSafeInteger(msg.message_id)) return false;
  const raw = String(msg.text || "").trim();
  const answer = raw.match(/^\/dispatch_reply\s+([0-9a-f-]{36})\s+([\s\S]{1,3000})$/i);
  if (answer) {
    const { data: staff } = await sb.from("imperia_staff").select("telegram_id").eq("active", true).eq("telegram_id", chat).maybeSingle();
    if (!staff) return true;
    const inbox = ()=>sb.from("imperia_dispatch_inbox");
    const { data } = await inbox().update({
      status: "sending"
    }).eq("id", answer[1]).in("status", [
      "pending",
      "review"
    ]).select("chat_id").maybeSingle();
    if (!data) {
      await dispatchTelegram(chat, "Нет открытого обращения с этим номером.");
      return true;
    }
    const mid = await dispatchTelegram(Number(data.chat_id), answer[2]);
    await inbox().update({
      status: mid ? "sent" : "unconfirmed"
    }).eq("id", answer[1]);
    if (mid) {
      const target = Number(data.chat_id);
      await logDispatch(target, answer[2], "out", mid, answer[1], chat);
      await copyDispatch(target, answer[2], chat, "out");
    }
    await dispatchTelegram(chat, mid ? "Ответ отправлен." : "Доставка не подтверждена. Проверьте вручную.");
    return true;
  }
  const direct = /^\/dispatch(?:\s|$)/i.test(raw);
  if (canonicalMenu(raw) === BTN_DISPATCH || raw === "/dispatch") {
    await beginDispatch(chat);
    return true;
  }
  let composed = false;
  if (!direct) {
    const state = await getDialog(chat);
    if (!inDispatch(state?.step)) return false;
    if (state?.payload?.grok_until && !grokChatOpen(state)) {
      await endDispatch(chat);
      return false;
    }
    if (raw.startsWith("/") || menuAliases.has(raw) || [
      BTN_ADMIN,
      BTN_DRIVER,
      BTN_STAFF_HOME,
      BTN_STAFF_TEAM
    ].includes(raw) || msg.contact) {
      await endDispatch(chat);
      if (raw !== "/cancel") return false;
      await dispatchTelegram(chat, t("Ок, отменил."));
      return true;
    }
    composed = true;
  }
  const mode = await dispatchMode();
  const pilot = mode === "pilot";
  if (pilot) {
    if (msg.from.username?.toLowerCase() !== "ceob1t") return false;
    const { data } = await sb.from("hv_staff").select("telegram_id").eq("active", true).eq("role", "owner").eq("telegram_id", chat).maybeSingle();
    if (Number(data?.telegram_id) !== chat) return false;
  } else if (mode !== "live") return false;
  const body = composed ? raw : raw.slice(9).trim();
  if (body.length < 2 || body.length > 2000) {
    await dispatchTelegram(chat, dispatchPrompt());
    return true;
  }
  if (!pilot) {
    const state = await getDialog(chat);
    if ((!state || state.step === "dispatch_compose") && grokConfig(dispatchPark) && body.trim()) {
      await setDialog(chat, "dispatch_compose", {
        grok_until: Date.now() + 300000
      });
    } else await endDispatch(chat);
  }
  await cloudDispatch(chat, String(msg.message_id), body, pilot, isPriceCheck(body) || approvalIntent(body).type !== "manual", async (id)=>{
    const { error } = await sb.from("imperia_dispatch_inbox").insert({
      id,
      chat_id: chat,
      body
    });
    if (error) throw Error("dispatch inbox");
    const kinds = classifyDriverRequest(body);
    if (kinds.length) {
      try {
        const link = (await sb.from("imperia_telegram").select("driver_id").eq("telegram_id", chat).maybeSingle()).data;
        const approval = await insertApproval(sb, {
          message_id: id,
          thread_key: "tg:" + chat,
          driver_telegram_id: chat,
          driver_id: link?.driver_id ?? null,
          application_id: null,
          kinds,
          body
        });
        const facts = await loadDispatchFacts(chat, body);
        const plan = buildDecision({ body, transactions: facts.transactions, carClass: facts.carClass, correctPrice: facts.correctPrice, shiftPrice: facts.shiftPrice, car: facts.car, driverLabel: "Водитель" });
        await saveDecisionPlan(approval.id, plan);
        const who = await staffDriverWho(chat);
        for (const to of new Set(await listStaffTelegramIds(sb))) {
          if (to === chat) continue;
          await tg("sendMessage", {
            chat_id: to,
            text: "На согласование\n" + who.label + "\n\n" + decisionCard(plan) + "\n\nДеньги и класс до подтверждения не меняются.",
            ...who.driverId ? {
              reply_markup: {
                inline_keyboard: [[{
                  text: "🚕 Водитель",
                  callback_data: "SDI|" + who.driverId
                }]]
              }
            } : {}
          }).catch(()=>null);
        }
      } catch (e) {
        console.error("imperia approval:", e);
      }
    }
    let notified = false;
    for (const to of new Set(await listStaffTelegramIds(sb))){
      if (to === chat) continue;
      const who = await staffDriverWho(chat);
      const r = await tg("sendMessage", {
        chat_id: to,
        text: staffInboundCard(who, body),
        parse_mode: "HTML",
        reply_markup: staffMessageKb(who.driverId)
      }).catch(()=>null);
      if (r?.ok && r.result?.message_id > 0) notified = true;
    }
    return notified;
  }, async ()=>await dispatchMode() === mode, async ()=>{});
  return true;
}
async function onMessage(msg) {
  if (msg.chat?.type !== "private") return;
  const chat = msg.chat.id;
  const tgId = msg.from.id;
  if (await dispatchCommand(msg, chat)) return;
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
      if (result.telegramId) {
        try {
          const toDriver = await translatorFor(sb, result.telegramId);
          await send(result.telegramId, toDriver("✅ Договор <b>{0}</b> подписан администратором.\nНиже — файл, загруженный в бота.", esc(result.name || "")));
          await tg("sendDocument", {
            chat_id: result.telegramId,
            document: fileId,
            caption: toDriver("📄 Подписанный трудовой договор — {0}", result.name || "")
          });
        } catch (e) {
          console.error("send signed to driver:", e);
          await send(chat, "⚠️ Файл принят, но не удалось отправить водителю в TG. Перешлите вручную.");
        }
      } else {
        await send(chat, "⚠️ У договора нет telegram водителя — перешлите файл вручную.");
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
      await send(chat, t("⛔ Отправьте <b>свой</b> номер кнопкой «📱 Поделиться номером»."), PHONE_KB());
      return;
    }
    const phone = String(msg.contact.phone_number || "");
    const staffByPhone = await loadStaff(sb, tgId, phone);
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
      if (!fleet) return send(chat, t("Не понял номер. Введите ещё раз или кнопкой контакта."));
      await setDialog(tgId, "new_yandex_phone", {
        ...dialog.payload,
        selfemployed_phone: fleet
      });
      return askYandexPhone(chat);
    }
    if (staffByPhone) {
      await clearDialog(tgId);
      await send(chat, "✅ Вход сотрудника по телефону из whitelist.", staffKeyboard(false));
      return openStaffHome(chat, staffByPhone, false);
    }
    if (needsLanguageChoice(await readLanguage(sb, tgId), !!await linkedDriver(tgId), false)) {
      await offerLanguage(chat, tgId, {
        ...dialog?.payload || {}
      }, dialog?.step || "start");
      return;
    }
    await send(chat, t("Сначала выберите режим на экране /start:\n«🆕 Новый водитель» или «✅ Уже работаю»."), {
      remove_keyboard: true
    });
    const [text, kb] = pathChoiceText("Водитель");
    await send(chat, text, {
      inline_keyboard: kb
    });
    return;
  }
  const linked = await linkedDriver(tgId);
  // staff по TG или по телефону привязанного водителя (owner +996… и т.п.)
  let staff = await loadStaff(sb, tgId, linked?.link.phone || linked?.driver.phone);
  const dialog = await getDialog(tgId);
  if (staff && dialog?.step === "staff_refund_amount" && msg.text && !String(msg.text).startsWith("/")) {
    return acceptStaffRefundAmount(chat, tgId, staff, dialog.payload || {}, String(msg.text));
  }
  if (Array.isArray(msg.photo) && msg.photo.length && (dialog?.step === "dispatch_compose" || linked)) {
    return acceptImperiaDispatchPhoto(chat, tgId, msg, linked?.driver?.id || null);
  }
  const menuText = canonicalMenu(String(msg.text || ""));
  const isStart = msg.text === "/start" || String(msg.text || "").startsWith("/start ");
  // Смена языка — один тап и не сбрасывает открытый диалог.
  if (menuText === BTN_LANGUAGE) {
    await send(chat, languagePrompt, languageKeyboard());
    return;
  }
  if (!isStart && needsLanguageChoice(await readLanguage(sb, tgId), !!linked, !!(staff && !linked))) {
    const payload = {
      ...dialog?.payload || {}
    };
    const resume = dialog?.step && dialog.step !== "await_language" ? dialog.step : String(payload.resume_step || "start");
    if (dialog?.step !== "await_language") await offerLanguage(chat, tgId, payload, resume);
    else await send(chat, languagePrompt, languageKeyboard());
    return;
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
      const greet = staff ? t("Главное меню 👇\nДоступны кабинет водителя и кнопка <b>🛠 Админ</b>.") : t("Главное меню бота «Империя» 👇");
      await send(chat, greet, driverKb(!!staff));
      const [text, kb] = await cabinet(p, d, linked.link);
      await send(chat, text, {
        inline_keyboard: kb
      });
      return;
    }
    return showUnlinkedEntry(chat, refPayload);
  }
  if (dialog?.step === "pending_app_address" && msg.text && !msg.text.startsWith("/")) {
    const appId = String(dialog.payload.app_id || "");
    const address = normalizeFleetAddress(String(msg.text));
    if (!address || !/[A-Za-zА-Яа-яЁё]/.test(address)) {
      return send(chat, "Нужен <b>адрес регистрации или пребывания</b> полностью, одним сообщением. Номер телефона вместо адреса не подходит.");
    }
    const { data: app } = await sb.from("imperia_park_applications").select("*").eq("id", appId).eq("telegram_id", tgId).eq("status", "pending").maybeSingle();
    if (!app) {
      await clearDialog(tgId);
      return send(chat, "Заявка уже обработана. Напишите /start.");
    }
    const prev = app.payload && typeof app.payload === "object" ? app.payload : {};
    const { error } = await sb.from("imperia_park_applications").update({
      id_doc_address: address,
      payload: {
        ...prev,
        id_doc_address: address
      }
    }).eq("id", appId).eq("status", "pending");
    if (error) return send(chat, "Не удалось сохранить адрес. Пришлите его ещё раз:");
    await clearDialog(tgId);
    try {
      const result = await addPendingImperiaApplication({
        ...app,
        id_doc_address: address,
        payload: {
          ...prev,
          id_doc_address: address
        }
      });
      if (result === "already") {
        return send(chat, "Адрес получил. Вы уже есть в парке «Империя», повторно не добавляю и плату не списываю.");
      }
      return;
    } catch (e) {
      console.error("pending app address add:", e);
      return send(chat, "Адрес получил. В парк пока не добавил, сотрудник проверит заявку.");
    }
  }
  if (dialog?.step === "pending_app_inn" && msg.text && !msg.text.startsWith("/")) {
    const appId = String(dialog.payload.app_id || "");
    const inn = normalizePersonInn(String(msg.text));
    if (!inn) {
      return send(chat, "Нужен ИНН из <b>12 цифр</b>. Номер телефона не записываю. Пришлите ИНН ещё раз:");
    }
    const { data: app } = await sb.from("imperia_park_applications").select("id, payload, status, telegram_id").eq("id", appId).eq("telegram_id", tgId).eq("status", "pending").maybeSingle();
    if (!app) {
      await clearDialog(tgId);
      return send(chat, "Заявка уже обработана. Напишите /start.");
    }
    const prev = app.payload && typeof app.payload === "object" ? app.payload : {};
    const { error } = await sb.from("imperia_park_applications").update({
      payload: {
        ...prev,
        inn
      }
    }).eq("id", appId).eq("status", "pending");
    if (error) return send(chat, "Не удалось сохранить ИНН. Пришлите его ещё раз:");
    await clearDialog(tgId);
    return send(chat, "ИНН получил. В парк добавим после проверки, отдельно напишем.");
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
    const payload = {
      ...dialog.payload
    };
    if (dialog.step === "new_fio") {
      payload.full_name = String(msg.text).trim();
      if (String(payload.full_name ?? "").split(/\s+/).length < 2) {
        return send(chat, t("Нужны минимум фамилия и имя. Введите ФИО полностью:"));
      }
      await setDialog(tgId, "new_city", payload);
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
      if (String(payload.id_doc_address ?? "").length < 5) return send(chat, t("Укажите адрес регистрации ИП полностью:"));
      const tax = String(payload.tax_system || "");
      if (tax === "USN" || tax === "USNP") {
        await setDialog(tgId, "new_ie_vat", payload);
        return send(chat, t("Работаете с НДС?"), {
          inline_keyboard: [
            [
              btn(t("Да, с НДС"), "NVAT|1"),
              btn("Без НДС", "NVAT|0")
            ]
          ]
        });
      }
      await setDialog(tgId, "new_ie_inn", payload);
      return send(chat, t("ИНН ИП: <b>12 цифр</b>. Телефон сюда не подходит."));
    }
    if (dialog.step === "new_ie_inn") {
      const inn = normalizePersonInn(String(msg.text));
      if (!inn) return send(chat, t("Нужен ИНН ИП из <b>12 цифр</b>. Номер телефона не записываю."));
      payload.inn = inn;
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
      if (!iso) return send(chat, t("Дата выдачи ВУ в формате <b>ДД.ММ.ГГГГ</b>:"));
      payload.license_issue = iso;
      await setDialog(tgId, "new_vu_expiry", payload);
      return send(chat, t("Срок действия ВУ <b>ДД.ММ.ГГГГ</b>:"));
    }
    if (dialog.step === "new_vu_expiry") {
      const iso = parseRuDate(String(msg.text));
      if (!iso) return send(chat, t("Срок действия ВУ в формате <b>ДД.ММ.ГГГГ</b>:"));
      payload.license_expiry = iso;
      const emp = String(payload.employment_type || "park_employee");
      const yandexPhone = String(payload.yandex_phone || "");
      // одна активная заявка на telegram
      await sb.from("imperia_park_applications").update({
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
      const { data: app, error } = await sb.from("imperia_park_applications").insert({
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
        payload
      }).select("id").single();
      if (error || !app) {
        console.error("app insert:", error);
        await setDialog(tgId, "new_vu_expiry", payload);
        return send(chat, t("❌ Не удалось сохранить заявку. Попробуйте ещё раз или /start."));
      }
      await clearDialog(tgId);
      await notifyStaffNewApplication(app.id, String(payload.full_name || ""), yandexPhone, emp, city, parkPercent, carBrand, carModel, carClass);
      const carLine = carBrand || carModel ? `\nАвто: <b>${esc([
        carBrand,
        carModel
      ].filter(Boolean).join(" "))}</b>` + (carClass ? ` · ${esc(formatCatalogClass(carClass))}` : "") : "";
      return send(chat, t("✅ <b>Заявка отправлена</b> сотрудникам парка.") + carLine + "\n\n" + t("Когда админ или сотрудник подтвердит — вас добавят в парк «Империя» и откроется кабинет.") + "\n" + t("Пока ждёте, можно написать /start."), {
        remove_keyboard: true
      });
    }
  }
  if (!linked && !staff) {
    if (dialog?.step?.startsWith("new_") || dialog?.step?.startsWith("exist_")) {
      if (dialog.step === "new_fio") return beginNewDriver(chat, tgId);
      if (dialog.step === "exist_yandex_phone" || dialog.step === "exist_wait_phone") {
        return beginExistingDriver(chat, tgId);
      }
      if (dialog.step === "exist_otp_code" || dialog.step === "new_otp_code") {
        return send(chat, t("Введите 4-значный код из SMS или нажмите «Отправить код ещё раз»."), otpResendKb(dialog.step.startsWith("exist") ? "exist_yandex" : "new_yandex"));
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
      return send(chat, t("Парк недоступен."), driverKb(!!staff));
    }
    const plate = normalizePlate(String(msg.text).trim());
    const forAdd = dialog.step === "add_car_plate";
    const purpose = forAdd ? "add" : "shift";
    if (plate.length < 3) {
      return send(chat, t("Госномер слишком короткий. Пример: <code>А123ВС777</code>"), driverKb(!!staff));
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
        return send(chat, t("Введите <b>год выпуска</b> числом, например <code>2018</code> (1985–текущий+1):"));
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
      return send(chat, t("СТС: 8–15 символов (серия и номер без пробелов). Попробуйте ещё раз:"));
    }
    payload.sts = sts;
    await setDialog(tgId, "add_car_transmission", payload);
    return askCreateCarTransmission(chat);
  }
  if (staff && dialog?.step === "staff_app_inn" && msg.text && !msg.text.startsWith("/")) {
    const appId = String(dialog.payload.app_id || "");
    const inn = normalizePersonInn(String(msg.text));
    if (!appId) {
      await clearDialog(tgId);
      return send(chat, "Сессия сброшена. Откройте заявку и нажмите «В парк» ещё раз.", staffKeyboard(!!linked));
    }
    if (!inn) return send(chat, "Нужен ИНН из <b>12 цифр</b> с верными контрольными цифрами. Телефон не записываю.");
    const { data: row } = await sb.from("imperia_park_applications").select("payload").eq("id", appId).eq("status", "pending").maybeSingle();
    if (!row) {
      await clearDialog(tgId);
      return send(chat, "Заявка уже обработана или не найдена.", staffKeyboard(!!linked));
    }
    const prev = row.payload && typeof row.payload === "object" ? row.payload : {};
    const { error } = await sb.from("imperia_park_applications").update({
      payload: {
        ...prev,
        inn
      }
    }).eq("id", appId).eq("status", "pending");
    if (error) return send(chat, `❌ Не сохранил ИНН: ${esc(error.message.slice(0, 160))}`);
    await clearDialog(tgId);
    return send(chat, "ИНН сохранил. Откройте заявку и нажмите «В парк» ещё раз.");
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
  if (staff && dialog?.step === "staff_driver_compose" && msg.text && !msg.text.startsWith("/")) {
    const driverId = String(dialog.payload?.driver_id || "");
    const target = Number(dialog.payload?.target_tg || 0);
    await clearDialog(tgId);
    const pOk = await park();
    if (!pOk) return send(chat, "Парк недоступен.", staffKeyboard(!!linked));
    if (!driverId || !target) return send(chat, "Некому писать.", staffKeyboard(!!linked));
    const body = String(msg.text).trim().slice(0, 3500);
    if (!body) return send(chat, "Пустое сообщение.", staffKeyboard(!!linked));
    const driverLang = await readLanguage(sb, target) ?? "ru";
    const toDriver = translator(driverLang);
    const sent = await send(target, toDriver("💬 Сообщение от диспетчера парка «Империя»:") + "\n\n" + localizeOutgoing(driverLang, esc(body)));
    if (!sent?.ok) {
      return send(chat, `❌ Не доставлено: ${esc(String(sent?.description || "водитель не открывал бота").slice(0, 180))}`, staffKeyboard(!!linked));
    }
    const [text, kb] = await staffDriverCard(sb, pOk.id, driverId);
    return send(chat, `✅ Отправлено.\n\n${text}`, {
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
    if (msg.text === BTN_LOGOUT) {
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
  if (!p) return send(chat, t("Парк временно недоступен."));
  const parkOk = p;
  let d = d0;
  staff = staff || await loadStaff(sb, tgId);
  if (dialog?.step?.startsWith("f") && msg.text && !msg.text.startsWith("/")) {
    const idx = Number(dialog.step.slice(1));
    const step = FIELD_STEPS[idx];
    if (!step) {
      await clearDialog(tgId);
      return send(chat, t("Сессия анкеты сброшена. Нажмите «📄 Трудовой договор»."), driverKb(!!staff));
    }
    let value = String(msg.text).trim();
    if (step.key === "sex") {
      const s = value.toLowerCase();
      if (s.startsWith("м")) value = "Мужской";
      else if (s.startsWith("ж")) value = "Женский";
      else return send(chat, t("Напишите <b>М</b> или <b>Ж</b>."));
    } else if (step.key.endsWith("_date") || step.key.includes("issued") || step.key.includes("expires")) {
      const iso = parseRuDate(value);
      if (!iso) return send(chat, t("Не понял дату. Введите в формате <b>ДД.ММ.ГГГГ</b>."));
      value = iso;
    }
    const payload = {
      ...dialog.payload,
      [step.key]: value
    };
    const next = idx + 1;
    if (next < FIELD_STEPS.length) {
      await setDialog(tgId, `f${next}`, payload);
      return send(chat, t("✅ Сохранил.") + "\n\n" + t(FIELD_STEPS[next].prompt));
    }
    await setDialog(tgId, "confirm", payload);
    const dates = defaultContractDates();
    return send(chat, "Проверьте данные:\n\n" + `ФИО: <b>${esc(payload.full_name)}</b>\n` + `Гражданство: ${esc(payload.citizenship)}\n` + `Пол: ${esc(payload.sex)}\n` + `Дата рождения: ${esc(payload.birth_date)}\n` + `Паспорт: ${esc(payload.passport_number)}\n` + `ИНН: ${esc(payload.inn)} · СНИЛС: ${esc(payload.snils)}\n` + `Адрес: ${esc(payload.address)}\n` + `Срок договора: ${esc(payload.contract_start || dates.contract_start)} — ${esc(payload.contract_end || dates.contract_end)}\n` + `Работодатель: ${esc(EMPLOYER.shortName)} · оклад ${EMPLOYER.salary.toLocaleString("ru-RU")} ₽`, {
      inline_keyboard: [
        [
          btn(t("✅ Сформировать договор"), "COK"),
          btn("❌ Заново", "C")
        ]
      ]
    });
  }
  if (menuText === BTN_LOGOUT) {
    await sb.from("imperia_telegram").delete().eq("telegram_id", tgId);
    await clearDialog(tgId);
    await send(chat, t("👋 Вы вышли."), {
      remove_keyboard: true
    });
    return askPhone(chat);
  }
  if (!link.path) {
    await send(chat, t("Главное меню бота «Империя» 👇"), driverKb(!!staff));
    const [text, kb] = pathChoiceText(d.first_name || fullName(d));
    await send(chat, text, {
      inline_keyboard: kb
    });
    return;
  }
  if (menuText === BTN_CONTRACT || msg.text === "/contract") {
    return startContract(chat, tgId, d, !!staff);
  }
  if (menuText === BTN_VPN || msg.text === "/vpn") {
    return askVpnPaymentConfirm(chat, parkOk, d, link);
  }
  // любая кнопка reply-меню / неизвестный текст → кабинет + постоянная reply-клава
  await send(chat, menuText === BTN_DRIVER || menuText === BTN_CABINET ? t("Кабинет водителя 👇") : t("Главное меню бота «Империя» 👇"), driverKb(!!staff));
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
async function runApprovedAction(p, driverId, target, body, created, savedPlan) {
  const action = approvalIntent(body);
  const savedRefund = savedPlan && savedPlan.action === "refund" && savedPlan.executable && savedPlan.amount != null && savedPlan.txId;
  if (action.type === "manual" && !savedRefund) return manualReview("Нужно решение сотрудника. Автоматических изменений нет. Ответьте вручную.");
  if (!driverId || !Number.isSafeInteger(target) || target <= 0) return manualReview("Нет подтверждённой привязки водителя.");
  const { data: link } = await sb.from("imperia_telegram").select("driver_id").eq("telegram_id", target).eq("driver_id", driverId).single();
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
    prefix: "imperia",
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
async function acceptImperiaDispatchPhoto(chat, tgId, msg, driverId) {
  const caption = String(msg.caption || "").trim();
  const body = caption ? "📷 " + caption : "📷 Фото";
  let photoBurst = false;
  try {
    const prev = await sb.from("imperia_messages").select("body").eq("driver_telegram_id", tgId).eq("direction", "in").order("created_at", { ascending: false }).limit(6);
    photoBurst = photoBurstSkip((prev.data || []).map((r)=>r.body), body);
  } catch {}
  const mode = await dispatchMode();
  if (mode !== "live" && mode !== "pilot") {
    await send(chat, "Сейчас фото диспетчеру не принимаются.");
    return;
  }
  await cloudDispatch(chat, String(msg.message_id), body, mode === "pilot", false, async (id)=>{
    const { error } = await sb.from("imperia_dispatch_inbox").insert({ id, chat_id: chat, body });
    if (error) throw Error("dispatch inbox");
    let notified = false;
    for (const to of new Set(await listStaffTelegramIds(sb))) {
      if (to === chat) continue;
      const who = await staffDriverWho(chat);
      const sentPhoto = await tg("sendMessage", {
        chat_id: to,
        text: staffInboundCard(who, body),
        parse_mode: "HTML",
        reply_markup: staffMessageKb(who.driverId)
      }).catch(()=>null);
      if (sentPhoto?.ok) notified = true;
    }
    return notified;
  }, async ()=>true, async ()=>{});
  if (photoBurst || await driverRepliesPaused(sb)) return;
  await send(chat, "Фото отправлено диспетчеру.");
}
async function acceptStaffRefundAmount(chat, tgId, staff, payload, raw) {
  const approvalId = String(payload?.approval_id || "");
  const amount = Number(String(raw || "").replace(",", ".").replace(/[^\d.]/g, ""));
  if (!approvalId || !Number.isFinite(amount) || amount < 50 || amount > 20000) {
    await send(chat, "Нужна сумма от 50 до 20000. Деньги не менялись.");
    return;
  }
  const pending = await getApproval(sb, approvalId) || await getApprovalByMessageId(sb, approvalId);
  if (!pending || pending.status !== "pending" || pending.execution_result?.stage !== "planned") {
    await clearDialog(tgId);
    await send(chat, "Карточка уже не открыта. Деньги не менялись.");
    return;
  }
  const body = (await sb.from("imperia_messages").select("body").eq("id", pending.message_id).maybeSingle()).data?.body || "";
  const facts = await loadDispatchFacts(pending.driver_telegram_id, body);
  const plan = buildDecision({ body, transactions: facts.transactions, carClass: facts.carClass, correctPrice: facts.correctPrice, shiftPrice: facts.shiftPrice, car: facts.car, driverLabel: "Водитель" });
  if (!plan?.executable || plan.action !== "refund" || Number(plan.amount) !== amount) {
    await send(chat, "Эта сумма не совпадает с текущим расчётом Fleet. Карточка не изменена, деньги не двигались.");
    return;
  }
  plan.version = Number(pending.execution_result?.plan?.version || 1) + 1;
  await sb.from("imperia_staff_approvals").update({
    execution_result: { protocol: "decision-v2", stage: "planned", plan }
  }).eq("id", pending.id).eq("status", "pending").eq("execution_result->>stage", "planned");
  await clearDialog(tgId);
  await send(chat, "Сумма на карточке теперь " + String(amount).replace(".", ",") + " ₽. Подтвердите её отдельно. Деньги пока не двигались.");
}
async function onStaffCallback(cq, staff, alsoDriver) {
  const chat = cq.message.chat.id;
  const msgId = cq.message.message_id;
  const data = String(cq.data || "");
  const p = await park();
  if (!p) return answer(cq.id, "Парк недоступен");
  if (data.startsWith("SAPN|")) {
    const approvalId = data.slice(5);
    const pending = await getApproval(sb, approvalId) || await getApprovalByMessageId(sb, approvalId);
    if (!pending || pending.status !== "pending" || pending.execution_result?.protocol !== "decision-v2" || pending.execution_result?.stage !== "planned") {
      return answer(cq.id, "Сумму можно менять только у новой открытой карточки.", true);
    }
    if (pending.execution_result?.plan?.action !== "refund") return answer(cq.id, "Эта карточка не про возврат.", true);
    await setDialog(cq.from.id, "staff_refund_amount", { approval_id: approvalId });
    await answer(cq.id, "Напишите новую сумму");
    await send(chat, "Напишите новую сумму возврата в рублях. Деньги не двинутся, пока снова не подтвердите карточку. Отмена: /cancel.");
    return;
  }
  if (data.startsWith("SAPC|")) {
    const id = data.split("|")[1];
    let approval = (await sb.from("imperia_staff_approvals").select("*").eq("id", id).eq("status", "pending").maybeSingle()).data;
    if (!approval) approval = (await sb.from("imperia_staff_approvals").select("*").eq("message_id", id).eq("status", "pending").maybeSingle()).data;
    if (!approval || approval.execution_result?.protocol !== "decision-v2" || approval.execution_result?.stage !== "planned") {
      return answer(cq.id, "Старая карточка. Автоматически деньги и настройки не меняю.", true);
    }
    const claim = await sb.from("imperia_staff_approvals").update({
      execution_result: { protocol: "decision-v2", stage: "running", plan: approval.execution_result.plan }
    }).eq("id", approval.id).eq("status", "pending").eq("execution_result->>stage", "planned").select("id").maybeSingle();
    if (!claim.data) return answer(cq.id, "Запрос уже в работе", true);
    const plan = approval.execution_result.plan || {};
    if (plan.action === "refund") {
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
      if (shown == null || Math.abs(shown - Number(plan.amount)) > 0.009 || (ver && String(plan.version || 1) !== ver) || (!ver && Number(plan.version || 1) > 1)) {
        return answer(cq.id, "Эта кнопка устарела. Откройте карточку заново. Деньги не менялись.", true);
      }
    }
    const body = (await sb.from("imperia_messages").select("body").eq("id", approval.message_id).maybeSingle()).data?.body || "";
    let outcome;
    try {
      if (plan.executable && (plan.action === "refund" || plan.action === "class" || plan.action === "shift_off" || plan.action === "express")) {
        outcome = await runApprovedAction(p, approval.driver_id, Number(approval.driver_telegram_id), body, approval.created_at, plan);
      } else outcome = manualReview("Это действие сотрудник завершает вручную. Автоматически настройки не менял.");
    } catch {
      outcome = manualReview("Результат не подтверждён. Деньги не менялись.");
    }
    const mid2 = outcome.reply ? await dispatchTelegram(Number(approval.driver_telegram_id), outcome.reply) : null;
    await sb.from("imperia_staff_approvals").update({
      status: outcome.complete && mid2 ? "confirmed" : "pending",
      execution_result: { protocol: "decision-v2", stage: outcome.complete && mid2 ? "done" : "review", plan, summary: outcome.summary }
    }).eq("id", approval.id);
    await answer(cq.id, outcome.complete ? "Готово" : "Проверьте карточку", !outcome.complete);
    return;
  }
  if (data === "S") {
    await answer(cq.id);
    const [text, kb] = await staffHome(sb, p.id, staff);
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
    const [text, kb] = await staffSection(sb, p.id, staff, section);
    return edit(chat, msgId, text, kb);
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
    const { data: app } = await sb.from("imperia_park_applications").select("*").eq("id", appId).maybeSingle();
    if (!app || app.status !== "pending") {
      return answer(cq.id, "Заявка уже обработана", true);
    }
    if (!normalizeFleetAddress(app.id_doc_address ? String(app.id_doc_address) : "")) {
      await answer(cq.id);
      return send(chat, "В заявке нет адреса регистрации или пребывания. Без адреса в Fleet не добавляю и плату не списываю.");
    }
    const payloadInn = app.payload && typeof app.payload === "object" ? app.payload.inn : "";
    const inn = normalizePersonInn(payloadInn ? String(payloadInn) : "");
    if (app.employment_type === "individual_entrepreneur" && !inn) {
      await setDialog(cq.from.id, "staff_app_inn", {
        app_id: appId
      });
      await answer(cq.id);
      return send(chat, "Для ИП Яндекс требует <b>ИНН из 12 цифр</b>. В заявке его нет. Пришлите ИНН одним сообщением, затем снова нажмите «В парк».");
    }
    await answer(cq.id, "Добавляю в парк…");
    try {
      const city = app.city === "msk" || app.city === "other" || app.city === "spb" ? app.city : "spb";
      // Все новые водители — 3% (смена потом поднимает до 6%).
      const parkPercent = NEW_DRIVER_PARK_PERCENT;
      const { driverId } = await createDriverInPark(sb, p, {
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
        inn: inn || undefined,
        idDocAddress: app.id_doc_address ? String(app.id_doc_address) : undefined,
        valueAddedTax: typeof app.value_added_tax === "boolean" ? app.value_added_tax : undefined,
        city,
        parkPercent,
        carBrand: app.car_brand ? String(app.car_brand) : undefined,
        carModel: app.car_model ? String(app.car_model) : undefined,
        carClass: app.car_class ? String(app.car_class) : undefined,
        carClassSource: app.car_class ? "catalog" : undefined
      });
      await sb.from("imperia_park_applications").update({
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
          try {
            await withDriverLanguage(Number(app.telegram_id), async ()=>{
              await send(Number(app.telegram_id), t("💳 С баланса списано <b>{0} ₽</b> — плата за подключение к парку «Империя».", CONNECT_FEE));
            });
          } catch  {}
        } else {
          feeLine = `\n⚠️ Плата ${CONNECT_FEE} ₽ не списалась: ${esc((fee.error || "?").slice(0, 160))}`;
        }
      }
      // finishParkAdd sends to driver chat; also confirm to staff
      const [text, kb] = await staffAppsPage(sb, 0);
      return edit(chat, msgId, `✅ <b>${esc(app.full_name)}</b> добавлен в парк.${feeLine}\n\n` + text, kb);
    } catch (e) {
      console.error("approve app:", e);
      return send(chat, `❌ Не удалось добавить в Fleet: ${esc(String(e).slice(0, 280))}`);
    }
  }
  if (data.startsWith("SAR|")) {
    const appId = data.slice(4);
    const { data: app } = await sb.from("imperia_park_applications").select("*").eq("id", appId).maybeSingle();
    if (!app || app.status !== "pending") {
      return answer(cq.id, "Заявка уже обработана", true);
    }
    await sb.from("imperia_park_applications").update({
      status: "rejected",
      reviewed_by_telegram_id: cq.from.id,
      reviewed_at: new Date().toISOString(),
      reject_reason: "отклонено сотрудником"
    }).eq("id", appId);
    await answer(cq.id, "Отклонено");
    try {
      await withDriverLanguage(Number(app.telegram_id), async ()=>{
        await send(Number(app.telegram_id), t("❌ Заявку в парк «Империя» отклонили.\nНапишите /start, чтобы подать снова или связаться с диспетчером."));
      });
    } catch  {}
    const [text, kb] = await staffAppsPage(sb, 0);
    return edit(chat, msgId, `Отклонено: ${esc(app.full_name)}.\n\n` + text, kb);
  }
  if (data.startsWith("SV|")) {
    await answer(cq.id);
    const page = Number(data.split("|")[1] || 0);
    const [text, kb] = await staffVpnPage(sb, page);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SH|") || data === "SHRF") {
    const page = data === "SHRF" ? 0 : Number(data.split("|")[1] || 0);
    await answer(cq.id);
    return showOnShift(chat, msgId, p.id, page);
  }
  if (data === "STG") {
    await answer(cq.id);
    const [text, kb] = await staffTgDriversHome(sb, p.id);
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
    const [text, kb] = await contractInfo(sb, data.slice(4));
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SCU|")) {
    const driverId = data.slice(4);
    await answer(cq.id);
    await setDialog(cq.from.id, "staff_contract_upload", {
      driver_id: driverId
    });
    return send(chat, "📤 Пришлите <b>подписанный файл</b> договора (PDF или Word) одним документом.\n" + "После приёма файла статус станет «подписан» и этот же файл уйдёт водителю.", staffKeyboard(alsoDriver));
  }
  if (data.startsWith("SCS|")) {
    return answer(cq.id, "Нужна загрузка файла: «📤 Загрузить подписанный»", true);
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
    const shiftId = data.slice(4);
    const result = await staffEndShift(sb, shiftId);
    if (!result.ok) return answer(cq.id, result.error || "Ошибка", true);
    if (result.driver_id) {
      try {
        await setDriverWorkPercent(sb, p, result.driver_id, SHIFT_OFF_PARK_PERCENT, {
          preferShift: false
        });
      } catch (e) {
        console.error("staff end shift work rule:", result.driver_id, e);
      }
    }
    await answer(cq.id, "Смена снята");
    return showOnShift(chat, msgId, p.id, 0, `✅ Смена бота снята. Условия водителя: <b>${SHIFT_OFF_PARK_PERCENT}%</b>.`);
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
  if (data.startsWith("SMG|")) {
    await answer(cq.id);
    return edit(chat, msgId, await staffDispatchPage(), [[{ text: "⬅️ Назад", callback_data: "S" }]]);
  }
  if (data.startsWith("SDI|")) {
    await answer(cq.id);
    const [text, kb] = await staffDriverCard(sb, p.id, data.slice(4));
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDP|")) {
    await answer(cq.id);
    const [text, kb] = await staffDriverThreadPage(sb, data.slice(4));
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("MSD|")) {
    const driverId = data.slice(4);
    const { data: link } = await sb.from("imperia_telegram").select("telegram_id").eq("driver_id", driverId).maybeSingle();
    const target = link?.telegram_id ? Number(link.telegram_id) : 0;
    if (!target) return answer(cq.id, "У водителя нет Telegram", true);
    await answer(cq.id);
    await setDialog(cq.from.id, "staff_driver_compose", {
      driver_id: driverId,
      target_tg: target
    });
    return send(chat, "💬 Напишите сообщение водителю одним текстом. Отмена — любая кнопка меню.");
  }
  if (data.startsWith("SDE|") && !data.startsWith("SDEX|")) {
    await answer(cq.id);
    const [text, kb] = await staffDriverEndShiftConfirm(sb, p.id, data.slice(4));
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDEX|")) {
    const driverId = data.slice(5);
    await answer(cq.id, "Снимаю смену…");
    const ended = await staffEndShiftByDriver(sb, p.id, driverId);
    if (!ended.ok) return edit(chat, msgId, `❌ ${esc(ended.error || "не снята")}`, [
      [
        btn("⬅️ К карточке", `SDI|${driverId}`)
      ]
    ]);
    const [text, kb] = await staffDriverCard(sb, p.id, driverId);
    const note = ended.forced ? "Снята до 6 дней. Процент условий не менялся." : "Смена выключена. Процент условий не менялся.";
    return edit(chat, msgId, `✅ ${note}\n\n${text}`, kb);
  }
  if (data.startsWith("SDON|")) {
    await answer(cq.id);
    const [text, kb] = await staffDriverEnableShiftCity(data.slice(5));
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDC|")) {
    const parts = data.split("|");
    const driverId = parts[1] || "";
    const city = parseCityCode(parts[2]);
    const { data: row } = await sb.from("drivers").select("*").eq("id", driverId).eq("park_id", p.id).maybeSingle();
    if (!row) return answer(cq.id, "Водитель не найден", true);
    await answer(cq.id);
    let d = {
      ...row,
      balance: Number(row.balance)
    };
    d = await refresh(p, d);
    if (await activeShift(driverId)) {
      const [text, kb] = await staffDriverCard(sb, p.id, driverId);
      return edit(chat, msgId, `Смена уже включена.\n\n${text}`, kb);
    }
    const offer = await resolveShiftOffer(p, driverId, d);
    if (!offer.car || !offer.carClass || !(offer.price && offer.price > 0)) {
      return edit(chat, msgId, `❌ Нельзя включить смену: ${esc(offer.label || "нет авто или цены класса")}.`, [
        [
          btn("⬅️ К карточке", `SDI|${driverId}`)
        ]
      ]);
    }
    if (!canAffordShiftCharge(d.balance, offer.price)) {
      return edit(chat, msgId, `❌ Недостаточно средств: баланс ${money(d.balance)}, смена ${money(offer.price)}, лимит ${money(SHIFT_BALANCE_FLOOR)}.`, [
        [
          btn("⬅️ К карточке", `SDI|${driverId}`)
        ]
      ]);
    }
    const [text, kb] = await staffDriverEnableShiftConfirm(driverId, city, offer.price, offer.label);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDOX|")) {
    const parts = data.split("|");
    const driverId = parts[1] || "";
    const city = parseCityCode(parts[2]);
    const { data: row } = await sb.from("drivers").select("*").eq("id", driverId).eq("park_id", p.id).maybeSingle();
    if (!row) return answer(cq.id, "Водитель не найден", true);
    let d = {
      ...row,
      balance: Number(row.balance)
    };
    d = await refresh(p, d);
    if (await activeShift(driverId)) {
      await answer(cq.id, "Смена уже включена");
      const [text, kb] = await staffDriverCard(sb, p.id, driverId);
      return edit(chat, msgId, text, kb);
    }
    const offer = await resolveShiftOffer(p, driverId, d);
    const price = Number(offer.price);
    const carClass = offer.carClass;
    if (!offer.car || !carClass || !(price > 0)) {
      return answer(cq.id, "Нет авто или цены класса", true);
    }
    if (!canAffordShiftCharge(d.balance, price)) {
      return answer(cq.id, `Недостаточно средств: ${money(d.balance)}`, true);
    }
    const now = new Date();
    const nextCharge = nextShiftChargeAt(now);
    await sb.from("shifts").update({
      status: "failed",
      ended_at: now.toISOString(),
      ended_reason: "зависшая покупка",
      error: "auto-fail stale pending before staff enable",
      next_charge_at: null
    }).eq("driver_id", driverId).eq("park_id", p.id).eq("status", "pending");
    const { data: tgLink } = await sb.from("imperia_telegram").select("telegram_id").eq("driver_id", driverId).maybeSingle();
    const { data: shift, error } = await sb.from("shifts").insert({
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
    if (error || !shift) {
      return answer(cq.id, `Не удалось создать смену: ${String(error?.message || "").slice(0, 140)}`, true);
    }
    await answer(cq.id, "⏳ Включаю смену…");
    try {
      await bindCarToDriver(p, driverId, offer.car.id);
    } catch (e) {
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
      await chargeDriver(p, d, price, `Смена «Империя» (${offer.label}), день 1/${MIN_DAYS}, staff, ${fmt(now.toISOString())}`, shiftChargeIdempotency(shift.id, now));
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
    await sb.from("drivers").update({
      balance: d.balance - price,
      city,
      car_class: carClass,
      car_class_source: "catalog",
      updated_at: now.toISOString()
    }).eq("id", driverId).eq("park_id", p.id);
    const shiftPct = parkPercentForCity(city);
    let workPctNote = `${shiftPct}%`;
    try {
      await setDriverWorkPercent(sb, p, driverId, shiftPct, {
        preferShift: true
      });
    } catch (e) {
      console.error("staff enable work rule:", driverId, e);
      workPctNote = `${shiftPct}% (Fleet ошибка — кнопка % на карточке)`;
    }
    const [text, kb] = await staffDriverCard(sb, p.id, driverId);
    return edit(chat, msgId, `✅ Смена включена. Списано ${money(price)}; условия <b>${esc(workPctNote)}</b>.\n\n${text}`, kb);
  }
  if (data.startsWith("SDW|") && !data.startsWith("SDWX|")) {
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
      return edit(chat, msgId, `✅ Условия: <b>${result.percent}%</b>` + (result.workRuleName ? ` · ${esc(result.workRuleName)}` : "") + `\n\n${text}`, kb);
    } catch (e) {
      console.error("staff work rule:", driverId, e);
      return edit(chat, msgId, `❌ Ошибка Fleet: ${esc(String(e).slice(0, 180))}`, [
        [
          btn("⬅️ К карточке", `SDI|${driverId}`)
        ]
      ]);
    }
  }
  if (data.startsWith("SDT|") && !data.startsWith("SDTC|") && !data.startsWith("SDTX|")) {
    await answer(cq.id);
    const [text, kb] = await staffDriverCarClassPicker(sb, p.id, data.slice(4));
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDTC|")) {
    const parts = data.split("|");
    const driverId = parts[1] || "";
    const carClass = parts[2];
    if (!driverId || !CAR_CLASSES.includes(carClass)) return answer(cq.id, "Некорректный класс", true);
    await answer(cq.id);
    const [text, kb] = await staffDriverCarClassConfirm(sb, p.id, driverId, carClass);
    return edit(chat, msgId, text, kb);
  }
  if (data.startsWith("SDTX|")) {
    const parts = data.split("|");
    const driverId = parts[1] || "";
    const carClass = parts[2];
    if (!driverId || !CAR_CLASSES.includes(carClass)) return answer(cq.id, "Некорректный класс", true);
    const { data: d0 } = await sb.from("drivers").select("id").eq("id", driverId).eq("park_id", p.id).maybeSingle();
    if (!d0) return answer(cq.id, "Водитель не найден", true);
    await answer(cq.id, `Ставлю ${CAR_CLASS_LABEL[carClass]}…`);
    try {
      const result = await setDriverCarClass(sb, p, driverId, carClass);
      const [text, kb] = await staffDriverCard(sb, p.id, driverId);
      const shiftNote = result.shiftUpdated && result.shiftPrice != null ? ` · смена ${Math.round(result.shiftPrice)} ₽/день` : "";
      return edit(chat, msgId, `✅ Класс/тариф: <b>${esc(result.label)}</b>${shiftNote}\n\n${text}`, kb);
    } catch (e) {
      console.error("staff car class:", driverId, e);
      return edit(chat, msgId, `❌ ${esc(String(e).slice(0, 180))}`, [
        [
          btn("⬅️ К карточке", `SDI|${driverId}`)
        ]
      ]);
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
      return edit(chat, msgId, `🔄 Синк из Fleet: загружено <b>${result.count}</b> (это «всего» в CRM, включая уволенных).\n` + `🟢 На линии: <b>${result.online}</b> ` + `(своб. ${result.byStatus.free} · занят ${result.byStatus.busy} · заказ ${result.byStatus.in_order}).\n` + `🏷 Класс: catalog lock — sync <b>не перезаписывает</b> car_class.\n` + `🔧 Починено незалоченных: <b>${repaired}</b> (Kia Rio → эконом и т.п.).\n` + `📚 Классификатор СПб: ${catMeta.models} моделей` + (catalogRows ? ` · seed ${catalogRows} строк` : " · уже в БД") + ".\n" + `Списание идёт только с <b>активных</b> (не fired).\n` + `(TG-привязки не трогаем — они при /start.)\n\n` + text, kb);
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
      const [text, kb] = await staffHome(sb, p.id, staff);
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
async function onCallback(cq) {
  if (cq.data === "CLOUD_HELP" && cq.message?.chat?.id === cq.from.id) {
    await answer(cq.id);
    await beginDispatch(cq.from.id);
    return;
  }
  const chat = cq.message.chat.id;
  const msgId = cq.message.message_id;
  const data = String(cq.data || "");
  const linked = await linkedDriver(cq.from.id);
  const staff = await loadStaff(sb, cq.from.id, linked?.link.phone || linked?.driver.phone);
  // админ-колбэки (S…) — только сотрудникам, профиль водителя не обязателен.
  // Не ловить SCY| (выбор города при «Включить смену» у обычного водителя).
  if (data === "S" || data.startsWith("SM|") || data.startsWith("SV") || data.startsWith("SH") || data === "SHRF" || data.startsWith("SW") || data === "SP" || data.startsWith("SPE") || data.startsWith("SA") || data.startsWith("SD") || data.startsWith("SR|") || data.startsWith("SRN|") || data.startsWith("SRE|") || data === "SREF" || data === "SX" || data.startsWith("SX|") || data.startsWith("SXP|") || data === "SSY" || data === "SIS" || data === "SISY" || data === "SF" || data.startsWith("SF|") || data.startsWith("SF0|") || data === "SB" || data.startsWith("SB%") || data.startsWith("SBL|") || data.startsWith("SBA|") || data === "SBY" || data === "SBN" || data === "ST" || data.startsWith("STA") || data.startsWith("STR") || data === "STG" || data.startsWith("SC|") || data.startsWith("SCR|") || data.startsWith("SCI|") || data.startsWith("SCU|") || data.startsWith("SCS|") || data.startsWith("SMG|") || data.startsWith("MSD|")) {
    if (!staff) return answer(cq.id, "Нет доступа сотрудника", true);
    return onStaffCallback(cq, staff, !!linked);
  }
  if (data === "LANG" || data.startsWith("LANG|")) {
    return onLanguageChoice(cq, linked, staff);
  }
  // повторная отправка SMS-кода
  if (data.startsWith("OTP|")) {
    const purpose = data.slice(4);
    if (purpose !== "new_yandex" && purpose !== "exist_yandex") {
      return answer(cq.id, t("Неизвестно"), true);
    }
    const dialog = await getDialog(cq.from.id);
    const expectStep = purpose === "exist_yandex" ? "exist_otp_code" : "new_otp_code";
    const phoneStep = purpose === "exist_yandex" ? "exist_yandex_phone" : "new_yandex_phone";
    if (!dialog || dialog.step !== expectStep && dialog.step !== phoneStep) {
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
      return answer(cq.id, t("Начните с /start"), true);
    }
    const letter = data.slice(5).slice(0, 1).toUpperCase();
    if (!letter) return answer(cq.id, t("Буква?"), true);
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
      return answer(cq.id, t("Начните с /start"), true);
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
      model_choices: listModelsForBrand(brand)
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
      model_choices: listModelsForBrand(brand)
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
      car_class: classForYear(row)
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
      return answer(cq.id, t("Начните с /start"), true);
    }
    const emp = data.slice(4);
    await answer(cq.id);
    const payload = {
      ...dialog.payload,
      employment_type: emp
    };
    if (emp === "selfemployed") {
      await setDialog(cq.from.id, "new_self_phone", payload);
      return send(chat, "🧾 Самозанятый.\nВведите телефон для «Мой налог» (часто тот же, что в Яндекс Про),\n" + "или отправьте контактом:", PHONE_KB());
    }
    if (emp === "individual_entrepreneur") {
      await setDialog(cq.from.id, "new_tax_system", payload);
      return send(chat, t("Система налогообложения ИП:"), {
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
      return answer(cq.id, t("Начните с /start"), true);
    }
    const tax = data.slice(4);
    await answer(cq.id, tax);
    await setDialog(cq.from.id, "new_ie_address", {
      ...dialog.payload,
      tax_system: tax
    });
    return send(chat, t("Введите <b>адрес регистрации ИП</b> (как в документах):"));
  }
  if (data.startsWith("NVAT|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_ie_vat") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const vat = data.slice(5) === "1";
    await answer(cq.id, vat ? "с НДС" : "без НДС");
    await setDialog(cq.from.id, "new_ie_inn", {
      ...dialog.payload,
      value_added_tax: vat
    });
    return send(chat, t("ИНН ИП: <b>12 цифр</b>. Телефон сюда не подходит."));
  }
  // выбор страны ВУ на онбординге
  if (data.startsWith("NVC|")) {
    const dialog = await getDialog(cq.from.id);
    if (!dialog || dialog.step !== "new_vu_country") {
      return answer(cq.id, t("Начните с /start"), true);
    }
    const country = data.slice(4);
    await answer(cq.id, country.toUpperCase());
    await setDialog(cq.from.id, "new_vu_issue", {
      ...dialog.payload,
      license_country: country
    });
    return send(chat, t("Дата выдачи ВУ в формате <b>ДД.ММ.ГГГГ</b>:"));
  }
  // выбор режима — можно без привязки к парку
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
        if (!p) return send(chat, t("Парк недоступен."));
        const d = await refresh(p, linked.driver);
        const freshLink = {
          ...linked.link,
          path: "new",
          is_existing: false
        };
        const [text, kb] = await cabinet(p, d, freshLink);
        return edit(chat, msgId, "Кабинет:\n\n" + text, kb);
      }
      return beginNewDriver(chat, cq.from.id);
    }
    if (linked) {
      await setDriverPath(cq.from.id, "existing");
      const p = await park();
      if (!p) return send(chat, t("Парк недоступен."));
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
  if (data === "V" || data === "VSHOW" || data === "VOK") {
    await answer(cq.id);
    if (data === "VSHOW") {
      const vpn = await getVpn(d.id);
      if (vpn?.access_uri) return sendVpnKey(chat, vpn.access_uri);
      return send(chat, t("Ключ не найден. Нажмите «Получить VPN»."), driverKb(!!staff));
    }
    if (data === "V") {
      return askVpnPaymentConfirm(chat, p, d, link);
    }
    // VOK — подтвердили оплату
    return issueVpn(chat, cq.from.id, p, d, link);
  }
  if (data === "C") {
    await answer(cq.id);
    return startContract(chat, cq.from.id, d, !!staff);
  }
  if (data === "COK") {
    const dialog = await getDialog(cq.from.id);
    await answer(cq.id);
    if (!dialog || dialog.step !== "confirm") {
      return send(chat, t("Данные устарели. Начните договор заново."), driverKb(!!staff));
    }
    return finishContract(chat, cq.from.id, d, dialog.payload, !!staff);
  }
  if (data === "B") {
    await answer(cq.id);
    // Город и 6%/8% — только в этом флоу, не при «Уже работаю».
    return askShiftCity(chat, msgId);
  }
  // город при «Включить смену» → далее выбор авто; % применится после оплаты
  if (data.startsWith("SCY|")) {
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
    const [text, kb] = await shiftCarPickScreen(p, d);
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
          btn(t("🔍 Другой номер"), "CA")
        ],
        [
          btn(t("⬅️ В кабинет"), "R")
        ]
      ]);
    }
    const resolved = resolveClassFromCar(car.brand, car.model, undefined, undefined, carLabel(car));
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
      return answer(cq.id, t("Сначала найдите авто по номеру"), true);
    }
    const carId = String(dialog.payload.car_id || "");
    const carClass = dialog.payload.car_class;
    if (!carId || !carClass || !CAR_CLASSES.includes(carClass)) {
      await clearDialog(cq.from.id);
      return answer(cq.id, t("Данные устарели — найдите авто снова"), true);
    }
    await answer(cq.id, t("⏳ Привязываю авто…"));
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
            btn(t("🔍 Другой номер"), "CA")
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
  if (data === "Y") return buyShift(cq, p, d, link);
  if (data === "X") {
    const shift = await activeShift(d.id);
    if (shift && !canSelfEndShift(shift.started_at)) {
      return answer(cq.id, t("🔒 Отключить можно с {0}", selfEndLabel(shift.started_at)), true);
    }
    if (!shift) {
      await answer(cq.id, t("Смена не подключена"));
    } else {
      await answer(cq.id);
      return edit(chat, msgId, "⛔ <b>Отключить смену?</b>\n\nДеньги за уже списанный день не возвращаются. Дальше списаний не будет.", [
        [
          btn(t("✅ Отключить"), "XY"),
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
      return answer(cq.id, t("🔒 Отключить можно с {0}", selfEndLabel(shift.started_at)), true);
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
    await answer(cq.id, t("Смена отключена"));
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
      await answer(cq.id, t("Сначала введите госномер"), true);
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
    return send(chat, `✅ ${esc(row.brand)} ${esc(row.model)} · ${esc(formatCatalogClass(row.default_class))}\n\n` + "📅 Введите <b>год выпуска</b> (как в СТС), например <code>2018</code>:");
  }
  if (data.startsWith("CCCOL|")) {
    const idx = Number(data.slice(6));
    const color = CAR_COLORS[idx];
    if (!color) return answer(cq.id, t("Цвет не найден"), true);
    await answer(cq.id, color);
    payload.color = color;
    await setDialog(cq.from.id, "add_car_vin", payload);
    return send(chat, "🔢 Введите <b>VIN</b> (11–17 символов, латиница/цифры):\n" + "Пример: <code>XW8ZZZ61ZHG012345</code>");
  }
  if (data.startsWith("CCTR|")) {
    const code = data.slice(5);
    if (!TRANSMISSIONS.some((t)=>t.code === code)) {
      return answer(cq.id, t("Неизвестная КПП"), true);
    }
    await answer(cq.id, transmissionLabel(code));
    payload.transmission = code;
    await setDialog(cq.from.id, "add_car_fuel", payload);
    return askCreateCarFuel(chat);
  }
  if (data.startsWith("CCFU|")) {
    const code = data.slice(5);
    if (!FUEL_TYPES.some((t)=>t.code === code)) {
      return answer(cq.id, t("Неизвестное топливо"), true);
    }
    await answer(cq.id, fuelLabel(code));
    payload.fuel_type = code;
    await setDialog(cq.from.id, "add_car_create_confirm", payload);
    return edit(chat, msgId, createCarSummary(payload), [
      [
        btn(t("✅ Создать и привязать"), "CCY"),
        btn("❌ Отмена", "R")
      ]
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
    const transmission = String(payload.transmission || "");
    const fuelType = String(payload.fuel_type || "");
    const carClass = payload.car_class;
    if (!plate || !brand || !model || !color || !year || !vin || !sts || !TRANSMISSIONS.some((t)=>t.code === transmission) || !FUEL_TYPES.some((t)=>t.code === fuelType) || !carClass || !CAR_CLASSES.includes(carClass)) {
      await clearDialog(cq.from.id);
      return answer(cq.id, t("Данные неполные — начните снова"), true);
    }
    await answer(cq.id, t("⏳ Создаю авто в Яндекс Про…"));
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
          btn(t("🔍 Другой номер"), "CA")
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
            btn(t("⬅️ В кабинет"), "R")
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
  const dialog = await getDialog(cq.from.id);
  if (!dialog || dialog.step !== "shift_confirm") {
    return answer(cq.id, t("Сначала выберите авто"), true);
  }
  const carId = String(dialog.payload.car_id || "");
  const carClass = dialog.payload.car_class;
  const price = Number(dialog.payload.price);
  if (!carId || !carClass || !CAR_CLASSES.includes(carClass) || !(price > 0)) {
    await clearDialog(cq.from.id);
    return answer(cq.id, t("Данные устарели — выберите авто снова"), true);
  }
  const label = CAR_CLASS_LABEL[carClass];
  if (await activeShift(d.id)) {
    await clearDialog(cq.from.id);
    await answer(cq.id, t("Смена уже подключена"));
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
  const nextCharge = nextShiftChargeAt(now);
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
  await answer(cq.id, t("⏳ Включаю смену…"));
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
          btn(t("⬅️ Выбрать авто"), "B")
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
    await chargeDriver(p, d, price, `Смена «Империя» (${label}), день 1, ${fmt(now.toISOString())}`, shiftChargeIdempotency(shift.id, now));
  } catch (e) {
    console.error("списание смены:", e);
    await sb.from("shifts").update({
      status: "failed",
      error: String(e).slice(0, 500)
    }).eq("id", shift.id);
    await clearDialog(cq.from.id);
    return edit(chat, msgId, `❌ Не удалось оплатить смену: ${esc(String(e).slice(0, 180))}`, [
      [
        btn(t("⬅️ В кабинет"), "R")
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
  const dialogCity = parseCityCode(String(dialog.payload.city || d.city || "spb"));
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
    workPctNote = t("{0}% (не удалось сменить в Fleet — диспетчер)", shiftPct);
  }
  await clearDialog(cq.from.id);
  const [text, kb] = await cabinet(p, d, link);
  const carName = carMeta ? carLabel(carMeta) : String(dialog.payload.car_label || "");
  const shiftTitle = carName ? `${t(label)} · ${carName}` : t(label);
  return edit(chat, msgId, t("✅ <b>Смена включена</b> ({0}).\nСписано сегодня {1}; дальше — ежедневно в 23:58 МСК, пока смена включена.\nОтключить можно через 144 часа с момента включения.\nУсловия работы: <b>{2}</b>.", esc(shiftTitle), money(price), esc(t(workPctNote))) + "\n\n" + text, kb);
}
async function ensureBotSettings() {
  if (settings?.token && settings?.webhook_secret) return;
  let token = envTrim("IMPERIA_BOT_TOKEN");
  let webhook = envTrim("IMPERIA_WEBHOOK_SECRET");
  if (!token || !webhook) {
    const { data } = await sb.rpc("imperia_bot_settings").single();
    if (!token && data?.token) token = String(data.token).trim();
    if (!webhook && data?.webhook_secret) webhook = String(data.webhook_secret).trim();
  }
  // Пустая строка не считается секретом: иначе отсутствующий заголовок webhook
  // совпадает с пустым секретом и запрос проходит.
  if (!token || !webhook) throw new Error("not configured");
  settings = {
    token,
    webhook_secret: webhook
  };
}
/** setWebhook только из секретов функции. Значения не логируются. */ async function registerTelegramWebhook() {
  const token = envTrim("IMPERIA_BOT_TOKEN");
  const secret = envTrim("IMPERIA_WEBHOOK_SECRET");
  const base = envTrim("SUPABASE_URL").replace(/\/$/, "");
  if (!token || !secret || !base) return "not configured";
  const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      url: `${base}/functions/v1/imperia-bot`,
      secret_token: secret,
      allowed_updates: [
        "message",
        "callback_query"
      ]
    })
  });
  if (!res.ok) {
    console.error("setWebhook http", res.status);
    return "failed";
  }
  try {
    const data = await res.json();
    if (data?.ok === true) return "ok";
  } catch  {
  /* тело ответа не логируем */ }
  console.error("setWebhook rejected");
  return "failed";
}
function taskSecretOk(secret) {
  const billing = Deno.env.get("IMPERIA_BILLING_SECRET") || "";
  const webhook = settings?.webhook_secret || "";
  return !!secret && (secret === billing || !!webhook && secret === webhook);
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
 * Ежедневные списания смен (cron в 23:58 МСК): только source=bot, пока status=active.
 * Смена не останавливается на 6-м дне: следующее списание всегда 23:58, пока водитель
 * сам не выключит смену. Пол −8000 остаётся. ended не биллим.
 * source=import никогда не биллим.
 * Пачка SHIFT_BILLING_BATCH + self-continue (не .limit(100/500) одной пачкой).
 */ const SHIFT_BILLING_BATCH = 20;
async function processShiftBilling(p, limit = SHIFT_BILLING_BATCH) {
  const now = new Date();
  const nowIso = now.toISOString();
  const batch = Math.max(1, Math.min(40, limit));
  const { data: due } = await sb.from("shifts").select("*").eq("status", "active").eq("park_id", p.id).eq("source", "bot").lte("next_charge_at", shiftBillingDueBefore(now)).order("next_charge_at", {
    ascending: true
  }).limit(batch);
  // Claim each due row before charging so a parallel cron/continue cannot take it.
  // Lease expires if this isolate dies; the next run retries with the day idempotency key.
  const leaseUntil = new Date(now.getTime() + 6 * 60_000).toISOString();
  const claimed = [];
  for (const row of due || []){
    const { data: got } = await sb.from("shifts").update({
      next_charge_at: leaseUntil
    }).eq("id", row.id).eq("status", "active").eq("park_id", p.id).eq("next_charge_at", row.next_charge_at).select("*").maybeSingle();
    if (got) claimed.push({
      ...got,
      next_charge_at: row.next_charge_at
    });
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
  for (const row of claimed){
    if (String(row.source || "") !== "bot") {
      await sb.from("shifts").update({
        next_charge_at: null
      }).eq("id", row.id);
      skipped++;
      continue;
    }
    const price = Number(row.price);
    if (!(price > 0)) {
      skipped++;
      continue;
    }
    const count = Number(row.charge_count || 0);
    const { data: d0 } = await sb.from("drivers").select("*").eq("id", row.driver_id).maybeSingle();
    if (!d0) {
      skipped++;
      continue;
    }
    let d = {
      ...d0,
      balance: Number(d0.balance)
    };
    d = await refresh(p, d);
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
      if (tgId) {
        try {
          await withDriverLanguage(tgId, async ()=>{
            await send(tgId, notify());
          });
        } catch (e) {
          console.error("shift billing notify:", row.id, e);
        }
      }
    };
    if (isBelowShiftBalanceFloor(d.balance) || !canAffordShiftCharge(d.balance, price)) {
      await endShift("баланс ниже лимита −8000", ()=>t("💰 Пополните баланс: на счёте {0}, лимит смены {1}. Смена отключена; условия работы: <b>{2}%</b>.", money(d.balance), money(SHIFT_BALANCE_FLOOR), SHIFT_OFF_PARK_PERCENT));
      try {
        await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, {
          preferShift: false
        });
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
      await chargeDriver(p, d, price, `Смена «Империя» (ежедневно), день ${dayNum}, ${fmt(nowIso)}`, idem);
    } catch (e) {
      console.error("shift billing charge:", row.id, e);
      await endShift("ошибка списания", ()=>t("🕐 Смена отключена: не удалось списать {0} (день {1}). Условия: <b>{2}%</b>. Обратитесь к диспетчеру.", money(price), dayNum, SHIFT_OFF_PARK_PERCENT));
      try {
        await setDriverWorkPercent(sb, p, d.id, SHIFT_OFF_PARK_PERCENT, {
          preferShift: false
        });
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
      next_charge_at: next
    }).eq("id", row.id);
    await sb.from("drivers").update({
      balance: d.balance - price
    }).eq("id", d.id);
    charged++;
    const tgId = row.telegram_id ? Number(row.telegram_id) : null;
    if (tgId) {
      try {
        await withDriverLanguage(tgId, async ()=>{
          await send(tgId, t("💳 Списание смены: <b>{0}</b> (день {1}).\nСледующее: {2} (23:58 МСК).\nСмена списывается каждый день, пока вы её не отключите.", money(price), newCount, fmt(next)));
        });
      } catch (e) {
        console.error("shift billing receipt:", row.id, e);
      }
    }
  }
  const { count: left } = await sb.from("shifts").select("id", {
    count: "exact",
    head: true
  }).eq("status", "active").eq("park_id", p.id).eq("source", "bot").lte("next_charge_at", shiftBillingDueBefore());
  return {
    charged,
    ended,
    skipped,
    left: left ?? 0
  };
}
async function processShiftBillingRun(p) {
  const started = Date.now();
  let charged = 0;
  let ended = 0;
  let skipped = 0;
  let left = 0;
  let prevLeft = Number.POSITIVE_INFINITY;
  for(let i = 0; i < 12; i++){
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
  return {
    charged,
    ended,
    skipped,
    left
  };
}
async function continueShiftBillingIfLeft(left) {
  if (!(left > 0)) return;
  // enqueue_shift_billing uses the same pg_net path as cron. Self-fetch from the
  // isolate did not arrive, so the tail stayed unpaid after the first batch.
  const { error } = await sb.rpc("enqueue_shift_billing", {
    p_bot: "imperia"
  });
  if (error) console.error("enqueue_shift_billing:", error.message);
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
  // Ставит webhook из секретов функции. Без IMPERIA_BOT_TOKEN и
  // IMPERIA_WEBHOOK_SECRET Telegram не вызывается.

  if (task === "dispatch_probe") {
    try { await ensureBotSettings(); } catch { return new Response("not configured", { status: 500 }); }
    const secret = req.headers.get("x-imperia-secret") || "";
    if (!taskSecretOk(secret)) return new Response("forbidden", { status: 403 });
    const body = req.method === "POST" ? await req.json().catch(()=>({})) : {};
    const result = await processDispatchProbe(body);
    return new Response(JSON.stringify({ ok: true, ...result }), { headers: { "Content-Type": "application/json" } });
  }
  if (task === "set_webhook") {
    const result = await registerTelegramWebhook();
    const status = result === "ok" ? 200 : result === "not configured" ? 500 : 502;
    return new Response(result === "ok" ? "ok" : result, {
      status
    });
  }
  if (task === "brand") {
    try {
      const result = await applyBotBrand();
      return new Response(JSON.stringify(result), {
        status: result.ok ? 200 : 502,
        headers: {
          "Content-Type": "application/json"
        }
      });
    } catch (e) {
      console.error("brand:", e);
      const msg = String(e instanceof Error ? e.message : e);
      const status = msg.includes("not configured") ? 500 : 502;
      return new Response(status === 500 ? "not configured" : "brand failed", {
        status
      });
    }
  }
  // Только флаги: значения секретов и id парка не возвращаются.
  if (task === "park_status") {
    const env = !!(envTrim("IMPERIA_FLEET_PARK_ID") && envTrim("IMPERIA_FLEET_CLIENT_ID") && envTrim("IMPERIA_FLEET_API_KEY"));
    let resolved = false;
    let localId = false;
    try {
      const p = await park();
      resolved = !!p?.fleet_park_id && !!p.client_id && !!p.api_key;
      localId = /^[0-9a-f-]{36}$/i.test(p?.id || "");
    } catch  {
      resolved = false;
    }
    return new Response(JSON.stringify({
      env,
      resolved,
      local_id: localId
    }), {
      headers: {
        "Content-Type": "application/json"
      }
    });
  }
  if (task === "sync_morning_flat_secret") {
    try {
      const stored = await storeMorningFlatSecret();
      return new Response(JSON.stringify({
        ok: stored
      }), {
        headers: {
          "Content-Type": "application/json"
        }
      });
    } catch (e) {
      console.error("sync_morning_flat_secret", e instanceof Error ? e.message : e);
      return new Response(JSON.stringify({
        ok: false
      }), {
        status: 500,
        headers: {
          "Content-Type": "application/json"
        }
      });
    }
  }
  // Внутренние задачи (cron / ручной вызов).
  if (task === "vpn_billing" || task === "shift_report" || task === "shift_billing" || task === "import_active_shifts" || task === "referral_settle" || task === "morning_flat" || task === "keep_flat_3" || task === "approve_app") {
    try {
      await ensureBotSettings();
    } catch  {
      return new Response("not configured", {
        status: 500
      });
    }
    const secret = req.headers.get("x-imperia-secret") || "";
    if (!taskSecretOk(secret)) return new Response("forbidden", {
      status: 403
    });
    try {
      if (task === "vpn_billing") {
        const p = await park();
        if (!p) return new Response("no park", {
          status: 500
        });
        await processVpnBilling(p);
        return new Response("ok");
      }
      if (task === "shift_billing") {
        const p = await park();
        if (!p) return new Response("no park", {
          status: 500
        });
        const result = await processShiftBillingRun(p);
        // Continue through pg_net (same path as cron). Isolate self-fetch did not run.
        if (result.left > 0) await continueShiftBillingIfLeft(result.left);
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
      if (task === "keep_flat_3") {
        // Водители сами включают смену: 6% или 8% по городу. Обратно на 3% не переводим.
        return new Response(JSON.stringify({
          ok: true,
          skipped: "stopped"
        }), {
          headers: {
            "Content-Type": "application/json"
          }
        });
      }
      if (task === "morning_flat") {
        const window = morningFlatWindow();
        if (window === "before") {
          const clock = moscowClock();
          return new Response(JSON.stringify({
            ok: true,
            skipped: "before",
            date: clock.date,
            hour: clock.hour,
            minute: clock.minute
          }), {
            headers: {
              "Content-Type": "application/json"
            }
          });
        }
        if (window === "closed") {
          await sb.rpc("imperia_unschedule_morning_flat");
          return new Response(JSON.stringify({
            ok: true,
            skipped: "window_closed"
          }), {
            headers: {
              "Content-Type": "application/json"
            }
          });
        }
        const p = await park();
        if (!p || !/импери/i.test(p.name || "")) return new Response("no park", {
          status: 500
        });
        const result = await processMorningFlat(p);
        return new Response(JSON.stringify({
          ok: true,
          ...result
        }), {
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
      if (task === "approve_app") {
        const appId = url.searchParams.get("id") || "";
        if (appId !== "9b355b54-6555-4b03-85c5-3584a04e1bf2") {
          return new Response(JSON.stringify({
            ok: false,
            error: "wrong app"
          }), {
            status: 400,
            headers: {
              "Content-Type": "application/json"
            }
          });
        }
        const p = await park();
        if (!p || !/импери/i.test(p.name || "")) return new Response("no park", {
          status: 500
        });
        const { data: app } = await sb.from("imperia_park_applications").select("*").eq("id", appId).maybeSingle();
        if (!app) {
          return new Response(JSON.stringify({
            ok: false,
            error: "no app"
          }), {
            status: 404,
            headers: {
              "Content-Type": "application/json"
            }
          });
        }
        const phone = String(app.yandex_phone || "");
        const crm = await findInParkByPhone(sb, phone);
        let fleetId = "";
        try {
          const listed = await fleet(p, "/v1/parks/driver-profiles/list", {
            query: {
              park: {
                id: p.fleet_park_id
              },
              text: phone
            },
            fields: {
              driver_profile: [
                "id",
                "phones",
                "first_name",
                "last_name",
                "work_status"
              ]
            },
            limit: 20
          });
          const want = phone.replace(/\D/g, "").slice(-10);
          for (const item of listed.driver_profiles || []){
            const dp = item.driver_profile || {};
            const phones = Array.isArray(dp.phones) ? dp.phones : [];
            if (phones.some((ph)=>String(ph).replace(/\D/g, "").slice(-10) === want) && dp.id) {
              fleetId = String(dp.id);
              break;
            }
          }
        } catch (e) {
          return new Response(JSON.stringify({
            ok: false,
            error: "fleet lookup: " + String(e instanceof Error ? e.message : e).slice(0, 240)
          }), {
            status: 502,
            headers: {
              "Content-Type": "application/json"
            }
          });
        }
        if (crm?.id || fleetId) {
          return new Response(JSON.stringify({
            ok: true,
            already: true,
            driver_id: String(crm?.id || fleetId),
            charged: false,
            app_status: app.status
          }), {
            headers: {
              "Content-Type": "application/json"
            }
          });
        }
        if (app.status !== "pending") {
          return new Response(JSON.stringify({
            ok: false,
            error: "not pending",
            app_status: app.status
          }), {
            status: 409,
            headers: {
              "Content-Type": "application/json"
            }
          });
        }
        const city = app.city === "msk" || app.city === "other" || app.city === "spb" ? app.city : "spb";
        const { driverId } = await createDriverInPark(sb, p, {
          phone,
          fullName: String(app.full_name),
          licenseNumber: String(app.license_number),
          licenseCountry: String(app.license_country || "rus"),
          licenseIssue: String(app.license_issue).slice(0, 10),
          licenseExpiry: String(app.license_expiry).slice(0, 10),
          telegramId: Number(app.telegram_id),
          employmentType: app.employment_type,
          selfemployedPhone: app.selfemployed_phone ? String(app.selfemployed_phone) : undefined,
          taxSystem: app.tax_system,
          inn: (()=>{
            const raw = app.payload && typeof app.payload === "object" ? app.payload.inn : "";
            return normalizePersonInn(raw ? String(raw) : "") || undefined;
          })(),
          idDocAddress: app.id_doc_address ? String(app.id_doc_address) : undefined,
          valueAddedTax: typeof app.value_added_tax === "boolean" ? app.value_added_tax : undefined,
          city,
          parkPercent: NEW_DRIVER_PARK_PERCENT,
          carBrand: app.car_brand ? String(app.car_brand) : undefined,
          carModel: app.car_model ? String(app.car_model) : undefined,
          carClass: app.car_class ? String(app.car_class) : undefined,
          carClassSource: app.car_class ? "catalog" : undefined
        });
        await sb.from("imperia_park_applications").update({
          status: "approved",
          driver_id: driverId,
          reviewed_at: new Date().toISOString()
        }).eq("id", appId).eq("status", "pending");
        await finishParkAddAndOpenCabinet(Number(app.telegram_id), Number(app.telegram_id), p, driverId, phone);
        const { data: dRow } = await sb.from("drivers").select("*").eq("id", driverId).maybeSingle();
        let charged = false;
        let feeError = "";
        if (dRow) {
          const fee = await chargeConnectFeeAndMaybeBonus(p, {
            ...dRow,
            balance: Number(dRow.balance || 0)
          }, {
            id: appId,
            referrer_staff_id: app.referrer_staff_id ? String(app.referrer_staff_id) : null,
            referral_code_used: app.referral_code_used ? String(app.referral_code_used) : null
          });
          charged = !!fee.charged;
          feeError = fee.charged ? "" : String(fee.error || "");
          if (fee.charged) {
            try {
              await withDriverLanguage(Number(app.telegram_id), async ()=>{
                await send(Number(app.telegram_id), t("💳 С баланса списано <b>{0} ₽</b> — плата за подключение к парку «Империя».", CONNECT_FEE));
              });
            } catch  {}
          }
        }
        return new Response(JSON.stringify({
          ok: true,
          already: false,
          driver_id: driverId,
          charged,
          fee_error: feeError.slice(0, 200)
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
    const from = update.callback_query?.from || update.message?.from;
    const tgId = Number(from?.id);
    const language = Number.isFinite(tgId) ? await readLanguage(sb, tgId) : null;
    await withLanguage(language, async ()=>{
      if (update.callback_query) await onCallback(update.callback_query);
      else if (update.message) await onMessage(update.message);
    });
  } catch (e) {
    console.error("ошибка обработки:", e);
  }
  return new Response("ok");
});
