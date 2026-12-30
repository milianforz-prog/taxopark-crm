import { AsyncLocalStorage } from "node:async_hooks";
import { menu } from "./menu.ts";
import { registration } from "./registration.ts";
import { cars } from "./cars.ts";
import { services } from "./services.ts";
import { shifts } from "./shifts.ts";
import { referrals } from "./referrals.ts";
import { dispatch } from "./dispatch.ts";
import { sms } from "./sms.ts";
import { park } from "./park.ts";
// Add a column to every dictionary, a language here and a migration extending the CHECK.
export const languages = {
  ru: {
    native: "Русский",
    name: "русский",
    column: null
  },
  uz: {
    native: "O‘zbekcha",
    name: "узбекский (латиница)",
    column: 0
  },
  tg: {
    native: "Тоҷикӣ",
    name: "таджикский",
    column: 1
  },
  ky: {
    native: "Кыргызча",
    name: "кыргызский",
    column: 2
  }
};
export const codes = Object.keys(languages);
export function isLanguage(value) {
  return typeof value === "string" && Object.hasOwn(languages, value);
}
export const dictionaries = [
  menu,
  registration,
  cars,
  services,
  shifts,
  referrals,
  dispatch,
  sms,
  park
];
const catalog = new Map(dictionaries.flatMap((part)=>Object.entries(part)));
// Interpolate once, after translation. Never translate names, user input, HTML or API data.
export function translator(language) {
  const column = languages[language].column;
  return (template, ...params)=>{
    const text = column == null ? template : catalog.get(template)?.[column] ?? template;
    return text.replace(/\{(\d+)\}/g, (match, i)=>params[i] == null ? match : String(params[i]));
  };
}
// One isolated context per Telegram update, never a mutable global "current language".
// Cron, staff → driver and driver → referrer must select the actual recipient explicitly.
const context = new AsyncLocalStorage();
export const currentLanguage = ()=>context.getStore() ?? null;
export const withLanguage = (language, fn)=>context.run(language, fn);
export const t = (key, ...args)=>translator(currentLanguage() ?? "ru")(key, ...args);
/** Exact catalog lines, including paragraphs joined by a blank line. Unknown text stays as written. */ export function knownPhrase(template) {
  return catalog.has(template);
}
export function localizeOutgoing(language, text) {
  const tr = translator(language);
  return text.split("\n\n").map((part)=>tr(part)).join("\n\n");
}
/** Known VPN/billing reasons are translated. Anything else becomes the dispatcher fallback. */ export function localizeReason(language, reason) {
  const raw = String(reason || "").trim();
  const tr = translator(language);
  if (raw && catalog.has(raw)) return tr(raw);
  return tr("обратитесь к диспетчеру");
}
/** New, unlinked drivers choose a language before onboarding. Staff-only chats stay in Russian. */ export function needsLanguageChoice(saved, linked, staffOnly) {
  return saved == null && !linked && !staffOnly;
}
const TABLE = "imperia_driver_language";
export async function readLanguage(sb, telegramId) {
  try {
    const { data, error } = await sb.from(TABLE).select("language").eq("telegram_id", telegramId).maybeSingle();
    if (error) throw error;
    return isLanguage(data?.language) ? data.language : null;
  } catch (error) {
    console.error("imperia: cannot read language", error);
    // Existing drivers and staff must still be able to work during an outage.
    return "ru";
  }
}
export async function saveLanguage(sb, telegramId, language) {
  try {
    const { error } = await sb.from(TABLE).upsert({
      telegram_id: telegramId,
      language,
      updated_at: new Date().toISOString()
    }, {
      onConflict: "telegram_id"
    });
    if (error) throw error;
    return true;
  } catch (error) {
    console.error("imperia: cannot save language", error);
    return false;
  }
}
export async function translatorFor(sb, telegramId) {
  return translator(await readLanguage(sb, telegramId) ?? "ru");
}
export const BTN_LANGUAGE = "🌐 Сменить язык";
export function languageButton() {
  return {
    text: t(BTN_LANGUAGE),
    callback_data: "LANG"
  };
}
export const languagePrompt = "🌐 Выберите язык · Tilni tanlang\nЗабонро интихоб кунед · Тилди тандаңыз";
export function languageKeyboard() {
  const inline_keyboard = [];
  for(let i = 0; i < codes.length; i += 2){
    inline_keyboard.push(codes.slice(i, i + 2).map((code)=>({
        text: languages[code].native,
        callback_data: `LANG|${code}`
      })));
  }
  return {
    inline_keyboard
  };
}
// Telegram can send a keyboard from an older message, including a previous language.
export function replyAliases(buttons) {
  const aliases = new Map();
  for (const code of codes){
    const translate = translator(code);
    for (const key of buttons)aliases.set(translate(key), key);
  }
  return aliases;
}
