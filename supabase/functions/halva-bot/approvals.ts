/** Согласование важных запросов водителей (Халва). */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { Btn } from "./staff.ts";
import {
  clipBody,
  loadDispatchWebhookConfig,
  threadExcerpt,
  type MessageRow,
} from "./messages.ts";

const TABLE = "hv_staff_approvals";
const PAGE = 8;
const TZ = "Europe/Moscow";

export type ApprovalKind = "contact" | "shift_off" | "pricing";
export type ApprovalStatus = "pending" | "confirmed" | "rejected";

export type ApprovalRow = {
  id: string;
  message_id: string;
  thread_key: string;
  driver_telegram_id: number;
  driver_id: string | null;
  application_id: string | null;
  kinds: ApprovalKind[];
  body_preview: string;
  status: ApprovalStatus;
  decided_by_staff_id: string | null;
  decided_by_telegram_id: number | null;
  decided_at: string | null;
  decision_note: string | null;
  execution_result: Record<string, unknown> | null;
  created_at: string;
};

export const APPROVAL_KIND_LABEL: Record<ApprovalKind, string> = {
  contact: "📞 Связаться / позвонить",
  shift_off: "⛔ Выключить смену",
  pricing: "💰 Цены / списания / тарифы",
};

export const APPROVAL_REJECT_DRIVER_TEXT =
  "К сожалению, сейчас не можем выполнить этот запрос. Если вопрос остался — напишите ещё раз или уточните детали.";

export const APPROVAL_CONFIRM_CONTACT_TEXT =
  "Приняли. Диспетчер свяжется с вами.";

export const APPROVAL_CONFIRM_SHIFT_OFF_TEXT =
  "Запрос согласован: смена отключена. Условия работы: 3%.";

export const APPROVAL_CONFIRM_PRICING_TEXT =
  "Запрос согласован. Диспетчер выполняет — сообщим результат здесь.";

export const APPROVAL_CONFIRM_CASHLESS_TEXT =
  "Запрос согласован: оплата наличными отключена. Принимаются только заказы с картой.";

export const APPROVAL_CONFIRM_GENERIC_TEXT =
  "Запрос согласован. Диспетчер уже выполняет.";

/** Safe text when Automation tries to claim ops before staff ✅. */
export const APPROVAL_PENDING_SAFE_REPLY =
  "Передали ваш запрос на согласование сотруднику. Как только подтвердят — выполним и напишем сюда.";

/** Сразу, без списания и без ✅: проблема с выводом. */
export const WITHDRAWAL_MINUTE_REPLY =
  "Если не получается вывести, попробуйте в 12-ю минуту каждого часа.";

/** Вывод / не выводит / payout. Не деньги на возврат и не смена класса. */
export function textAsksWithdrawalRetry(text: string): boolean {
  const t = text.toLowerCase().replace(/ё/g, "е");
  return /вывод|вывест|выводит|payout/i.test(t);
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fmt = (iso: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso)).replace(",", "");
const btn = (text: string, data: string): Btn => ({ text, callback_data: data });

/**
 * Запрос про наличные / способ оплаты («отключите наличные», «только карта»).
 * Это операция Fleet — только через ✅ сотрудника.
 */
export function isCashPaymentRequest(body: string): boolean {
  const t = body.toLowerCase().replace(/ё/g, "е");
  if (
    /наличн|безнал|безналич|cashless|card\s*only|payment\s*method|способ\s*оплат/i
      .test(t)
  ) {
    return true;
  }
  if (/только\s*(с\s*)?(карт|безнал)/i.test(t)) return true;
  if (/оплат\w*.{0,40}(налич|безнал|карт)/i.test(t)) return true;
  if (/(налич|безнал|карт)\w*.{0,40}оплат/i.test(t)) return true;
  return false;
}

/**
 * Разница списания / частичный возврат. Ждёт ✅ сотрудника.
 * Ловит «Можна абират 500», «верните разницу», «можно обратно 500».
 */
export function isChargeDifferenceRequest(body: string): boolean {
  const t = body.toLowerCase().replace(/ё/g, "е");
  const diffLike = /разниц|переплат|недоплат|лишн(ее|ие|юю|их)/i.test(t);
  const giveBackLike =
    /верн(ите|уть|и|ул)|возврат|возвращ|обратн|абират|абрат|аберн|забер(и|ите|ать)|отдай(те)?|refund/i
      .test(t);
  const amountLike =
    /\b(100|200|300|400|500|700|800|1000|1500|2000|2200|2500|3000|4000|4500)\b/
      .test(t) ||
    /\d{2,5}\s*(₽|р\b|руб)/i.test(t);
  const moneyContext =
    /деньг|баланс|смен|спис|снял|сним|тариф|эконом|комфорт|₽|руб/i.test(t);
  if (diffLike && (amountLike || moneyContext || giveBackLike || /смен|спис|снял/i.test(t))) {
    return true;
  }
  if (diffLike && t.trim().length <= 80) return true;
  if (giveBackLike && amountLike) return true;
  if (
    giveBackLike && moneyContext &&
    /можн|прош|пожалуйст|надо|нужно|верните/i.test(t)
  ) {
    return true;
  }
  if (/абират|абрат/.test(t) && (amountLike || moneyContext)) return true;
  return false;
}

/** Признаки цены/класса/денег, кроме одного только способа оплаты. */
export function hasNonCashPricingSignals(body: string): boolean {
  const t = body.toLowerCase().replace(/ё/g, "е");
  const comfortLike =
    /комфорт|comfort|кафрот|камфорт|комфот|комфор|comfot|comfrot|komfort|к\s*\+|к\s*плюс/i
      .test(t);
  const economLike = /эконом|econom|економ/i.test(t);
  const tariffLike =
    /цен[аыуе]|тариф|класс|категори|комисси|баланс|долг|переплат|refund/i.test(t);
  const chargeLike =
    /списан|списал|списыва|спиш|снима(ет|ют|й|йте)|снял[аи]?|снимет|удерж|верн(ите|уть|и)|возврат/i
      .test(t);
  const amountLike = /\b(1500|2000|2200|2500|3000|4000)\b/.test(t);
  return comfortLike || economLike || tariffLike || chargeLike || amountLike ||
    isChargeDifferenceRequest(body);
}

/** Heuristic: important requests that need staff Confirm before money/ops. */
export function classifyDriverRequest(body: string): ApprovalKind[] {
  const t = body.toLowerCase().replace(/ё/g, "е");
  const kinds: ApprovalKind[] = [];

  if (
    /свяж(и|е)|связ(ат|ыва)|позвон|перезвон|набер(и|ите)|call\s*me|contact\s*me|прошу.*(связ|позвон)/i
      .test(t)
  ) {
    kinds.push("contact");
  }

  if (
    /(выключ\w*|отключ\w*|заверш\w*|законч\w*|снять|стоп)\s*\w*\s*смен/i.test(t) ||
    /смен\w*\s*(выключ|отключ|заверш|стоп)/i.test(t) ||
    /отключ(и|ите|у|айте)\s*(мне\s*)?(пожалуйста\s*)?смен/i.test(t)
  ) {
    kinds.push("shift_off");
  }

  // Pricing / class / money. Typo-tolerant: «кафрот», «умина снимает 2500», «к+».
  const comfortLike =
    /комфорт|comfort|кафрот|камфорт|комфот|комфор|comfot|comfrot|komfort|к\s*\+|к\s*плюс/i
      .test(t);
  const economLike = /эконом|econom|економ/i.test(t);
  const tariffLike =
    /цен[аыуе]|тариф|класс|категори|комисси|баланс|долг|переплат|refund/i.test(t);
  // «списали» / «списывают» не попадают в «списан|спиш» — иначе вопрос о списании
  // не становится pending и админ не получает карточку ✅/❌.
  const chargeLike =
    /списан|списал|списыва|спиш|снима(ет|ют|й|йте)|снял[аи]?|снимет|удерж|верн(ите|уть|и)|возврат/i
      .test(t);
  const amountLike = /\b(1500|2000|2200|2500|3000|4000)\b/.test(t);
  const amountWithCharge =
    amountLike &&
    (chargeLike ||
      /смен/i.test(t) ||
      comfortLike ||
      economLike ||
      /(р\.?|руб)/i.test(t));
  const cashLike = isCashPaymentRequest(t);
  const chargeDiffLike = isChargeDifferenceRequest(t);

  if (
    comfortLike ||
    economLike ||
    tariffLike ||
    chargeLike ||
    amountWithCharge ||
    cashLike ||
    chargeDiffLike
  ) {
    kinds.push("pricing");
  }

  return [...new Set(kinds)];
}

/** Any gated kind → do NOT wake Automation on inbound (only after staff ✅). */
export function shouldDeferAgentWake(kinds: ApprovalKind[]): boolean {
  return kinds.length > 0;
}

/**
 * After Confirm, wake Automation only when pricing/class/money still needs agent ops.
 * Запрос только про наличные бот закрывает сам на ✅ — Automation не будим.
 */
export function shouldWakeAgentAfterConfirm(
  kinds: ApprovalKind[],
  body?: string,
): boolean {
  if (!kinds.includes("pricing")) return false;
  if (body && isCashPaymentRequest(body) && !hasNonCashPricingSignals(body)) {
    return false;
  }
  return true;
}

/**
 * TP-109: detect Automation claiming shift-off / refund / class change
 * before staff Confirm (e.g. «Смену отключаю…»).
 */
export function textClaimsPrematureOps(text: string): boolean {
  const t = text.toLowerCase().replace(/ё/g, "е");
  if (
    /(отключаю|выключаю|отключил|выключил|завершаю|закончил|гашу|погасил)\w*\s*.{0,24}смен/i
      .test(t) ||
    /смен\w*\s*(отключаю|выключаю|отключил|выключил|завершаю|уже\s*отключ)/i.test(t) ||
    /смен[ауы]?\s*(отключена|выключена|завершена)/i.test(t) ||
    (/смен/.test(t) &&
      /(отключаю|выключаю|отключил|выключил|завершаю|закончил|гашу|погасил)/.test(t))
  ) {
    return true;
  }
  if (
    /(вернул|возвращаю|возвращ|сделал\s*возврат|refund|списал|списываю|начисл|удержал)\w*/i
      .test(t)
  ) {
    return true;
  }
  if (
    /(поставил|ставлю|сменил|меняю|исправил|поменял|перевёл|перевел|сделал)\w*.{0,40}(comfort|комфорт|класс|тариф|econom|эконом|категори)/i
      .test(t) ||
    /(comfort\+|комфорт\+|comfort\s*\+|комфорт\s*\+)\w*.{0,20}(постав|смен|исправ|сделал|готов)/i
      .test(t)
  ) {
    return true;
  }
  if (
    /(отключаю|отключил|выключаю|выключил|убрал|поставил|ставлю|включи|сделал)\w*.{0,48}(наличн|безнал|только\s*(с\s*)?карт)/i
      .test(t) ||
    /(наличн|безнал)\w*.{0,24}(отключ|выключ|убрал|готово)/i.test(t) ||
    /только\s*(с\s*)?карт\w*.{0,24}(постав|готов|включ|сделал)/i.test(t)
  ) {
    return true;
  }
  return false;
}

/**
 * Вопрос про деньги нельзя закрыть отказом до ✅ сотрудника.
 * «вернуть не могу» / «не могу вернуть» — не выполнение и не ответ по существу.
 */
export function textRefusesMoneyRefund(text: string): boolean {
  const t = text.toLowerCase().replace(/ё/g, "е");
  return /вернуть не могу|не могу вернуть|не смогу вернуть|вернуть не получится|возврат невозможен|деньги не верну/i
    .test(t);
}

export function kindsLabel(kinds: ApprovalKind[]): string {
  return kinds.map((k) => APPROVAL_KIND_LABEL[k] || k).join(" · ");
}

export async function insertApproval(
  sb: SupabaseClient,
  input: {
    message_id: string;
    thread_key: string;
    driver_telegram_id: number;
    driver_id?: string | null;
    application_id?: string | null;
    kinds: ApprovalKind[];
    body: string;
  },
): Promise<ApprovalRow> {
  const { data, error } = await sb.from(TABLE).insert({
    message_id: input.message_id,
    thread_key: input.thread_key,
    driver_telegram_id: input.driver_telegram_id,
    driver_id: input.driver_id ?? null,
    application_id: input.application_id ?? null,
    kinds: input.kinds,
    body_preview: clipBody(input.body, 500),
    status: "pending",
  }).select("*").single();
  if (error || !data) throw new Error(error?.message || "hv_staff_approvals insert failed");
  return normalizeApproval(data);
}

export async function getApproval(
  sb: SupabaseClient,
  id: string,
): Promise<ApprovalRow | null> {
  const { data } = await sb.from(TABLE).select("*").eq("id", id).maybeSingle();
  return data ? normalizeApproval(data) : null;
}

export async function getApprovalByMessageId(
  sb: SupabaseClient,
  messageId: string,
): Promise<ApprovalRow | null> {
  const { data } = await sb.from(TABLE).select("*").eq("message_id", messageId).maybeSingle();
  return data ? normalizeApproval(data) : null;
}

export async function countPendingApprovals(sb: SupabaseClient): Promise<number> {
  const { count } = await sb.from(TABLE)
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  return count ?? 0;
}

export async function listPendingApprovals(
  sb: SupabaseClient,
  opts?: { limit?: number; offset?: number },
): Promise<ApprovalRow[]> {
  const limit = Math.min(Math.max(opts?.limit ?? PAGE, 1), 50);
  const offset = Math.max(opts?.offset ?? 0, 0);
  const { data, error } = await sb.from(TABLE)
    .select("*")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) throw new Error(error.message);
  return (data || []).map(normalizeApproval);
}

export async function decideApproval(
  sb: SupabaseClient,
  id: string,
  decision: {
    status: "confirmed" | "rejected";
    staffId?: string | null;
    telegramId?: number | null;
    note?: string | null;
    executionResult?: Record<string, unknown> | null;
  },
): Promise<ApprovalRow | null> {
  const { data, error } = await sb.from(TABLE)
    .update({
      status: decision.status,
      decided_by_staff_id: decision.staffId ?? null,
      decided_by_telegram_id: decision.telegramId ?? null,
      decided_at: new Date().toISOString(),
      decision_note: decision.note ?? null,
      execution_result: decision.executionResult ?? null,
    })
    .eq("id", id)
    .eq("status", "pending")
    .select("*")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? normalizeApproval(data) : null;
}

function normalizeApproval(raw: Record<string, unknown>): ApprovalRow {
  const kinds = Array.isArray(raw.kinds)
    ? (raw.kinds as string[]).filter((k): k is ApprovalKind =>
      k === "contact" || k === "shift_off" || k === "pricing"
    )
    : [];
  return {
    id: String(raw.id),
    message_id: String(raw.message_id),
    thread_key: String(raw.thread_key),
    driver_telegram_id: Number(raw.driver_telegram_id),
    driver_id: raw.driver_id ? String(raw.driver_id) : null,
    application_id: raw.application_id ? String(raw.application_id) : null,
    kinds,
    body_preview: String(raw.body_preview || ""),
    status: (raw.status as ApprovalStatus) || "pending",
    decided_by_staff_id: raw.decided_by_staff_id ? String(raw.decided_by_staff_id) : null,
    decided_by_telegram_id: raw.decided_by_telegram_id != null
      ? Number(raw.decided_by_telegram_id)
      : null,
    decided_at: raw.decided_at ? String(raw.decided_at) : null,
    decision_note: raw.decision_note ? String(raw.decision_note) : null,
    execution_result: (raw.execution_result as Record<string, unknown> | null) ?? null,
    created_at: String(raw.created_at),
  };
}

async function driverLabel(
  sb: SupabaseClient,
  driverId: string | null,
  tgId: number,
): Promise<string> {
  if (driverId) {
    const { data } = await sb.from("drivers")
      .select("last_name, first_name, middle_name, phone")
      .eq("id", driverId).maybeSingle();
    if (data) {
      const name = [data.last_name, data.first_name, data.middle_name].filter(Boolean).join(" ") ||
        "Без имени";
      return data.phone ? `${name} · ${data.phone}` : name;
    }
  }
  return `TG ${tgId}`;
}

export function staffApprovalNotifyText(
  who: string,
  body: string,
  kinds: ApprovalKind[],
  meta?: { applicationId?: string | null },
): string {
  return [
    "⚠️ <b>На согласование</b>",
    kindsLabel(kinds),
    esc(who),
    meta?.applicationId ? `Заявка: <code>${esc(meta.applicationId)}</code>` : "",
    "",
    esc(clipBody(body, 3200)),
    "",
    "Обычный ответ можно дать сразу. Деньги / смена / класс — только после ✅ Подтвердить.",
  ].filter((x) => x !== undefined && x !== null).filter((x, i, a) => !(x === "" && a[i - 1] === ""))
    .join("\n");
}

export function staffApprovalNotifyKb(approvalId: string, messageId: string, opts?: {
  driverId?: string | null;
  applicationId?: string | null;
}): Btn[][] {
  const kb: Btn[][] = [
    [
      btn("✅ Подтвердить", `SAPC|${approvalId}`),
      btn("❌ Отклонить", `SAPR|${approvalId}`),
    ],
    [btn("↩️ Ответить", `MSR|${messageId}`), btn("📜 Тред", `SMI|${messageId}`)],
  ];
  if (opts?.applicationId) kb.push([btn("ℹ️ Заявка", `SAI|${opts.applicationId}`)]);
  if (opts?.driverId) kb.push([btn("🚕 Водитель", `SDI|${opts.driverId}`)]);
  kb.push([btn("⏳ Согласования", "SAP|0"), btn("💬 Переписка", "SMG|0")]);
  return kb;
}

export async function staffApprovalsPage(
  sb: SupabaseClient,
  page: number,
): Promise<[string, Btn[][]]> {
  const p = Math.max(0, page);
  const pending = await countPendingApprovals(sb);
  const rows = await listPendingApprovals(sb, { limit: PAGE, offset: p * PAGE });
  const lines = [
    `⏳ <b>Согласования</b> · стр. ${p + 1}`,
    pending > 0 ? `В очереди: <b>${pending}</b>` : "✅ Очередь пуста",
    "Важные запросы водителей: контакт, смена, цены/тарифы.",
    "",
  ];
  const kb: Btn[][] = [];
  if (!rows.length) {
    lines.push(pending === 0 ? "Новых запросов нет." : "На этой странице пусто.");
  } else {
    for (const row of rows) {
      const who = await driverLabel(sb, row.driver_id, row.driver_telegram_id);
      const preview = row.body_preview.replace(/\s+/g, " ").slice(0, 42);
      lines.push(`• ${kindsLabel(row.kinds)}`);
      lines.push(`  ${esc(who)} · ${fmt(row.created_at)}`);
      lines.push(`  ${esc(preview)}${row.body_preview.length > 42 ? "…" : ""}`);
      kb.push([btn(`⏳ ${String(who).slice(0, 28)}`, `SAPI|${row.id}`)]);
    }
  }
  const nav: Btn[] = [];
  if (p > 0) nav.push(btn("⬅️", `SAP|${p - 1}`));
  if ((p + 1) * PAGE < pending) nav.push(btn("➡️", `SAP|${p + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([btn("⬅️ Очереди", "SM|q")]);
  return [lines.join("\n"), kb];
}

export async function staffApprovalCard(
  sb: SupabaseClient,
  approvalId: string,
): Promise<[string, Btn[][]]> {
  const row = await getApproval(sb, approvalId);
  if (!row) return ["Запрос не найден.", [[btn("⬅️ К согласованиям", "SAP|0")]]];
  const who = await driverLabel(sb, row.driver_id, row.driver_telegram_id);
  const statusLine = row.status === "pending"
    ? "⏳ ожидает решения"
    : row.status === "confirmed"
    ? "✅ подтверждён"
    : "❌ отклонён";
  const lines = [
    "⚠️ <b>Запрос на согласование</b>",
    statusLine,
    kindsLabel(row.kinds),
    `С: <b>${esc(who)}</b>`,
    `TG: <code>${row.driver_telegram_id}</code>`,
    row.driver_id ? `driver: <code>${esc(row.driver_id)}</code>` : "",
    `msg: <code>${esc(row.message_id)}</code>`,
    `создан: ${fmt(row.created_at)}`,
    row.decided_at ? `решение: ${fmt(row.decided_at)}` : "",
    "",
    esc(row.body_preview),
    "",
    "<b>Переписка</b>",
  ].filter(Boolean);
  try {
    lines.push(await threadExcerpt(sb, row.thread_key, 8));
  } catch (e) {
    console.error("approval thread:", e);
    lines.push("Тред не загрузился.");
  }

  const kb: Btn[][] = [];
  if (row.status === "pending") {
    kb.push([
      btn("✅ Подтвердить", `SAPC|${row.id}`),
      btn("❌ Отклонить", `SAPR|${row.id}`),
    ]);
  }
  kb.push([btn("↩️ Ответить", `MSR|${row.message_id}`), btn("📜 Тред", `SMI|${row.message_id}`)]);
  if (row.driver_id) kb.push([btn("🚕 Водитель", `SDI|${row.driver_id}`)]);
  kb.push([btn("⬅️ К согласованиям", "SAP|0")]);
  return [lines.join("\n"), kb];
}

/** Enrich Automation wake so money/ops wait for staff Confirm. */
export function approvalContextSuffix(approval: ApprovalRow): string {
  const kinds = approval.kinds.join(",");
  return (
    ` Халва approval_required=true execute_allowed=false approval_id=${approval.id} kinds=${kinds}. ` +
    `ТОЛЬКО этот message_id / driver_telegram_id из payload — чужих водителей не трогать. ` +
    `НЕ пиши «отключаю/вернул/поставил класс». НЕ заканчивай смену, НЕ делай возврат/списание, ` +
    `НЕ меняй класс/тариф/Fleet, пока status=confirmed ИЛИ event=staff_approval_confirmed. ` +
    `Текстом можно только «передали на согласование».`
  );
}

export type ApprovalConfirmedPayload = {
  park: "halva";
  event: "staff_approval_confirmed";
  approval_id: string;
  message_id: string;
  thread_key: string;
  kinds: ApprovalKind[];
  body: string;
  driver_telegram_id: number;
  driver_id: string | null;
  application_id: string | null;
  who: string;
  execute_allowed: true;
  context: string;
};

export async function notifyApprovalConfirmedWebhook(
  sb: SupabaseClient,
  approval: ApprovalRow,
  who: string,
  body: string,
): Promise<{ ok: boolean; skipped?: boolean; status?: number; error?: string }> {
  const cfg = await loadDispatchWebhookConfig(sb);
  if (!cfg.enabled) return { ok: true, skipped: true };
  const kinds = approval.kinds.join(",");
  const payload: ApprovalConfirmedPayload = {
    park: "halva",
    event: "staff_approval_confirmed",
    approval_id: approval.id,
    message_id: approval.message_id,
    thread_key: approval.thread_key,
    kinds: approval.kinds,
    body,
    driver_telegram_id: approval.driver_telegram_id,
    driver_id: approval.driver_id,
    application_id: approval.application_id,
    who,
    execute_allowed: true,
    context:
      `Халва: staff подтвердил запрос. staff ПОДТВЕРДИЛ (✅) запрос. approval_id=${approval.id}; kinds=${kinds}; ` +
      `message_id=${approval.message_id}; driver_id=${approval.driver_id || "-"}; ` +
      `tg=${approval.driver_telegram_id}; text=${clipBody(body, 400).replace(/\s+/g, " ")}. ` +
      `execute_allowed=true ТОЛЬКО для этого driver_telegram_id / message_id. ` +
      `shift_off Edge мог уже выполнить; pricing/класс/возврат — только после этого события. ` +
      `Потом dispatch_reply с фактом. Чужие водители / парки / неоднозначные деньги — не трогай.`,
  };
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "User-Agent": "halva-bot-approval/1.0",
    };
    if (cfg.token) {
      headers["Authorization"] = `Bearer ${cfg.token}`;
      headers["X-Automation-Key"] = cfg.token;
    }
    const res = await fetch(cfg.url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error("approval confirmed webhook:", res.status, errText.slice(0, 300));
      return { ok: false, status: res.status, error: errText.slice(0, 200) };
    }
    return { ok: true, status: res.status };
  } catch (e) {
    console.error("approval confirmed webhook error:", e);
    return { ok: false, error: String(e).slice(0, 200) };
  }
}

export function driverConfirmText(kinds: ApprovalKind[], exec?: {
  shiftEnded?: boolean;
  shiftAlreadyOff?: boolean;
  shiftError?: string | null;
  cashlessSet?: boolean;
  cashlessError?: string | null;
  cashRequest?: boolean;
}): string {
  const parts: string[] = [];
  if (kinds.includes("contact")) parts.push(APPROVAL_CONFIRM_CONTACT_TEXT);
  if (kinds.includes("shift_off")) {
    if (exec?.shiftEnded) parts.push(APPROVAL_CONFIRM_SHIFT_OFF_TEXT);
    else if (exec?.shiftAlreadyOff) {
      parts.push("Запрос согласован: активной смены не было (уже выключена).");
    } else if (exec?.shiftError) {
      parts.push(
        `Запрос согласован, но смену не удалось отключить автоматически: ${exec.shiftError}. Диспетчер разберётся.`,
      );
    } else {
      parts.push("Запрос на отключение смены согласован. Диспетчер выполняет.");
    }
  }
  if (kinds.includes("pricing")) {
    if (exec?.cashlessSet) parts.push(APPROVAL_CONFIRM_CASHLESS_TEXT);
    else if (exec?.cashlessError) {
      parts.push("Запрос согласован, но наличные не удалось отключить автоматически. Диспетчер разберётся.");
    } else if (exec?.cashRequest) {
      parts.push("Запрос на отключение наличных согласован. Диспетчер выполняет.");
    } else {
      parts.push(APPROVAL_CONFIRM_PRICING_TEXT);
    }
  }
  if (!parts.length) parts.push(APPROVAL_CONFIRM_GENERIC_TEXT);
  return [...new Set(parts)].join("\n\n");
}

/** Re-export MessageRow for callers that only import approvals. */
export type { MessageRow };
