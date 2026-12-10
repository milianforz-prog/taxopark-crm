/** Переписка водитель ↔ диспетчер (Империя). */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { Btn, Staff } from "./staff.ts";

const PAGE = 8;
const TZ = "Europe/Moscow";
const TABLE = "imperia_messages";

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
  created_at: string;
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

export async function insertMessage(
  sb: SupabaseClient,
  row: MessageInsert,
): Promise<MessageRow> {
  const { data, error } = await sb.from(TABLE).insert({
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
  }).select("*").single();
  if (error || !data) throw new Error(error?.message || "imperia_messages insert failed");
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

export async function staffMessagesPage(
  sb: SupabaseClient,
  page: number,
): Promise<[string, Btn[][]]> {
  const from = page * PAGE;
  const { data, count } = await sb.from(TABLE)
    .select(
      "id, thread_key, direction, body, driver_telegram_id, driver_id, application_id, created_at",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .range(from, from + PAGE - 1);
  const total = count ?? 0;
  if (!data?.length) {
    return [
      "💬 <b>Переписка</b>\n\nПока пусто. Водитель жмёт «Связаться с диспетчером» — сообщение появится здесь.",
      [[btn("⬅️ К очередям", "SM|q")]],
    ];
  }
  const lines = [`💬 <b>Переписка</b> · стр. ${page + 1}`, ""];
  const kb: Btn[][] = [];
  for (const row of data) {
    const who = await driverLabel(sb, row.driver_id as string | null, Number(row.driver_telegram_id));
    const arrow = row.direction === "in" ? "⬅️" : "➡️";
    const preview = String(row.body || "").replace(/\s+/g, " ").slice(0, 48);
    lines.push(`${arrow} ${esc(who)} · ${fmt(String(row.created_at))}`);
    lines.push(`   ${esc(preview)}${String(row.body).length > 48 ? "…" : ""}`);
    kb.push([btn(`${arrow} ${String(who).slice(0, 28)}`, `SMI|${row.id}`)]);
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

  const { data: thread } = await sb.from(TABLE)
    .select("*")
    .eq("thread_key", row.thread_key)
    .order("created_at", { ascending: true })
    .limit(12);
  const who = await driverLabel(sb, row.driver_id, row.driver_telegram_id);
  const lines = [
    "💬 <b>Переписка</b>",
    `С: <b>${esc(who)}</b>`,
    `TG: <code>${row.driver_telegram_id}</code>`,
    row.driver_id ? `driver: <code>${esc(row.driver_id)}</code>` : "",
    row.application_id ? `заявка: <code>${esc(row.application_id)}</code>` : "",
    "",
  ].filter(Boolean);

  for (const m of (thread || []) as MessageRow[]) {
    const tag = m.direction === "in" ? "водитель" : "диспетчер";
    lines.push(`<b>${tag}</b> · ${fmt(m.created_at)}`);
    lines.push(esc(m.body));
    lines.push("");
  }

  const kb: Btn[][] = [
    [btn("↩️ Ответить", `MSR|${row.id}`)],
  ];
  if (row.driver_id) kb.push([btn("🚕 Карточка водителя", `SDI|${row.driver_id}`)]);
  if (row.application_id) kb.push([btn("ℹ️ Заявка", `SAI|${row.application_id}`)]);
  kb.push([btn("⬅️ К переписке", "SMG|0")]);
  return [lines.join("\n"), kb];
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
  const kb: Btn[][] = [[btn("↩️ Ответить", `MSR|${messageId}`)]];
  if (opts?.applicationId) kb.push([btn("ℹ️ Заявка", `SAI|${opts.applicationId}`)]);
  if (opts?.driverId) kb.push([btn("🚕 Водитель", `SDI|${opts.driverId}`)]);
  kb.push([btn("💬 Переписка", "SMG|0")]);
  return kb;
}

export async function resolveDriverTelegram(
  sb: SupabaseClient,
  driverId: string,
): Promise<{ telegram_id: number; phone: string | null } | null> {
  const { data } = await sb.from("imperia_telegram")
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
  const { data } = await sb.from("imperia_park_applications")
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
    `Напишите текст одним сообщением.\n` +
    `Отмена: /cancel`
  );
}

export function composePromptDriver(): string {
  return (
    "💬 <b>Связаться с диспетчером</b>\n\n" +
    "Напишите вопрос или комментарий одним сообщением.\n" +
    "Ответ придёт в этот же чат.\n" +
    "Отмена: /cancel"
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

export type { Staff };
