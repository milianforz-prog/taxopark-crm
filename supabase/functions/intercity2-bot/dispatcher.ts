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
    lines.push("Посмотрел списания в Fleet. Сейчас класс «" + cls + "»" + (price ? ", смена " + price + " ₽ в день." : "."));
    if (plan.charged != null && plan.correct != null) lines.push("Смена списывалась по " + String(plan.charged).replace(".", ",") + " ₽, по классу должно быть " + String(plan.correct).replace(".", ",") + " ₽.");
    if (plan.executable) lines.push("К возврату " + String(plan.amount).replace(".", ",") + " ₽. Сам деньги не двигаю: сначала решение сотрудника.");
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
    lines.push("Сейчас класс «" + cls + "»" + (price ? ", смена " + price + " ₽ в день." : "."));
    if (facts.charges?.length) {
      const last = facts.charges[facts.charges.length - 1];
      lines.push("Последнее списание смены: " + last + ".");
    }
    if (facts.bonusLine) lines.push(facts.bonusLine);
    lines.push("Деньги и класс без решения сотрудника не меняю.");
  } else {
    lines.push("Напишите вопрос одним сообщением. Если речь о списании, тарифе или смене, сверю Fleet и передам решение сотруднику. Сам деньги не двигаю.");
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
function usableGrokText(text) {
  const s = grokSafeAnswer(text);
  if (!s) return "";
  if (/^\d+$/.test(s)) return "";
  if (/отправка не выполнена|dispatch-v[12]|поле ticket|topic\s*=\s*staff|проверяю версию/i.test(s)) return "";
  return s;
}
async function ticketHash(ticket) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket));
  return Array.from(new Uint8Array(buf), (x)=>x.toString(16).padStart(2, "0")).join("");
}
async function readAgentAnswer(agentId, key) {
  if (!agentId) return "";
  const conv = await fetch("https://api.cursor.com/v0/agents/" + agentId + "/conversation", {
    headers: { Authorization: "Bearer " + key },
    signal: AbortSignal.timeout(8000)
  });
  if (!conv.ok) return "";
  const body = await conv.json().catch(()=>({}));
  const messages = Array.isArray(body.messages) ? body.messages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.type !== "assistant_message") continue;
    const text = usableGrokText(messages[i].text);
    if (text) return text;
  }
  return "";
}
async function postGrok(cfg, payload) {
  const res = await fetch(cfg.url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.key },
    body: JSON.stringify(payload)
  });
  const raw = await res.text();
  let data = null;
  try { data = JSON.parse(raw); } catch { data = null; }
  return { ok: res.ok, agentId: data?.backgroundComposerId ? String(data.backgroundComposerId) : "", data, raw };
}
export async function askDispatcherGrok(opts) {
  const cfg = opts.config;
  if (!cfg?.url || !cfg?.key || !opts.sb || !opts.requestId) return "";
  const question = depersonalize(opts.body);
  const history = (opts.history || []).map(depersonalize).slice(-6);
  const facts = depersonalizeFacts(opts.facts);
  const ticket = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x)=>x.toString(16).padStart(2, "0")).join("");
  const hash = await ticketHash(ticket);
  const { error } = await opts.sb.from("park_grok_exchange").insert({ ticket_hash: hash, request_id: opts.requestId });
  if (error) return "";
  try {
    const queued = await postGrok(cfg, {
      version: "dispatch-v1",
      ticket,
      language: opts.language || "ru",
      question,
      history,
      facts
    });
    if (!queued.ok) return "";
    const until = Date.now() + 28000;
    let agentDone = false;
    while (Date.now() < until) {
      await new Promise((ok)=>setTimeout(ok, 1600));
      const { data } = await opts.sb.from("park_grok_exchange").select("answer,topic").eq("request_id", opts.requestId).eq("ticket_hash", hash).maybeSingle();
      if (data?.topic && data.topic !== "staff") {
        const saved = usableGrokText(data.answer);
        if (saved) return saved;
      }
      if (data?.topic === "staff") return "";
      if (!agentDone && queued.agentId) {
        const st = await fetch("https://api.cursor.com/v0/agents/" + queued.agentId, { headers: { Authorization: "Bearer " + cfg.key }, signal: AbortSignal.timeout(8000) });
        const info = st.ok ? await st.json().catch(()=>({})) : {};
        if (String(info.status || "") === "FINISHED") {
          agentDone = true;
          const fromAgent = await readAgentAnswer(queued.agentId, cfg.key);
          if (fromAgent) return fromAgent;
        }
      }
    }
    return "";
  } catch {
    return "";
  } finally {
    await opts.sb.from("park_grok_exchange").delete().eq("ticket_hash", hash).eq("request_id", opts.requestId);
  }
}
export { buildDecision, decisionCard, needsStaff, requestKind, refundAsk };
