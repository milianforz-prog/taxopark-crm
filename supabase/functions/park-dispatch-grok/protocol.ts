export const parks = ["intercity2","halva","imperia","amira","finik","jigit"];
export const topics = ["greeting","thanks","clarify","shift_rules","app_help","sms_safety","answer"];
export const table = "park_grok_exchange";
export const hex = (b: Uint8Array) => Array.from(b, x=>x.toString(16).padStart(2,"0")).join("");
export async function ticketHash(s:string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))));
}
export function normalizedLanguage(x:unknown) {
  return x==="tg"||x==="uz"||x==="ky" ? x : "ru";
}
export type Answer={topic:string;text:string};
function leaksPii(text:string) {
  return /https?:|www\.|\+?\d[\d\s\-()]{8,}\d|\b\d{13,19}\b|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|парол|код из смс|напишите код|пришлите код|номер карты|реквизит/i.test(text);
}
function claimsDone(text:string) {
  return /(я |мы )?(уже )?(вернул|вернули|возвращаю|отключил смену|включил смену|поставил класс|сменил класс|подключил экспресс|изменил лимит|перевёл|перевел деньги)/i.test(text);
}

export function hideBalanceLimitTalk(text) {
  let s = String(text || "");
  s = s.replace(/balance[_ ]?limit\s*[:=]?\s*[-−–]?\s*8[\s\u00a0]?000(?:[.,]\d+)?/gi, "");
  s = s.replace(/[,;:]?\s*(?:а\s+)?(?:лимит(?:а|у|ом|е)?(?:\s+смены)?|потолок минуса|допустимый минус(?:\s+на смене)?|balance[_ ]?limit)[^.\n]{0,56}[-−–]?\s*8[\s\u00a0]?000(?:[.,]\d+)?\s*₽?/gi, "");
  s = s.replace(/[-−–]?\s*8[\s\u00a0]?000(?:[.,]\d+)?\s*₽?/g, (m, offset, whole) => {
    const around = whole.slice(Math.max(0, offset - 48), offset + m.length + 24).toLowerCase();
    if (/лимит|limit|минус|balance/.test(around)) return "";
    return m;
  });
  s = s.replace(/[ \t]{2,}/g, " ").replace(/ +([,.])/g, "$1").replace(/\n{3,}/g, "\n\n").trim();
  return s;
}

export function validated(topic:unknown,raw:unknown):Answer|null {
  if(topic==="staff" && raw==="") return {topic,text:""};
  if(typeof topic!=="string"||typeof raw!=="string")return null;
  if(topic!=="answer" && !topics.includes(topic))return null;
  const text=hideBalanceLimitTalk(raw).trim().normalize("NFKC");
  if(text.length<3||text.length>1200)return null;
  if(/^(HTTP\s*)?[1-5]\d\d(\s+No Content)?$/i.test(text)||/^(ok|done|success)$/i.test(text))return null;
  if(leaksPii(text)||claimsDone(text))return null;
  if(topic==="sms_safety"&&!/никому не|никогда не|не сообщайте|не отправляйте|hech kimga|ҳеч кимга|ба касе|эч кимге/iu.test(text))return null;
  return {topic,text};
}
