export const parks = [
  "intercity2",
  "halva",
  "imperia",
  "amira",
  "finik",
  "jigit"
];
export const topics = [
  "greeting",
  "thanks",
  "clarify",
  "shift_rules",
  "app_help",
  "sms_safety",
  "answer"
];
export const table = "park_grok_exchange";
export const hex = (b)=>Array.from(b, (x)=>x.toString(16).padStart(2, "0")).join("");
export async function ticketHash(s) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
}
export function depersonalizeQuestion(raw) {
  return String(raw || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[почта]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]")
    .replace(/\+?\d[\d\s\-()]{8,}\d/g, "[телефон]")
    .replace(/\b\d{13,19}\b/g, "[карта]")
    .replace(/[A-HJ-NPR-Z0-9]{17}/gi, "[vin]")
    .replace(/[A-ZА-Я]\s?\d{3}\s?[A-ZА-Я]{2}\s?\d{2,3}/gi, "[госномер]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}
export function safeQuestion(raw) {
  if (typeof raw !== "string") return null;
  const s = depersonalizeQuestion(raw);
  if (s.length < 1 || s.length > 500) return null;
  return s;
}
export function normalizedLanguage(x) {
  return x === "tg" || x === "uz" || x === "ky" ? x : "ru";
}
function leaksPii(text) {
  return /https?:|www\.|\+?\d[\d\s\-()]{8,}\d|\b\d{13,19}\b|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|парол|код из смс|напишите код|пришлите код|номер карты|реквизит/i.test(text);
}
function claimsDone(text) {
  return /(я |мы )?(уже )?(вернул|вернули|возвращаю|отключил смену|включил смену|поставил класс|сменил класс|подключил экспресс|изменил лимит|перевёл|перевел деньги)/i.test(text);
}
export function validated(topic, raw) {
  if (topic === "staff" && raw === "") return {
    topic,
    text: ""
  };
  if (typeof topic !== "string" || typeof raw !== "string") return null;
  if (topic !== "answer" && !topics.includes(topic)) return null;
  const text = raw.trim().normalize("NFKC");
  if (text.length < 3 || text.length > 1200) return null;
  if (leaksPii(text) || claimsDone(text)) return null;
  if (topic === "sms_safety" && !/никому не|никогда не|не сообщайте|не отправляйте|hech kimga|ҳеч кимга|ба касе|эч кимге/iu.test(text)) return null;
  return {
    topic: topic === "answer" || topics.includes(topic) ? topic : "answer",
    text
  };
}
