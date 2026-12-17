/** Переписка водитель ↔ диспетчер (Интерсити 2). */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readLanguage, t } from "./i18n/index.ts";
import type { Btn, Staff } from "./staff.ts";

const PAGE = 8;
const TZ = "Europe/Moscow";
const TABLE = "i2_messages";

export type MessageRow = {
  id: string;
  thread_key: string;
  direction: "in" | "out";
  body: string;
  driver_telegram_id: number;
  driver_id: string | null;
  application_id: string | null;
  staff_id: string | null;
  staff_telegram_id: number | null;
  reply_to_id: string | null;
  driver_tg_message_id: number | null;
  staff_notify_tg_message_id: number | null;
  answered_at: string | null;
  answered_by: string | null;
  agent_notified_at: string | null;
  created_at: string;
  media_type?: string | null;
  telegram_file_id?: string | null;
  telegram_file_unique_id?: string | null;
};

export type MessageInsert = {
  thread_key: string;
  direction: "in" | "out";
  body: string;
  driver_telegram_id: number;
  driver_id?: string | null;
  application_id?: string | null;
  staff_id?: string | null;
  staff_telegram_id?: number | null;
  reply_to_id?: string | null;
  driver_tg_message_id?: number | null;
  staff_notify_tg_message_id?: number | null;
  media_type?: string | null;
  telegram_file_id?: string | null;
  telegram_file_unique_id?: string | null;
};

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

export function threadKeyForDriverTg(tgId: number): string {
  return `tg:${tgId}`;
}

export function threadKeyForApplication(appId: string): string {
  return `app:${appId}`;
}

export function clipBody(text: string, max = 4000): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return t.slice(0, max - 1) + "…";
}

export const DISPATCH_PHOTO_BODY = "📷 Фото";

export function dispatchPhotoBody(caption: string | null | undefined): string {
  const text = clipBody(String(caption || ""));
  return text || DISPATCH_PHOTO_BODY;
}

export async function insertMessage(
  sb: SupabaseClient,
  row: MessageInsert,
): Promise<MessageRow> {
  const payload: Record<string, unknown> = {
    thread_key: row.thread_key,
    direction: row.direction,
    body: clipBody(row.body),
    driver_telegram_id: row.driver_telegram_id,
    driver_id: row.driver_id ?? null,
    application_id: row.application_id ?? null,
    staff_id: row.staff_id ?? null,
    staff_telegram_id: row.staff_telegram_id ?? null,
    reply_to_id: row.reply_to_id ?? null,
    driver_tg_message_id: row.driver_tg_message_id ?? null,
    staff_notify_tg_message_id: row.staff_notify_tg_message_id ?? null,
  };
  // Media columns exist only after 027. Text inserts omit them so chat keeps working
  // if a deploy ever races the migration; photo inserts include them.
  if (row.telegram_file_id) {
    payload.media_type = row.media_type || "photo";
    payload.telegram_file_id = row.telegram_file_id;
    payload.telegram_file_unique_id = row.telegram_file_unique_id ?? null;
  }
  const { data, error } = await sb.from(TABLE).insert(payload).select("*").single();
  if (error || !data) throw new Error(error?.message || "i2_messages insert failed");
  return data as MessageRow;
}

export async function getMessage(
  sb: SupabaseClient,
  id: string,
): Promise<MessageRow | null> {
  const { data } = await sb.from(TABLE).select("*").eq("id", id).maybeSingle();
  return (data as MessageRow | null) ?? null;
}

export async function updateMessageNotifyId(
  sb: SupabaseClient,
  id: string,
  staffNotifyTgMessageId: number,
): Promise<void> {
  await sb.from(TABLE)
    .update({ staff_notify_tg_message_id: staffNotifyTgMessageId })
    .eq("id", id);
}

export async function updateMessageDriverTgId(
  sb: SupabaseClient,
  id: string,
  driverTgMessageId: number,
): Promise<void> {
  await sb.from(TABLE)
    .update({ driver_tg_message_id: driverTgMessageId })
    .eq("id", id);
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

/** TP-107: same wording as driver/staff notify headers. */
function threadBubbleHeader(direction: "in" | "out"): string {
  return direction === "in"
    ? "💬 <b>Сообщение от водителя</b>"
    : "💬 <b>Сообщение от диспетчера</b>";
}

function appendThreadBubbles(lines: string[], thread: MessageRow[]): void {
  for (const m of thread) {
    lines.push(`${threadBubbleHeader(m.direction)} · ${fmt(m.created_at)}`);
    if (m.direction === "in" && !m.answered_at) lines.push("⏳ без ответа");
    if (m.telegram_file_id) lines.push("📷 фото");
    lines.push(esc(m.body));
    lines.push("");
  }
}

async function renderThreadCard(
  sb: SupabaseClient,
  anchor: MessageRow,
  thread: MessageRow[],
  opts?: { backToDriverId?: string | null },
): Promise<[string, Btn[][]]> {
  const who = await driverLabel(sb, anchor.driver_id, anchor.driver_telegram_id);
  const unanswered = thread.filter((m) => m.direction === "in" && !m.answered_at).length;
  const lines = [
    "💬 <b>Переписка</b>",
    `С: <b>${esc(who)}</b>`,
    `TG: <code>${anchor.driver_telegram_id}</code>`,
    anchor.driver_id ? `driver: <code>${esc(anchor.driver_id)}</code>` : "",
    anchor.application_id ? `заявка: <code>${esc(anchor.application_id)}</code>` : "",
    unanswered > 0 ? `⏳ Без ответа: <b>${unanswered}</b>` : "✅ Входящие в треде отвечены",
    "",
  ].filter(Boolean);

  if (!thread.length) {
    lines.push("Пока пусто.");
  } else {
    // Keep newest bubbles if the chat would overflow Telegram 4096.
    const bodyLines: string[] = [];
    appendThreadBubbles(bodyLines, thread);
    let body = bodyLines.join("\n");
    if ((lines.join("\n").length + 1 + body.length) > 3500) {
      const recent = thread.slice(-16);
      const clipped: string[] = ["… более ранние сообщения скрыты\n"];
      appendThreadBubbles(clipped, recent);
      body = clipped.join("\n");
    }
    lines.push(body);
  }

  const replyAnchor = [...thread].reverse().find((m) => m.direction === "in") || anchor;
  const kb: Btn[][] = [
    [btn("↩️ Ответить", `MSR|${replyAnchor.id}`)],
  ];
  if (anchor.driver_id) kb.push([btn("🚕 Карточка водителя", `SDI|${anchor.driver_id}`)]);
  if (anchor.application_id) kb.push([btn("ℹ️ Заявка", `SAI|${anchor.application_id}`)]);
  if (opts?.backToDriverId) {
    kb.push([btn("⬅️ К карточке", `SDI|${opts.backToDriverId}`)]);
  }
  kb.push([btn("⬅️ К переписке", "SMG|0")]);
  return [lines.join("\n"), kb];
}

export async function staffMessagesPage(
  sb: SupabaseClient,
  page: number,
): Promise<[string, Btn[][]]> {
  const from = page * PAGE;
  const { data, count } = await sb.from(TABLE)
    .select(
      "id, thread_key, direction, body, driver_telegram_id, driver_id, application_id, answered_at, created_at",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .range(from, from + PAGE - 1);
  const total = count ?? 0;
  const { count: unansweredCount } = await sb.from(TABLE)
    .select("id", { count: "exact", head: true })
    .eq("direction", "in")
    .is("answered_at", null);
  const openN = unansweredCount ?? 0;
  if (!data?.length) {
    return [
      "💬 <b>Переписка</b>\n\nПока пусто. Водитель жмёт «Связаться с диспетчером» — сообщение появится здесь.",
      [[btn("⬅️ К очередям", "SM|q")]],
    ];
  }
  const lines = [
    `💬 <b>Переписка</b> · стр. ${page + 1}`,
    openN > 0 ? `⏳ Без ответа: <b>${openN}</b>` : "✅ Все входящие отвечены",
    "⬅️ от водителя · ➡️ от диспетчера · откройте строку — весь тред",
    "",
  ];
  const kb: Btn[][] = [];
  for (const row of data) {
    const who = await driverLabel(sb, row.driver_id as string | null, Number(row.driver_telegram_id));
    const arrow = row.direction === "in" ? "⬅️" : "➡️";
    const side = row.direction === "in" ? "водитель" : "диспетчер";
    const open = row.direction === "in" && !row.answered_at ? "⏳ " : "";
    const preview = String(row.body || "").replace(/\s+/g, " ").slice(0, 48);
    lines.push(`${open}${arrow} <b>${side}</b> · ${esc(who)} · ${fmt(String(row.created_at))}`);
    lines.push(`   ${esc(preview)}${String(row.body).length > 48 ? "…" : ""}`);
    kb.push([btn(`${open}${arrow} ${String(who).slice(0, 26)}`, `SMI|${row.id}`)]);
  }
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `SMG|${page - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `SMG|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([btn("⬅️ К очередям", "SM|q")]);
  return [lines.join("\n"), kb];
}

export async function staffMessageCard(
  sb: SupabaseClient,
  messageId: string,
): Promise<[string, Btn[][]]> {
  const row = await getMessage(sb, messageId);
  if (!row) return ["Сообщение не найдено.", [[btn("⬅️ К переписке", "SMG|0")]]];
  const thread = await listThreadMessages(sb, row.thread_key, 40);
  return renderThreadCard(sb, row, thread);
}

/** TP-107: driver card → chronological in+out for this driver (all thread_keys). */
export async function staffDriverThreadCard(
  sb: SupabaseClient,
  driverId: string,
): Promise<[string, Btn[][]]> {
  const link = await resolveDriverTelegram(sb, driverId);
  const tgId = link?.telegram_id ?? null;
  const keys = new Set<string>();
  if (tgId) keys.add(threadKeyForDriverTg(tgId));

  const { data: byDriver } = await sb.from(TABLE)
    .select("thread_key")
    .eq("driver_id", driverId)
    .order("created_at", { ascending: false })
    .limit(40);
  for (const r of byDriver || []) {
    if (r.thread_key) keys.add(String(r.thread_key));
  }
  if (tgId) {
    const { data: byTg } = await sb.from(TABLE)
      .select("thread_key")
      .eq("driver_telegram_id", tgId)
      .order("created_at", { ascending: false })
      .limit(40);
    for (const r of byTg || []) {
      if (r.thread_key) keys.add(String(r.thread_key));
    }
  }

  if (!keys.size) {
    return [
      "💬 <b>Переписка</b>\n\nС этим водителем сообщений ещё нет.",
      [
        [btn("💬 Написать водителю", `MSD|${driverId}`)],
        [btn("⬅️ К карточке", `SDI|${driverId}`)],
      ],
    ];
  }

  const merged: MessageRow[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    const rows = await listThreadMessages(sb, key, 40);
    for (const m of rows) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      merged.push(m);
    }
  }
  merged.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const clipped = merged.slice(-40);
  const anchor = clipped[clipped.length - 1];
  return renderThreadCard(sb, anchor, clipped, { backToDriverId: driverId });
}

export function staffInboundNotifyText(
  who: string,
  body: string,
  meta?: { applicationId?: string | null },
): string {
  return [
    "💬 <b>Сообщение от водителя</b>",
    esc(who),
    meta?.applicationId ? `Заявка: <code>${esc(meta.applicationId)}</code>` : "",
    "",
    esc(clipBody(body, 3500)),
  ].filter((x) => x !== undefined && x !== null).filter((x, i, a) => !(x === "" && a[i - 1] === "")).join("\n");
}

export function staffInboundNotifyKb(messageId: string, opts?: {
  driverId?: string | null;
  applicationId?: string | null;
}): Btn[][] {
  const kb: Btn[][] = [
    [btn("↩️ Ответить", `MSR|${messageId}`), btn("📜 Тред", `SMI|${messageId}`)],
  ];
  if (opts?.applicationId) kb.push([btn("ℹ️ Заявка", `SAI|${opts.applicationId}`)]);
  if (opts?.driverId) kb.push([btn("🚕 Водитель", `SDI|${opts.driverId}`)]);
  kb.push([btn("💬 Переписка", "SMG|0")]);
  return kb;
}

/** Mirror outbound into staff chat (same place as inbound notify). */
export function staffOutboundNotifyText(
  who: string,
  body: string,
  meta?: { by?: string | null; applicationId?: string | null },
): string {
  return [
    "💬 <b>Сообщение от диспетчера</b>",
    esc(who),
    meta?.by ? `Отправил: ${esc(meta.by)}` : "",
    meta?.applicationId ? `Заявка: <code>${esc(meta.applicationId)}</code>` : "",
    "",
    esc(clipBody(body, 3500)),
  ].filter((x) => x !== undefined && x !== null).filter((x, i, a) => !(x === "" && a[i - 1] === "")).join("\n");
}

export function staffOutboundNotifyKb(messageId: string, opts?: {
  driverId?: string | null;
  applicationId?: string | null;
}): Btn[][] {
  const kb: Btn[][] = [[btn("📜 Тред", `SMI|${messageId}`)]];
  if (opts?.applicationId) kb.push([btn("ℹ️ Заявка", `SAI|${opts.applicationId}`)]);
  if (opts?.driverId) kb.push([btn("🚕 Водитель", `SDI|${opts.driverId}`)]);
  kb.push([btn("💬 Переписка", "SMG|0")]);
  return kb;
}

export async function resolveDriverTelegram(
  sb: SupabaseClient,
  driverId: string,
): Promise<{ telegram_id: number; phone: string | null } | null> {
  const { data } = await sb.from("i2_telegram")
    .select("telegram_id, phone")
    .eq("driver_id", driverId)
    .maybeSingle();
  if (!data?.telegram_id) return null;
  return { telegram_id: Number(data.telegram_id), phone: data.phone ?? null };
}

export async function resolveApplicationTarget(
  sb: SupabaseClient,
  appId: string,
): Promise<{
  telegram_id: number;
  full_name: string;
  driver_id: string | null;
  status: string;
} | null> {
  const { data } = await sb.from("i2_park_applications")
    .select("id, telegram_id, full_name, driver_id, status")
    .eq("id", appId)
    .maybeSingle();
  if (!data?.telegram_id) return null;
  return {
    telegram_id: Number(data.telegram_id),
    full_name: String(data.full_name || "Водитель"),
    driver_id: data.driver_id ? String(data.driver_id) : null,
    status: String(data.status || ""),
  };
}

export function composePromptStaff(targetLabel: string): string {
  return (
    `✍️ <b>Сообщение водителю</b>\n` +
    `${esc(targetLabel)}\n\n` +
    `Напишите текст или пришлите фото (можно с подписью).\n` +
    `Отмена: /cancel`
  );
}

export function composePromptDriver(): string {
  return t(
    "💬 <b>Связаться с диспетчером</b>\n\nНапишите вопрос или комментарий одним сообщением.\nМожно прислать фото, с подписью или без.\nОтвет придёт в этот же чат.\nОтмена: /cancel",
  );
}

/** Для counts / очередей — сколько сообщений за 48ч. */
export async function countRecentMessages(sb: SupabaseClient): Promise<number> {
  const since = new Date(Date.now() - 48 * 3600_000).toISOString();
  const { count } = await sb.from(TABLE)
    .select("id", { count: "exact", head: true })
    .gte("created_at", since);
  return count ?? 0;
}

/** Unanswered inbound for agent/staff pull API. */
export async function listUnansweredInbox(
  sb: SupabaseClient,
  opts?: { limit?: number; olderThan?: string | null },
): Promise<{ items: MessageRow[]; total: number }> {
  const limit = Math.min(Math.max(opts?.limit ?? 20, 1), 100);
  let q = sb.from(TABLE)
    .select("*", { count: "exact" })
    .eq("direction", "in")
    .is("answered_at", null)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (opts?.olderThan) q = q.lt("created_at", opts.olderThan);
  const { data, count, error } = await q;
  if (error) throw new Error(error.message || "dispatch inbox query failed");
  return { items: (data || []) as MessageRow[], total: count ?? 0 };
}

export async function listThreadMessages(
  sb: SupabaseClient,
  threadKey: string,
  limit = 40,
): Promise<MessageRow[]> {
  const { data, error } = await sb.from(TABLE)
    .select("*")
    .eq("thread_key", threadKey)
    .order("created_at", { ascending: true })
    .limit(Math.min(Math.max(limit, 1), 100));
  if (error) throw new Error(error.message || "dispatch thread query failed");
  return (data || []) as MessageRow[];
}

/** Mark all unanswered inbound rows in a thread as answered. */
export async function markThreadAnswered(
  sb: SupabaseClient,
  threadKey: string,
  answeredBy: string,
  replyToId?: string | null,
): Promise<number> {
  const now = new Date().toISOString();
  let q = sb.from(TABLE)
    .update({ answered_at: now, answered_by: answeredBy.slice(0, 120) })
    .eq("thread_key", threadKey)
    .eq("direction", "in")
    .is("answered_at", null);
  // If a specific inbound id is known, still clear the whole open thread
  // so older unanswered lines in the same chat don't linger.
  void replyToId;
  const { data, error } = await q.select("id");
  if (error) throw new Error(error.message || "mark answered failed");
  return data?.length ?? 0;
}

export async function markMessageAgentNotified(
  sb: SupabaseClient,
  id: string,
): Promise<void> {
  await sb.from(TABLE)
    .update({ agent_notified_at: new Date().toISOString() })
    .eq("id", id);
}

export type DispatchWebhookConfig = {
  url: string;
  token: string | null;
  enabled: boolean;
};

/** Immediate first-ack to driver (does NOT mark thread answered). */
export const DISPATCH_FIRST_ACK_TEXT =
  "Приняли ваше сообщение. Диспетчер уже смотрит — ответим здесь в чате.";

export type DispatchAutoAckConfig = {
  enabled: boolean;
};

async function readPrivateSetting(
  sb: SupabaseClient,
  key: string,
): Promise<string | null> {
  try {
    const { data } = await sb.schema("private").from("settings")
      .select("value")
      .eq("key", key)
      .maybeSingle();
    const v = data?.value;
    return typeof v === "string" && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

/** Env wins; then private.settings. notify=0 disables push only. */
export async function loadDispatchWebhookConfig(
  sb: SupabaseClient,
): Promise<DispatchWebhookConfig> {
  const envUrl = Deno.env.get("I2_DISPATCH_WEBHOOK_URL")?.trim() || "";
  const envToken = Deno.env.get("I2_DISPATCH_WEBHOOK_TOKEN")?.trim() || "";
  const envNotify = Deno.env.get("I2_DISPATCH_AGENT_NOTIFY")?.trim();
  const url = envUrl || (await readPrivateSetting(sb, "intercity2_dispatch_webhook_url")) || "";
  const token = envToken ||
    (await readPrivateSetting(sb, "intercity2_dispatch_webhook_token")) ||
    null;
  const notifySetting = envNotify ??
    (await readPrivateSetting(sb, "intercity2_dispatch_agent_notify"));
  const enabled = !!url && notifySetting !== "0" && notifySetting !== "false";
  return { url, token, enabled };
}

/**
 * First-ack kill-switch. Default ON.
 * Env `I2_DISPATCH_AUTO_ACK=0` / settings `intercity2_dispatch_auto_ack=0` → off.
 */
export async function loadDispatchAutoAckConfig(
  sb: SupabaseClient,
): Promise<DispatchAutoAckConfig> {
  const envAck = Deno.env.get("I2_DISPATCH_AUTO_ACK")?.trim();
  const setting = envAck ??
    (await readPrivateSetting(sb, "intercity2_dispatch_auto_ack"));
  const enabled = setting !== "0" && setting !== "false";
  return { enabled };
}

/** True if thread already got a first-ack out in the last `withinMs`. */
export async function threadHasRecentFirstAck(
  sb: SupabaseClient,
  threadKey: string,
  withinMs = 10 * 60_000,
): Promise<boolean> {
  const since = new Date(Date.now() - withinMs).toISOString();
  const { data } = await sb.from(TABLE)
    .select("id, body")
    .eq("thread_key", threadKey)
    .eq("direction", "out")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(20);
  const needle = DISPATCH_FIRST_ACK_TEXT.slice(0, 40);
  return (data || []).some((r) => String(r.body || "").includes(needle));
}

/**
 * Unanswered inbound older than `olderThanSec` with no later out in the same thread.
 * Used by stale-ack poller (backup if Edge first-ack missed).
 */
export async function listStaleUnansweredNeedingAck(
  sb: SupabaseClient,
  opts?: { olderThanSec?: number; limit?: number },
): Promise<MessageRow[]> {
  const olderThanSec = Math.min(Math.max(opts?.olderThanSec ?? 30, 5), 3600);
  const limit = Math.min(Math.max(opts?.limit ?? 20, 1), 50);
  const cutoff = new Date(Date.now() - olderThanSec * 1000).toISOString();
  const { items } = await listUnansweredInbox(sb, { limit: 100, olderThan: cutoff });
  const out: MessageRow[] = [];
  for (const row of items) {
    if (out.length >= limit) break;
    if (await threadHasRecentFirstAck(sb, row.thread_key)) continue;
    const { data: laterOut } = await sb.from(TABLE)
      .select("id")
      .eq("thread_key", row.thread_key)
      .eq("direction", "out")
      .gt("created_at", row.created_at)
      .limit(1)
      .maybeSingle();
    if (laterOut?.id) continue;
    out.push(row);
  }
  return out;
}

export type AgentNotifyPayload = {
  park: "intercity2";
  event: "driver_dispatch_message";
  message_id: string;
  thread_key: string;
  body: string;
  driver_telegram_id: number;
  driver_id: string | null;
  application_id: string | null;
  who: string;
  created_at: string;
  context: string;
  /** Explicit fields for Automation to parse without reading prose. */
  reply_required: true;
  reply_task: "dispatch_reply";
  /** TP-108: money/ops wait for staff Confirm. */
  approval_required?: boolean;
  approval_id?: string | null;
  approval_kinds?: string[];
  execute_allowed?: boolean;
  /** Saved driver language. The dispatcher writes in it; fixed phrases are translated in the bot. */
  driver_language?: "ru" | "uz" | "tg" | "ky";
};

/** Точная фраза Алексея. Водителю по теме «бесплатный 6-й день» — только она. */
export const DAY6_FREE_CLAIM_REPLY =
  "Вы включили смену раньше 00:00, оставшееся время вам идет на последний день, это и имеется ввиду бесплатный день, не сутки.";

/**
 * Hard rule for the dispatcher prompt. Driver-facing text is the sentence above
 * and nothing else: no charge list, no refusal essay, no apology, no refund offer.
 */
export const DAY6_FREE_CLAIM_RULE =
  `ЖЁСТКОЕ ПРАВИЛО: если водитель пишет, что 6-й день должен быть бесплатным, ` +
  `или что двойное списание при переходе времени на 24:00/00:00 означает бесплатный день — ` +
  `text ТОЛЬКО эта фраза, без других предложений: «${DAY6_FREE_CLAIM_REPLY}» ` +
  `Не перечисляй списания, не пиши что не сделаешь 6-й день бесплатным, не извиняйся, не предлагай возврат. ` +
  `Не создавай бесплатный день и не делай возврат. `;

/** Driver says day 6 should be free, or a midnight double charge means a free day. */
export function driverClaimsFreeSixthDay(body: string): boolean {
  const t = body.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
  if (!/(?:бесплат|безплат|беспалат)/.test(t)) return false;
  const sixthDay =
    /(?:^|[^0-9])6\s*[-–.]?\s*(?:й|ый|ой|го|ому|ем|м)?\s*д(?:ень|ня|не|ню|ней)/.test(t) ||
    /д(?:ень|ня|не)\s*(?:номер\s*)?(?:6\b|шест)/.test(t) ||
    /шест(?:ой|ого|ому|ый|ом)\s*д(?:ень|ня|не|ню)/.test(t) ||
    /последн(?:ий|его|ему|ем)\s+д(?:ень|ня|не|ню)/.test(t);
  if (sixthDay) return true;
  const doubleCharge =
    /дважды|два раза|2 раза|двойн|повторн(?:ый|ое|ая|ые)?\s+списан|списа\w{0,12}\s+(?:два|дважды|повтор)/
      .test(t);
  const midnight = /00[:.]00|24[:.]00|полуноч|(?:на|в|к)\s+00\b/.test(t);
  return doubleCharge && midnight;
}

export function buildAgentNotifyPayload(
  row: MessageRow,
  who: string,
  opts?: {
    approvalRequired?: boolean;
    approvalId?: string | null;
    approvalKinds?: string[];
    contextSuffix?: string;
    driverLanguage?: "ru" | "uz" | "tg" | "ky";
  },
): AgentNotifyPayload {
  const driverLanguage = opts?.driverLanguage || "ru";
  const preview = clipBody(row.body, 500).replace(/\s+/g, " ");
  const approvalRequired = !!opts?.approvalRequired;
  const day6Claim = driverClaimsFreeSixthDay(row.body);
  let context =
    `TP-106 MAIN ОБЯЗАТЕЛЬНО: водитель написал диспетчеру. ` +
    `who=${who}; tg=${row.driver_telegram_id}; driver_id=${row.driver_id || "-"}; ` +
    `message_id=${row.id}; thread=${row.thread_key}; text=${preview}. ` +
    DAY6_FREE_CLAIM_RULE +
    (day6Claim
      ? `ЭТО СООБЩЕНИЕ ПОДПАДАЕТ ПОД ПРАВИЛО: text равен фразе выше символ в символ. Fleet не открывать, возврат не делать. `
      : "") +
    `ПЕРВЫМ делом (до чтения репо/Fleet): POST ?task=dispatch_reply ` +
    `JSON {"message_id":"${row.id}","text":${day6Claim ? JSON.stringify(DAY6_FREE_CLAIM_REPLY) : `"<helpful answer>"`}} ` +
    `header x-i2-secret. URL=private.settings.intercity2_bot_fn_url ` +
    `(или env INTERCITY2_BOT_FN_URL); secret=intercity2_billing_secret ` +
    `(или INTERCITY2_BILLING_SECRET / webhook secret). ` +
    `driver_language=${driverLanguage}. Правило 6-го дня — text строго русская фраза выше, бот сам переведёт. ` +
    `Иначе пиши text сразу на языке водителя (ru русский, uz узбекская латиница, tg таджикский, ky кыргызский). ` +
    `Внешний переводчик не вызывать. ` +
    `Edge мог уже отправить first-ack — на обычном чате дай полный ответ. ` +
    `Если сработало жёсткое правило про 6-й день — полный ответ запрещён, только заданная фраза. `;
  context +=
    `SCOPE: только driver_telegram_id=${row.driver_telegram_id} / message_id=${row.id} — чужих водителей НЕ трогать. `;
  if (approvalRequired) {
    context +=
      `TP-108/TP-109: approval_required=true execute_allowed=false — ` +
      `можно «передали на согласование», но НИКОГДА не пиши «отключаю/вернул/поставил класс», ` +
      `НЕ заканчивай смену, НЕ возврат/списание, НЕ меняй класс/тариф/Fleet до staff ✅ ` +
      `(event=staff_approval_confirmed / status=confirmed). `;
  } else {
    context +=
      `Ясный Comfort→Comfort+ только если это НЕ запрос на согласование: поправь Fleet MAIN, потом ответь. ` +
      `Деньги/увольнения/смена без ясности и без Confirm — не трогай, эскалируй Алексею после ответа.`;
  }
  if (opts?.contextSuffix) context += opts.contextSuffix;
  context += DAY6_FREE_CLAIM_RULE;
  if (day6Claim) {
    context +=
      `ЭТО СООБЩЕНИЕ ПОДПАДАЕТ ПОД ПРАВИЛО: text равен фразе выше символ в символ. Fleet не открывать, возврат не делать. `;
  }
  return {
    park: "intercity2",
    event: "driver_dispatch_message",
    message_id: row.id,
    thread_key: row.thread_key,
    body: row.body,
    driver_telegram_id: row.driver_telegram_id,
    driver_id: row.driver_id,
    application_id: row.application_id,
    who,
    created_at: row.created_at,
    reply_required: true,
    reply_task: "dispatch_reply",
    approval_required: approvalRequired || undefined,
    approval_id: opts?.approvalId ?? undefined,
    approval_kinds: opts?.approvalKinds?.length ? opts.approvalKinds : undefined,
    execute_allowed: approvalRequired ? false : true,
    driver_language: driverLanguage,
    context,
  };
}

/**
 * Best-effort push to Cursor Automation / Slack / ntfy.
 * Never throws to the Telegram path.
 */
export async function notifyAgentWebhook(
  sb: SupabaseClient,
  row: MessageRow,
  who: string,
  opts?: {
    approvalRequired?: boolean;
    approvalId?: string | null;
    approvalKinds?: string[];
    contextSuffix?: string;
  },
): Promise<{ ok: boolean; skipped?: boolean; status?: number; error?: string }> {
  const cfg = await loadDispatchWebhookConfig(sb);
  if (!cfg.enabled) return { ok: true, skipped: true };
  const driverLanguage = await readLanguage(sb, row.driver_telegram_id) ?? "ru";
  const payload = buildAgentNotifyPayload(row, who, { ...opts, driverLanguage });
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "User-Agent": "intercity2-bot-dispatch/1.0",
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
      console.error("dispatch agent webhook:", res.status, errText.slice(0, 300));
      return { ok: false, status: res.status, error: errText.slice(0, 200) };
    }
    try {
      await markMessageAgentNotified(sb, row.id);
    } catch (e) {
      console.error("agent_notified_at:", e);
    }
    return { ok: true, status: res.status };
  } catch (e) {
    console.error("dispatch agent webhook error:", e);
    return { ok: false, error: String(e).slice(0, 200) };
  }
}

export type InboxApiItem = {
  id: string;
  thread_key: string;
  body: string;
  driver_telegram_id: number;
  driver_id: string | null;
  application_id: string | null;
  who: string;
  created_at: string;
  agent_notified_at: string | null;
  media_type?: string | null;
  has_photo?: boolean;
};

export async function inboxItemWithWho(
  sb: SupabaseClient,
  row: MessageRow,
): Promise<InboxApiItem> {
  const who = await driverLabel(sb, row.driver_id, row.driver_telegram_id);
  return {
    id: row.id,
    thread_key: row.thread_key,
    body: row.body,
    driver_telegram_id: row.driver_telegram_id,
    driver_id: row.driver_id,
    application_id: row.application_id,
    who,
    created_at: row.created_at,
    agent_notified_at: row.agent_notified_at,
    media_type: row.media_type ?? null,
    has_photo: !!row.telegram_file_id,
  };
}

export type { Staff };
