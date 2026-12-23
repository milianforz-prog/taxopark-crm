import { buildDecision, decisionCard, needsStaff, requestKind } from "./decision.ts";
import { refundAsk } from "./refund.ts";

const CLASS_LABEL = {
  econom: "Эконом", comfort: "Комфорт", comfort_plus: "Комфорт+", business: "Бизнес", premier: "Премьер", ultima: "Ультима", minivan: "Минивэн"
};
export function depersonalize(text) {
  return String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[почта]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]")
    .replace(/\+?\d[\d\s\-()]{8,}\d/g, "[телефон]")
    .replace(/\b\d{10,12}\b/g, "[инн]")
    .replace(/\b\d{6,}\b/g, "[номер]")
    .replace(/\b\d{4}\s?\d{6}\b/g, "[документ]")
    .replace(/[A-HJ-NPR-Z0-9]{17}/gi, "[vin]")
    .replace(/[A-ZА-Я]\s?\d{3}\s?[A-ZА-Я]{2}\s?\d{2,3}/gi, "[госномер]")
    .replace(/\b\d{2}\s?[A-ZА-Я]{2}\s?\d{6}\b/gi, "[стс]")
    .slice(0, 500);
}
function depersonalizeFacts(facts) {
  const src = facts && typeof facts === "object" ? facts : {};
  const charges = Array.isArray(src.charges) ? src.charges.map((row)=>depersonalize(String(row || ""))) : [];
  return {
    class: src.class ?? null,
    price: src.price ?? null,
    shift: src.shift ?? null,
    charges,
    car: depersonalize(String(src.car || "")),
    express: !!src.express,
    bonus: depersonalize(String(src.bonus || ""))
  };
}
export function driverReply(plan, facts, lang) {
  const cls = facts.classLabel || CLASS_LABEL[facts.carClass] || "не указан";
  const price = facts.correctPrice != null ? String(facts.correctPrice).replace(".", ",") : "";
  const lines = [];
  if (plan.kind === "refund_status") {
    lines.push(plan.already ? plan.reason : "В истории Fleet возврата пока не видно.");
    lines.push("Новый возврат без подтверждения сотрудника не делаю.");
  } else if (plan.kind === "refund") {
    if (facts.charges?.length) {
      lines.push("Посмотрел списания в Fleet.");
      for (const row of facts.charges.slice(-4)) lines.push(row);
    }
    lines.push("Сейчас класс «" + cls + "»" + (price ? ", смена " + price + " ₽ в день." : "."));
    if (plan.executable) lines.push("К возврату можно поставить " + String(plan.amount).replace(".", ",") + " ₽. Сам деньги не двигаю: сначала решение сотрудника.");
    else lines.push(plan.reason || "Сумма возврата неясна. Деньги не двигаю.");
  } else if (plan.kind === "class") {
    lines.push("Сейчас в парке класс «" + cls + "»" + (price ? ", смена " + price + " ₽." : "."));
    if (facts.carLine) lines.push("Машина: " + facts.carLine + ".");
    lines.push(plan.executable ? "Могу передать сотруднику решение поставить «" + plan.targetLabel + "». Сам класс не меняю." : "Напишите, какой класс нужен.");
  } else if (plan.kind === "express") {
    lines.push(facts.expressOn ? "Экспресс на машине уже есть." : "Экспресс на этой машине сейчас не включён.");
    lines.push("Подключение только после подтверждения сотрудника. Класс и цена смены от этого не меняются.");
  } else if (plan.kind === "shift_off") {
    lines.push(facts.shiftActive ? "Смена сейчас активна." : "Активной смены сейчас нет.");
    lines.push("Отключить смену может сотрудник после подтверждения. Само сообщение смену не выключает.");
  } else if (plan.kind === "cashless") {
    lines.push("Способ оплаты сам не меняю. Запрос уйдёт сотруднику.");
  } else if (plan.kind === "info") {
    if (facts.charges?.length) {
      lines.push("Списания:");
      for (const row of facts.charges.slice(-4)) lines.push(row);
    }
    lines.push("Класс «" + cls + "»" + (price ? ", смена " + price + " ₽ в день." : "."));
    if (facts.bonusLine) lines.push(facts.bonusLine);
  } else {
    lines.push("Напишите, что проверить: списание, тариф, смену или бонус. Если данных не хватит, уточню.");
  }
  const text = lines.join("\n");
  if (lang === "ky") return text;
  if (lang === "uz") return text;
  return text;
}
export function grokSafeAnswer(text) {
  const s = String(text || "").trim();
  if (s.length < 3 || s.length > 1200) return "";
  if (/https?:|www\.|\+?\d[\d\s\-()]{8,}\d|парол|код из смс/i.test(s)) return "";
  if (/(вернул|возвращаю|отключил смену|поставил класс|подключил экспресс|готово, вернул)/i.test(s)) return "";
  return s;
}
export function photoBurstSkip(previousBodies, body) {
  const photo = /^📷/.test(String(body || ""));
  if (!photo) return false;
  const caption = String(body || "").replace(/^📷\s*/, "").trim();
  const captionless = !caption || /^фото$/i.test(caption);
  const recent = (previousBodies || []).filter((x)=>/^📷/.test(String(x || "")));
  return recent.length >= 1 && captionless;
}
export async function askDispatcherGrok(opts) {
  const cfg = opts.config;
  if (!cfg?.url || !cfg?.key) return "";
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.key },
      body: JSON.stringify({
        version: "dispatch-v2",
        language: opts.language || "ru",
        question: depersonalize(opts.body),
        history: (opts.history || []).map(depersonalize).slice(-6),
        facts: depersonalizeFacts(opts.facts)
      })
    });
    if (!res.ok) return "";
    const data = await res.json().catch(()=>null);
    return grokSafeAnswer(data?.text || data?.answer || "");
  } catch {
    return "";
  }
}
export { buildDecision, decisionCard, needsStaff, requestKind, refundAsk };
