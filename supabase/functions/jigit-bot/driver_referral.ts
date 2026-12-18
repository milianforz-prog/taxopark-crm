/**
 * Рефералка водитель → водитель, Джигит.
 * 1000 ₽ на баланс Яндекс Про пригласившему. Новичку ничего.
 * Выплаты только при private.settings.jigit_driver_referral_enabled.
 * Не использует jigit_staff.referral_code, jigit_referral_payouts и staffReferralPage.
 */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { t, translatorFor } from "./i18n/index.ts";
import {
  decideReferralSettle,
  DRIVER_REFERRAL_AMOUNT,
  DRIVER_REFERRAL_FLEET_AMOUNT,
  DRIVER_REFERRAL_MONTH_LIMIT,
  driverReferralIdempotencyKey,
  expiresAtIso,
  fleetCreditDescription,
  fleetFailureCount,
  INVITE_CODE_ATTEMPTS,
  isWellFormedInviteCode,
  licenseKey,
  moscowMonthStartIso,
  normalizeInviteCode,
  phoneKey,
  randomInviteCode,
  referralFlagOn,
  shortReferralId,
} from "./driver_referral_rules.ts";

export {
  DRIVER_REFERRAL_AMOUNT,
  DRIVER_REFERRAL_FLEET_AMOUNT,
  fleetCreditDescription,
};

type Btn = { text: string; callback_data: string };
const btn = (text: string, data: string): Btn => ({ text, callback_data: data });
const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export type Notify = (telegramId: number, text: string) => Promise<void>;
export type FleetCredit = (args: {
  driverId: string;
  amount: string;
  description: string;
  idempotencyKey: string;
}) => Promise<{ txId: string | null }>;
export type LicenseLookup = (driverId: string) => Promise<string | null>;

type ReferralRow = {
  id: string;
  inviter_driver_id: string;
  inviter_telegram_id: number;
  invitee_telegram_id: number;
  invitee_driver_id: string | null;
  application_id: string | null;
  code_used: string;
  code_source: string;
  invitee_phone_key: string | null;
  invitee_license: string | null;
  status: string;
  reject_reason: string | null;
  hold_reason: string | null;
  amount: number;
  fleet_idempotency_key: string;
  fleet_tx_id: string | null;
  approved_at: string | null;
  expires_at: string | null;
  qualified_at: string | null;
  paid_at: string | null;
  decided_by_telegram_id: number | null;
  created_at: string;
};

const OPEN_FOR_SETTLE = ["approved", "qualified", "failed"];
const OCCUPYING = ["applied", "approved", "qualified", "held", "paid", "failed"];

const STATUS_LABEL: Record<string, string> = {
  applied: "заявка",
  approved: "ждёт минус",
  qualified: "условие выполнено",
  held: "на проверке",
  paid: "начислено",
  rejected: "не засчитано",
  expired: "срок вышел",
  failed: "ошибка Fleet",
};

const REASON_LABEL: Record<string, string> = {
  self: "сам себя",
  same_phone: "тот же телефон",
  already_rewarded: "бонус этому человеку уже был",
  code_inactive: "код не действует",
  application_rejected: "заявку отклонили",
  application_replaced: "заявку заменили",
  invitee_fired: "приглашённый уволен",
  staff_rejected: "отклонил сотрудник",
  month_limit: "больше 100 в этом месяце",
  inviter_fired: "пригласивший уволен",
  already_in_park: "уже работает в парке",
  staff_and_driver: "ссылка сотрудника и код водителя",
  fleet_error: "ошибка Fleet",
  connect_fee_missing: "нет платы 3000 ₽ по этой заявке",
  pending_unfire: "ждёт, пока бывшего водителя вернут в парк",
};

function reasonLabel(code: string | null | undefined): string {
  if (!code) return "";
  if (code.startsWith("fleet:")) return `ошибка Fleet, попытка ${code.slice(6)}`;
  return REASON_LABEL[code] || code;
}

export async function driverReferralPayoutsEnabled(sb: SupabaseClient): Promise<boolean> {
  // service role cannot read schema private ("Invalid schema: private").
  try {
    const { data, error } = await sb.rpc("jigit_driver_referral_enabled");
    if (!error) return referralFlagOn(typeof data === "string" ? data : null);
    console.error("driver referral flag rpc:", error.message);
  } catch (e) {
    console.error("driver referral flag rpc:", e);
  }
  return false;
}

type ResolvedCode = {
  code: string;
  driverId: string;
  telegramId: number;
  phone: string | null;
  workStatus: string | null;
  linked: boolean;
  active: boolean;
};

async function loadCode(sb: SupabaseClient, raw: string): Promise<ResolvedCode | null> {
  const code = normalizeInviteCode(raw);
  if (!code) return null;
  const { data } = await sb.from("jigit_driver_invite_codes")
    .select("code, driver_id, telegram_id, active")
    .eq("code", code)
    .maybeSingle();
  if (!data?.driver_id) return null;
  const driverId = String(data.driver_id);
  const { data: driver } = await sb.from("drivers")
    .select("id, phone, work_status")
    .eq("id", driverId)
    .maybeSingle();
  const { data: link } = await sb.from("jigit_telegram")
    .select("telegram_id")
    .eq("driver_id", driverId)
    .limit(1)
    .maybeSingle();
  return {
    code: String(data.code),
    driverId,
    telegramId: Number(link?.telegram_id || data.telegram_id),
    phone: driver?.phone ? String(driver.phone) : null,
    workStatus: driver?.work_status ? String(driver.work_status) : null,
    linked: !!link?.telegram_id,
    active: data.active !== false && !!driver?.id,
  };
}

function codeIsLive(row: ResolvedCode): boolean {
  return row.active && row.linked && row.workStatus !== "fired";
}

async function isStaffCode(sb: SupabaseClient, raw: string): Promise<boolean> {
  const code = normalizeInviteCode(raw).toLowerCase();
  if (!code) return false;
  const { data } = await sb.from("jigit_staff")
    .select("id")
    .ilike("referral_code", code)
    .eq("active", true)
    .maybeSingle();
  return !!data?.id;
}

export type CodeAccept =
  | { ok: true; message: string; payload: Record<string, unknown> }
  | { ok: false; message: string; payload: Record<string, unknown>; keyboard: Btn[][] };

function skipKb(): Btn[][] {
  return [[btn(t("Пропустить"), "DIC|s")]];
}

function failAttempt(
  payload: Record<string, unknown>,
  message: string,
): CodeAccept {
  const attempts = Number(payload.invite_bad_attempts || 0) + 1;
  const next = { ...payload, invite_bad_attempts: attempts };
  if (attempts >= INVITE_CODE_ATTEMPTS) {
    return {
      ok: false,
      message: `${message}\n${t("Слишком много попыток. Нажмите «Пропустить».")}`,
      payload: next,
      keyboard: skipKb(),
    };
  }
  return { ok: false, message, payload: next, keyboard: skipKb() };
}

export function inviteStepView(payload: Record<string, unknown>): { text: string; keyboard: Btn[][] } {
  const attempts = Number(payload.invite_bad_attempts || 0);
  if (attempts >= INVITE_CODE_ATTEMPTS) {
    return {
      text: t("🎁 Слишком много неверных кодов. Нажмите «Пропустить»."),
      keyboard: skipKb(),
    };
  }
  const prefill = payload.invite_from_link && !payload.invite_enter_other
    ? normalizeInviteCode(String(payload.invite_code_prefill || ""))
    : "";
  if (prefill) {
    return {
      text: t("🎁 Код приглашения из ссылки: <code>{0}</code>\nОставить этот код или ввести другой?", esc(prefill)),
      keyboard: [
        [btn(t("Оставить"), "DIC|k")],
        [btn(t("Ввести другой"), "DIC|c"), btn(t("Пропустить"), "DIC|s")],
      ],
    };
  }
  return {
    text: t("🎁 Если вас пригласил водитель парка, введите его код.\nЕсли кода нет — нажмите «Пропустить»."),
    keyboard: skipKb(),
  };
}

export function keptInviteFields(payload: Record<string, unknown> | null | undefined) {
  if (!payload) return {};
  const out: Record<string, unknown> = {};
  if (payload.invite_from_link) out.invite_from_link = true;
  if (payload.invite_code_prefill) out.invite_code_prefill = payload.invite_code_prefill;
  return out;
}

export function clearInviteChoice(payload: Record<string, unknown>): Record<string, unknown> {
  const next = { ...payload };
  delete next.invite_code;
  delete next.invite_code_source;
  delete next.invite_driver_id;
  return next;
}

async function judgeCode(
  sb: SupabaseClient,
  raw: string,
  inviteeTelegramId: number,
): Promise<
  | { kind: "ok"; row: ResolvedCode }
  | { kind: "staff" | "missing" | "inactive" | "self" }
> {
  if (await isStaffCode(sb, raw)) return { kind: "staff" };
  const row = await loadCode(sb, raw);
  if (!row) return { kind: "missing" };
  if (!codeIsLive(row)) return { kind: "inactive" };
  if (row.telegramId === inviteeTelegramId) return { kind: "self" };
  const { data: link } = await sb.from("jigit_telegram")
    .select("driver_id")
    .eq("telegram_id", inviteeTelegramId)
    .maybeSingle();
  if (link?.driver_id && String(link.driver_id) === row.driverId) return { kind: "self" };
  return { kind: "ok", row };
}

function acceptOk(payload: Record<string, unknown>, row: ResolvedCode, source: "manual" | "link"): CodeAccept {
  return {
    ok: true,
    message: t("✅ Код принят. Продолжаем регистрацию."),
    payload: {
      ...payload,
      invite_code: row.code,
      invite_code_source: source,
      invite_driver_id: row.driverId,
      invite_bad_attempts: 0,
      invite_enter_other: false,
    },
  };
}

export async function acceptTypedInviteCode(
  sb: SupabaseClient,
  inviteeTelegramId: number,
  raw: string,
  payload: Record<string, unknown>,
): Promise<CodeAccept> {
  if (Number(payload.invite_bad_attempts || 0) >= INVITE_CODE_ATTEMPTS) {
    return {
      ok: false,
      message: t("Нажмите «Пропустить»."),
      payload,
      keyboard: skipKb(),
    };
  }
  const code = normalizeInviteCode(raw);
  if (!isWellFormedInviteCode(code) && !await isStaffCode(sb, code)) {
    return failAttempt(
      payload,
      t("Код не найден. Проверьте код и введите ещё раз или нажмите «Пропустить»."),
    );
  }
  const judged = await judgeCode(sb, code, inviteeTelegramId);
  if (judged.kind === "staff") {
    return failAttempt(
      payload,
      t("Это код сотрудника, а не водителя. Введите код водителя или нажмите «Пропустить»."),
    );
  }
  if (judged.kind === "self") {
    return failAttempt(
      payload,
      t("Этот код принадлежит вам. Введите код другого водителя или нажмите «Пропустить»."),
    );
  }
  if (judged.kind === "inactive") {
    return failAttempt(
      payload,
      t("Код сейчас не действует. Введите другой код или нажмите «Пропустить»."),
    );
  }
  if (judged.kind === "missing" || judged.kind !== "ok") {
    return failAttempt(
      payload,
      t("Код не найден. Проверьте код и введите ещё раз или нажмите «Пропустить»."),
    );
  }
  return acceptOk(payload, judged.row, "manual");
}

export async function keepLinkedInviteCode(
  sb: SupabaseClient,
  inviteeTelegramId: number,
  payload: Record<string, unknown>,
): Promise<CodeAccept> {
  const raw = String(payload.invite_code_prefill || "");
  const judged = await judgeCode(sb, raw, inviteeTelegramId);
  if (judged.kind !== "ok") {
    const via = await acceptTypedInviteCode(sb, inviteeTelegramId, raw, payload);
    return via;
  }
  return acceptOk(payload, judged.row, "link");
}

export async function ensureDriverInviteCode(
  sb: SupabaseClient,
  driverId: string,
  telegramId: number,
): Promise<string | null> {
  const { data: existing, error: readErr } = await sb.from("jigit_driver_invite_codes")
    .select("code, telegram_id")
    .eq("driver_id", driverId)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message);
  if (existing?.code) {
    if (Number(existing.telegram_id) !== telegramId) {
      await sb.from("jigit_driver_invite_codes")
        .update({ telegram_id: telegramId })
        .eq("driver_id", driverId);
    }
    return String(existing.code);
  }
  for (let i = 0; i < 8; i++) {
    const code = randomInviteCode(crypto.getRandomValues(new Uint8Array(6)));
    const { error } = await sb.from("jigit_driver_invite_codes").insert({
      driver_id: driverId,
      telegram_id: telegramId,
      code,
      active: true,
    });
    if (!error) return code;
    if (/duplicate|unique/i.test(error.message)) {
      const { data: again } = await sb.from("jigit_driver_invite_codes")
        .select("code")
        .eq("driver_id", driverId)
        .maybeSingle();
      if (again?.code) return String(again.code);
      continue;
    }
    throw new Error(error.message);
  }
  return null;
}

async function referralStats(sb: SupabaseClient, driverId: string) {
  const { data, error } = await sb.from("jigit_driver_referrals")
    .select("status, amount, paid_at")
    .eq("inviter_driver_id", driverId)
    .limit(500);
  if (error) throw new Error(error.message);
  const rows = data || [];
  const monthStart = Date.parse(moscowMonthStartIso());
  let waiting = 0;
  let paidN = 0;
  let paidSum = 0;
  let monthPaid = 0;
  for (const row of rows) {
    if (row.status === "approved") waiting += 1;
    if (row.status === "paid") {
      paidN += 1;
      paidSum += Number(row.amount) || DRIVER_REFERRAL_AMOUNT;
      const paidAt = row.paid_at ? Date.parse(String(row.paid_at)) : 0;
      if (paidAt >= monthStart) monthPaid += 1;
    }
  }
  return { invited: rows.length, waiting, paidN, paidSum, monthPaid };
}

export async function driverInviteScreen(
  sb: SupabaseClient,
  driverId: string,
  telegramId: number,
  botUsername: string | null,
): Promise<[string, Btn[][]]> {
  const code = await ensureDriverInviteCode(sb, driverId, telegramId);
  if (!code) {
    return [t("🎁 Код приглашения сейчас недоступен. Нажмите «Обновить» позже."), [
      [btn(t("⬅️ В кабинет"), "R")],
    ]];
  }
  const user = botUsername || "Djigit_Taksi_bot";
  const stats = await referralStats(sb, driverId);
  const text = [
    t("🎁 <b>Пригласить водителя</b>"),
    "",
    t("Ваш код: <code>{0}</code>", esc(code)),
    "",
    t("Передайте код знакомому водителю. При регистрации\n«🆕 Новый водитель» он введёт этот код."),
    "",
    t("Ссылка, если удобнее:"),
    `https://t.me/${user}?start=inv_${code}`,
    "",
    t("Вы получите 1000 ₽ на баланс Яндекс Про, когда приглашённый\nбудет принят в парк и закроет минус на балансе после\nсписания 3000 ₽ за подключение."),
    "",
    t("Приглашено: {0}", stats.invited),
    t("Ждут закрытия минуса: {0}", stats.waiting),
    t("Начислено: {0} · {1} ₽", stats.paidN, stats.paidSum),
    t("В этом месяце: {0} из {1}", stats.monthPaid, DRIVER_REFERRAL_MONTH_LIMIT),
  ].join("\n");
  const kb: Btn[][] = [
    [btn(t("📤 Текст для друга"), "DINV|t")],
    [btn(t("🔄 Обновить"), "DINV|r"), btn(t("⬅️ В кабинет"), "R")],
  ];
  return [text, kb];
}

export function inviteShareText(code: string): string {
  return t(
    "Приглашаю в таксопарк «Джигит». Открой @Djigit_Taksi_bot,\nнажми «🆕 Новый водитель» и при регистрации введи код: {0}",
    esc(code),
  );
}

async function occupying(
  sb: SupabaseClient,
  keys: { telegramId?: number | null; phone?: string | null; driverId?: string | null },
  exceptId?: string | null,
): Promise<boolean> {
  const checks: Array<{ col: string; val: string | number }> = [];
  if (keys.telegramId) checks.push({ col: "invitee_telegram_id", val: keys.telegramId });
  if (keys.phone) checks.push({ col: "invitee_phone_key", val: keys.phone });
  if (keys.driverId) checks.push({ col: "invitee_driver_id", val: keys.driverId });
  for (const c of checks) {
    let q = sb.from("jigit_driver_referrals")
      .select("id")
      .eq(c.col, c.val)
      .in("status", OCCUPYING)
      .limit(1);
    if (exceptId) q = q.neq("id", exceptId);
    const { data } = await q;
    if (data?.length) return true;
  }
  return false;
}

async function inviterLicenses(
  sb: SupabaseClient,
  driverId: string,
  lookup?: LicenseLookup,
): Promise<Set<string>> {
  const keys = new Set<string>();
  const { data: apps } = await sb.from("jigit_park_applications")
    .select("license_number")
    .eq("driver_id", driverId)
    .limit(20);
  for (const row of apps || []) {
    const k = licenseKey(row.license_number);
    if (k) keys.add(k);
  }
  if (lookup) {
    try {
      const live = licenseKey(await lookup(driverId));
      if (live) keys.add(live);
    } catch (e) {
      console.error("driver referral license:", e);
    }
  }
  return keys;
}

async function notifyInviter(
  sb: SupabaseClient,
  row: { inviter_driver_id: string; inviter_telegram_id: number },
  kind: "applied" | "approved" | "paid" | "rejected" | "held" | "expired",
  inviteeName: string,
  notify: Notify,
) {
  const { data: link } = await sb.from("jigit_telegram")
    .select("telegram_id")
    .eq("driver_id", row.inviter_driver_id)
    .limit(1)
    .maybeSingle();
  const chat = Number(link?.telegram_id || row.inviter_telegram_id);
  if (!Number.isFinite(chat) || chat <= 0) return;
  try {
    const t = await translatorFor(sb, chat);
    const fio = inviteeName && inviteeName !== "водитель" ? esc(inviteeName) : t("водитель");
    const text = {
      applied: t("🎁 По вашему коду подана заявка: {0}.", fio),
      approved: t("🎁 {0} принят в парк. Бонус 1000 ₽ придёт, когда он закроет минус на балансе.", fio),
      paid: t("✅ На ваш баланс зачислено 1000 ₽ — реферальный бонус за {0}.", fio),
      rejected: t("🎁 Приглашение {0} не засчитано: условия программы не выполнены. Вопросы — диспетчеру.", fio),
      held: t("🎁 Бонус 1000 ₽ за {0} передан на проверку сотруднику парка.", fio),
      expired: t("🎁 Приглашение {0} закрыто: баланс не вышел из минуса за 30 дней.", fio),
    }[kind];
    await notify(chat, text);
  } catch (e) {
    console.error("driver referral notify:", e);
  }
}

async function insertReferral(
  sb: SupabaseClient,
  fields: Record<string, unknown>,
): Promise<ReferralRow | null> {
  const id = crypto.randomUUID();
  const { data, error } = await sb.from("jigit_driver_referrals").insert({
    id,
    amount: DRIVER_REFERRAL_AMOUNT,
    fleet_idempotency_key: driverReferralIdempotencyKey(id),
    ...fields,
  }).select("*").single();
  if (error) {
    console.error("driver referral insert:", error.message);
    return null;
  }
  return data as ReferralRow;
}

export type NewReferralInput = {
  inviteeTelegramId: number;
  inviteeName: string;
  inviteePhone: string | null;
  inviteeLicense: string | null;
  inviteeDriverId: string | null;
  applicationId: string | null;
  code: string;
  source: "manual" | "link";
  staffReferrer: boolean;
  alreadyInPark: boolean;
  lookupLicense?: LicenseLookup;
};

export async function createDriverReferral(
  sb: SupabaseClient,
  input: NewReferralInput,
  notify: Notify,
): Promise<void> {
  const code = normalizeInviteCode(input.code);
  if (!code) return;
  const phone = phoneKey(input.inviteePhone);
  const lic = licenseKey(input.inviteeLicense);
  const resolved = await loadCode(sb, code);
  const base = {
    invitee_telegram_id: input.inviteeTelegramId,
    invitee_driver_id: input.inviteeDriverId,
    application_id: input.applicationId,
    code_used: resolved?.code || code,
    code_source: input.source === "link" ? "link" : "manual",
    invitee_phone_key: phone,
    invitee_license: lic,
  };

  const reject = async (reason: string, inviter?: ResolvedCode) => {
    const row = await insertReferral(sb, {
      ...base,
      inviter_driver_id: inviter?.driverId || resolved?.driverId || "unknown",
      inviter_telegram_id: inviter?.telegramId || resolved?.telegramId || 0,
      status: "rejected",
      reject_reason: reason,
    });
    if (row && inviter) await notifyInviter(sb, row, "rejected", input.inviteeName, notify);
  };

  if (!resolved || !codeIsLive(resolved)) {
    await reject("code_inactive");
    return;
  }

  let self = resolved.telegramId === input.inviteeTelegramId ||
    (input.inviteeDriverId != null && input.inviteeDriverId === resolved.driverId);
  let samePhone = false;
  const inviterPhone = phoneKey(resolved.phone);
  if (phone && inviterPhone && phone === inviterPhone) {
    self = true;
    samePhone = true;
  }
  if (lic) {
    const licenses = await inviterLicenses(sb, resolved.driverId, input.lookupLicense);
    if (licenses.has(lic)) self = true;
  }
  if (self) {
    await reject(samePhone ? "same_phone" : "self", resolved);
    return;
  }
  if (await occupying(sb, {
    telegramId: input.inviteeTelegramId,
    phone,
    driverId: input.inviteeDriverId,
  })) {
    await reject("already_rewarded", resolved);
    return;
  }

  let status = "applied";
  let hold: string | null = null;
  if (input.staffReferrer) {
    status = "held";
    hold = "staff_and_driver";
  } else if (input.alreadyInPark) {
    status = "held";
    hold = "already_in_park";
  }
  const row = await insertReferral(sb, {
    ...base,
    inviter_driver_id: resolved.driverId,
    inviter_telegram_id: resolved.telegramId,
    status,
    hold_reason: hold,
  });
  if (!row) return;
  await notifyInviter(
    sb,
    row,
    status === "held" ? "held" : "applied",
    input.inviteeName,
    notify,
  );
}

export async function retireReplacedDriverReferrals(
  sb: SupabaseClient,
  telegramId: number,
): Promise<void> {
  const { data: apps } = await sb.from("jigit_park_applications")
    .select("id")
    .eq("telegram_id", telegramId)
    .eq("status", "pending");
  const ids = (apps || []).map((row) => String(row.id)).filter(Boolean);
  if (!ids.length) return;
  await sb.from("jigit_driver_referrals").update({
    status: "rejected",
    reject_reason: "application_replaced",
    updated_at: new Date().toISOString(),
  }).in("application_id", ids).in("status", ["applied", "held", "approved", "qualified", "failed"]);
}

export async function rejectDriverReferralForApplication(
  sb: SupabaseClient,
  applicationId: string,
  notify: Notify,
): Promise<void> {
  const { data } = await sb.from("jigit_driver_referrals")
    .select("*")
    .eq("application_id", applicationId)
    .in("status", ["applied", "held", "approved", "qualified", "failed"])
    .maybeSingle();
  if (!data?.id) return;
  const row = data as ReferralRow;
  await sb.from("jigit_driver_referrals").update({
    status: "rejected",
    reject_reason: "application_rejected",
    updated_at: new Date().toISOString(),
  }).eq("id", row.id);
  const name = await inviteeName(sb, row);
  await notifyInviter(sb, row, "rejected", name, notify);
}

async function feeMatchesApplication(
  sb: SupabaseClient,
  driverId: string,
  applicationId: string | null,
): Promise<boolean> {
  const { data } = await sb.from("jigit_connect_fees")
    .select("application_id, charged_at")
    .eq("driver_id", driverId)
    .eq("status", "charged")
    .maybeSingle();
  if (!data) return false;
  if (applicationId && data.application_id && String(data.application_id) === applicationId) {
    return true;
  }
  const chargedAt = data.charged_at ? Date.parse(String(data.charged_at)) : 0;
  return chargedAt > 0 && Date.now() - chargedAt < 15 * 60 * 1000;
}

async function inviteeName(sb: SupabaseClient, row: ReferralRow): Promise<string> {
  if (row.application_id) {
    const { data } = await sb.from("jigit_park_applications")
      .select("full_name")
      .eq("id", row.application_id)
      .maybeSingle();
    if (data?.full_name) return String(data.full_name);
  }
  if (row.invitee_driver_id) {
    const { data } = await sb.from("drivers")
      .select("last_name, first_name, middle_name")
      .eq("id", row.invitee_driver_id)
      .maybeSingle();
    const name = [data?.last_name, data?.first_name, data?.middle_name].filter(Boolean).join(" ");
    if (name) return name;
  }
  return "водитель";
}

async function paidThisMonth(sb: SupabaseClient, inviterDriverId: string): Promise<number> {
  const { count } = await sb.from("jigit_driver_referrals")
    .select("id", { count: "exact", head: true })
    .eq("inviter_driver_id", inviterDriverId)
    .eq("status", "paid")
    .gte("paid_at", moscowMonthStartIso());
  return count || 0;
}

async function loadDriverBrief(sb: SupabaseClient, driverId: string) {
  const { data } = await sb.from("drivers")
    .select("id, phone, work_status")
    .eq("id", driverId)
    .maybeSingle();
  return data;
}

export async function markDriverReferralApproved(
  sb: SupabaseClient,
  input: {
    applicationId: string;
    driverId: string;
    balance: number;
    workStatus: string | null;
    feeCharged: boolean;
    linkedExistingNotFired: boolean;
    lookupLicense?: LicenseLookup;
  },
  notify: Notify,
  credit: FleetCredit,
): Promise<void> {
  const { data } = await sb.from("jigit_driver_referrals")
    .select("*")
    .eq("application_id", input.applicationId)
    .maybeSingle();
  if (!data?.id) return;
  const row = data as ReferralRow;
  if (["rejected", "expired", "paid"].includes(row.status)) return;

  const feeOk = input.feeCharged &&
    await feeMatchesApplication(sb, input.driverId, input.applicationId);
  const now = new Date();
  const patch: Record<string, unknown> = {
    invitee_driver_id: input.driverId,
    updated_at: now.toISOString(),
  };

  if (row.status === "held") {
    await sb.from("jigit_driver_referrals").update({
      ...patch,
      approved_at: row.approved_at || now.toISOString(),
    }).eq("id", row.id);
    return;
  }

  if (!feeOk) {
    await sb.from("jigit_driver_referrals").update({
      ...patch,
      status: "held",
      hold_reason: "connect_fee_missing",
    }).eq("id", row.id).in("status", ["applied", "approved"]);
    const name = await inviteeName(sb, { ...row, invitee_driver_id: input.driverId });
    await notifyInviter(sb, row, "held", name, notify);
    return;
  }

  if (input.linkedExistingNotFired) {
    await sb.from("jigit_driver_referrals").update({
      ...patch,
      status: "held",
      hold_reason: "already_in_park",
      approved_at: now.toISOString(),
    }).eq("id", row.id);
    const name = await inviteeName(sb, { ...row, invitee_driver_id: input.driverId });
    await notifyInviter(sb, row, "held", name, notify);
    return;
  }

  const pendingUnfire = input.workStatus === "fired";
  await sb.from("jigit_driver_referrals").update({
    ...patch,
    status: "approved",
    approved_at: now.toISOString(),
    expires_at: expiresAtIso(now),
    hold_reason: pendingUnfire ? "pending_unfire" : null,
  }).eq("id", row.id).in("status", ["applied", "approved"]);
  const name = await inviteeName(sb, { ...row, invitee_driver_id: input.driverId });
  await notifyInviter(sb, row, "approved", name, notify);
  await settleDriverReferralsForInvitee(
    sb,
    input.driverId,
    input.balance,
    input.workStatus,
    notify,
    credit,
    input.lookupLicense,
  );
}

async function applyDecision(
  sb: SupabaseClient,
  row: ReferralRow,
  action: ReturnType<typeof decideReferralSettle>,
  name: string,
  notify: Notify,
  credit: FleetCredit,
  flagOn: boolean,
): Promise<"paid" | "other"> {
  const now = new Date().toISOString();
  if (action.type === "noop" || action.type === "wait") return "other";
  if (action.type === "expire") {
    const { data } = await sb.from("jigit_driver_referrals").update({
      status: "expired",
      updated_at: now,
    }).eq("id", row.id).eq("status", "approved").select("id");
    if (data?.length) await notifyInviter(sb, row, "expired", name, notify);
    return "other";
  }
  if (action.type === "reject") {
    const { data } = await sb.from("jigit_driver_referrals").update({
      status: "rejected",
      reject_reason: action.reason,
      updated_at: now,
    }).eq("id", row.id).in("status", OPEN_FOR_SETTLE).select("id");
    if (data?.length) await notifyInviter(sb, row, "rejected", name, notify);
    return "other";
  }
  if (action.type === "hold") {
    const { data } = await sb.from("jigit_driver_referrals").update({
      status: "held",
      hold_reason: action.reason,
      updated_at: now,
    }).eq("id", row.id).in("status", OPEN_FOR_SETTLE).select("id");
    if (data?.length) await notifyInviter(sb, row, "held", name, notify);
    return "other";
  }
  if (action.type === "qualify") {
    await sb.from("jigit_driver_referrals").update({
      status: "qualified",
      qualified_at: row.qualified_at || now,
      hold_reason: null,
      updated_at: now,
    }).eq("id", row.id).in("status", ["approved", "failed"]);
    return "other";
  }

  if (!flagOn) {
    console.error("driver referral: pay blocked, flag off", row.id);
    return "other";
  }
  const description = fleetCreditDescription(name, row.id);
  if (description.indexOf(DRIVER_REFERRAL_FLEET_AMOUNT.slice(0, 4)) < 0) return "other";
  try {
    const fleet = await credit({
      driverId: row.inviter_driver_id,
      amount: DRIVER_REFERRAL_FLEET_AMOUNT,
      description,
      idempotencyKey: row.fleet_idempotency_key,
    });
    const { data } = await sb.from("jigit_driver_referrals").update({
      status: "paid",
      qualified_at: row.qualified_at || now,
      paid_at: now,
      fleet_tx_id: fleet.txId,
      hold_reason: null,
      updated_at: now,
    }).eq("id", row.id).in("status", ["approved", "qualified", "failed", "held"]).select("id");
    if (data?.length) {
      await notifyInviter(sb, row, "paid", name, notify);
      return "paid";
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/disabled|flag/i.test(msg)) {
      console.error("driver referral: fleet credit refused, flag off", row.id);
      return "other";
    }
    const fails = fleetFailureCount(row.hold_reason) + 1;
    const giveUp = fails >= 5;
    await sb.from("jigit_driver_referrals").update({
      status: giveUp ? "held" : "failed",
      hold_reason: giveUp ? "fleet_error" : `fleet:${fails}`,
      qualified_at: row.qualified_at || now,
      updated_at: now,
    }).eq("id", row.id).in("status", OPEN_FOR_SETTLE);
    console.error("driver referral fleet:", row.id, msg.slice(0, 300));
    if (giveUp) await notifyInviter(sb, row, "held", name, notify);
  }
  return "other";
}

export async function settleDriverReferralsForInvitee(
  sb: SupabaseClient,
  inviteeDriverId: string,
  balance: number,
  workStatus: string | null,
  notify: Notify,
  credit: FleetCredit,
  lookupLicense?: LicenseLookup,
): Promise<{ paid: number }> {
  const flagOn = await driverReferralPayoutsEnabled(sb);
  const { data, error } = await sb.from("jigit_driver_referrals")
    .select("*")
    .eq("invitee_driver_id", inviteeDriverId)
    .in("status", OPEN_FOR_SETTLE)
    .limit(10);
  if (error) {
    console.error("driver referral list:", error.message);
    return { paid: 0 };
  }
  let paid = 0;
  for (const raw of data || []) {
    const row = raw as ReferralRow;
    try {
      const result = await settleOne(sb, row, balance, workStatus, flagOn, notify, credit, lookupLicense);
      if (result === "paid") paid += 1;
    } catch (e) {
      console.error("driver referral settle one:", e);
    }
  }
  return { paid };
}

async function settleOne(
  sb: SupabaseClient,
  row: ReferralRow,
  balance: number,
  workStatus: string | null,
  flagOn: boolean,
  notify: Notify,
  credit: FleetCredit,
  lookupLicense?: LicenseLookup,
): Promise<"paid" | "other"> {
  const inviter = await loadDriverBrief(sb, row.inviter_driver_id);
  const inviteeLic = licenseKey(row.invitee_license);
  const inviterLics = inviteeLic
    ? await inviterLicenses(sb, row.inviter_driver_id, lookupLicense)
    : new Set<string>();
  const inviterPhone = phoneKey(inviter?.phone);
  const samePhone = !!(row.invitee_phone_key && inviterPhone && row.invitee_phone_key === inviterPhone);
  const self = !samePhone && (
    row.invitee_telegram_id === row.inviter_telegram_id ||
    row.invitee_driver_id === row.inviter_driver_id ||
    !!(inviteeLic && inviterLics.has(inviteeLic))
  );
  const duplicate = await occupying(sb, {
    telegramId: row.invitee_telegram_id,
    phone: row.invitee_phone_key,
    driverId: row.invitee_driver_id,
  }, row.id);
  const feeCharged = row.invitee_driver_id
    ? await feeMatchesApplication(sb, row.invitee_driver_id, row.application_id)
    : false;
  const action = decideReferralSettle({
    status: row.status,
    balance,
    inviteeFired: workStatus === "fired",
    pendingUnfire: row.hold_reason === "pending_unfire",
    inviterFired: !inviter || inviter.work_status === "fired",
    nowMs: Date.now(),
    expiresAtMs: row.expires_at ? Date.parse(row.expires_at) : null,
    paidThisMonth: await paidThisMonth(sb, row.inviter_driver_id),
    self,
    samePhone,
    duplicate,
    feeCharged,
    flagOn,
    fleetFailures: fleetFailureCount(row.hold_reason),
  });
  if (!flagOn && action.type === "pay") {
    console.error("driver referral: decide pay while flag off", row.id);
    return "other";
  }
  const name = await inviteeName(sb, row);
  return applyDecision(sb, row, action, name, notify, credit, flagOn);
}

export async function processDriverReferralCron(
  sb: SupabaseClient,
  hooks: {
    refresh: (driverId: string) => Promise<{ balance: number; workStatus: string | null } | null>;
    notify: Notify;
    credit: FleetCredit;
    lookupLicense?: LicenseLookup;
  },
): Promise<{
  checked: number;
  paid: number;
  flag_on: boolean;
}> {
  const flagOn = await driverReferralPayoutsEnabled(sb);
  const { data, error } = await sb.from("jigit_driver_referrals")
    .select("id, invitee_driver_id, status, expires_at")
    .in("status", OPEN_FOR_SETTLE)
    .order("expires_at", { ascending: true })
    .limit(40);
  if (error) throw new Error(error.message);
  const ids = [...new Set((data || []).map((row) => String(row.invitee_driver_id || "")).filter(Boolean))];
  let paid = 0;
  for (const driverId of ids) {
    const fresh = await hooks.refresh(driverId);
    if (!fresh) continue;
    const result = await settleDriverReferralsForInvitee(
      sb,
      driverId,
      fresh.balance,
      fresh.workStatus,
      hooks.notify,
      hooks.credit,
      hooks.lookupLicense,
    );
    paid += result.paid;
  }
  return { checked: ids.length, paid, flag_on: flagOn };
}

const PAGE = 5;

async function personLabel(sb: SupabaseClient, driverId: string | null, fallback: string): Promise<string> {
  if (!driverId) return fallback;
  const { data } = await sb.from("drivers")
    .select("last_name, first_name, phone")
    .eq("id", driverId)
    .maybeSingle();
  if (!data) return fallback;
  const name = [data.last_name, data.first_name].filter(Boolean).join(" ") || fallback;
  return data.phone ? `${name} · ${data.phone}` : name;
}

export async function staffDriverInvitesPage(
  sb: SupabaseClient,
  filter: "a" | "h",
  page: number,
): Promise<[string, Btn[][]]> {
  const from = Math.max(0, page) * PAGE;
  let q = sb.from("jigit_driver_referrals")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false });
  if (filter === "h") q = q.eq("status", "held");
  const { data, count, error } = await q.range(from, from + PAGE - 1);
  if (error) {
    return [`🎁 <b>Приглашения водителей</b>\n\n${esc(error.message)}`, [
      [btn("⬅️ Финансы", "SM|f")],
    ]];
  }
  const rows = (data || []) as ReferralRow[];
  const total = count ?? 0;
  const title = filter === "h" ? "на проверке" : "все";
  if (!rows.length) {
    const kb: Btn[][] = [];
    if (filter === "h") kb.push([btn("Все", "SDRV|a|0")]);
    else kb.push([btn("На проверке", "SDRV|h|0")]);
    kb.push([btn("⬅️ Финансы", "SM|f")]);
    return [`🎁 <b>Приглашения водителей</b> · ${title}\n\nПока пусто.`, kb];
  }
  const lines = [`🎁 <b>Приглашения водителей</b> · ${title} · стр. ${page + 1}`, ""];
  const kb: Btn[][] = [];
  for (const row of rows) {
    const inviter = await personLabel(sb, row.inviter_driver_id, "пригласивший");
    const invitee = await personLabel(sb, row.invitee_driver_id, await inviteeName(sb, row));
    const why = reasonLabel(row.hold_reason || row.reject_reason);
    lines.push(
      `• ${esc(inviter)} → ${esc(invitee)}`,
      `  ${esc(row.code_used)} · ${row.code_source === "link" ? "ссылка" : "вручную"} · ` +
        `${STATUS_LABEL[row.status] || row.status}` +
        (why ? ` · ${esc(why)}` : "") +
        ` · ${Number(row.amount) || DRIVER_REFERRAL_AMOUNT} ₽`,
    );
    kb.push([btn(`ℹ️ ${shortReferralId(row.id)} · ${(STATUS_LABEL[row.status] || row.status).slice(0, 18)}`, `SDRI|${row.id}`)]);
  }
  const nav: Btn[] = [];
  if (page > 0) nav.push(btn("⬅️", `SDRV|${filter}|${page - 1}`));
  if (from + PAGE < total) nav.push(btn("➡️", `SDRV|${filter}|${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([btn(filter === "h" ? "Все" : "На проверке", filter === "h" ? "SDRV|a|0" : "SDRV|h|0")]);
  kb.push([btn("⬅️ Финансы", "SM|f")]);
  return [lines.join("\n"), kb];
}

export async function staffDriverInviteCard(
  sb: SupabaseClient,
  referralId: string,
): Promise<[string, Btn[][]]> {
  const { data } = await sb.from("jigit_driver_referrals")
    .select("*")
    .eq("id", referralId)
    .maybeSingle();
  if (!data) return ["Приглашение не найдено.", [[btn("⬅️ К списку", "SDRV|a|0")]]];
  const row = data as ReferralRow;
  const flagOn = await driverReferralPayoutsEnabled(sb);
  const inviter = await personLabel(sb, row.inviter_driver_id, row.inviter_driver_id);
  const invitee = await personLabel(sb, row.invitee_driver_id, await inviteeName(sb, row));
  const when = row.paid_at || row.qualified_at || row.approved_at || row.created_at;
  const text = [
    "🎁 <b>Приглашение водителя</b>",
    `Статус: <b>${esc(STATUS_LABEL[row.status] || row.status)}</b>`,
    `Пригласил: ${esc(inviter)}`,
    `Приглашённый: ${esc(invitee)}`,
    `Код: <code>${esc(row.code_used)}</code> · ${row.code_source === "link" ? "ссылка" : "вручную"}`,
    `Сумма: <b>${Number(row.amount) || DRIVER_REFERRAL_AMOUNT} ₽</b>`,
    row.hold_reason ? `Причина: ${esc(reasonLabel(row.hold_reason))}` : "",
    row.reject_reason ? `Отказ: ${esc(reasonLabel(row.reject_reason))}` : "",
    `Дата: ${esc(when)}`,
    flagOn ? "Выплаты включены." : "Выплаты выключены. Начисление не уйдёт, пока программу не включат.",
  ].filter(Boolean).join("\n");
  const kb: Btn[][] = [];
  if (row.status === "held" || row.status === "failed") {
    kb.push([
      btn("✅ Начислить", `SDRP|${row.id}`),
      btn("❌ Отклонить", `SDRX|${row.id}`),
    ]);
  }
  kb.push([btn("⬅️ К списку", "SDRV|a|0")]);
  return [text, kb];
}

export async function staffDecideDriverInvite(
  sb: SupabaseClient,
  referralId: string,
  staffTelegramId: number,
  pay: boolean,
  notify: Notify,
  credit: FleetCredit,
): Promise<{ ok: boolean; text: string }> {
  const { data } = await sb.from("jigit_driver_referrals")
    .select("*")
    .eq("id", referralId)
    .maybeSingle();
  if (!data) return { ok: false, text: "Приглашение не найдено." };
  const row = data as ReferralRow;
  if (!["held", "failed"].includes(row.status)) {
    return { ok: false, text: "Эту запись уже разобрали." };
  }
  const name = await inviteeName(sb, row);
  if (!pay) {
    await sb.from("jigit_driver_referrals").update({
      status: "rejected",
      reject_reason: "staff_rejected",
      decided_by_telegram_id: staffTelegramId,
      updated_at: new Date().toISOString(),
    }).eq("id", row.id).in("status", ["held", "failed"]);
    await notifyInviter(sb, row, "rejected", name, notify);
    return { ok: true, text: "Отклонено. Пригласившему отправлено нейтральное сообщение." };
  }
  const flagOn = await driverReferralPayoutsEnabled(sb);
  if (!flagOn) {
    return {
      ok: false,
      text: "Выплаты приглашений выключены. Начисление не отправлено.",
    };
  }
  if (
    row.invitee_telegram_id === row.inviter_telegram_id ||
    (row.invitee_driver_id && row.invitee_driver_id === row.inviter_driver_id)
  ) {
    return { ok: false, text: "Это приглашение себе. Начисление не отправлено." };
  }
  const opened: ReferralRow = {
    ...row,
    status: "qualified",
    qualified_at: row.qualified_at || new Date().toISOString(),
  };
  const result = await applyDecision(
    sb,
    opened,
    { type: "pay" },
    name,
    notify,
    credit,
    true,
  );
  if (result !== "paid") {
    return { ok: false, text: "Fleet не принял начисление. Запись осталась в списке, повтор идёт тем же ключом." };
  }
  await sb.from("jigit_driver_referrals").update({
    decided_by_telegram_id: staffTelegramId,
  }).eq("id", row.id);
  return { ok: true, text: "1000 ₽ отправлены на баланс пригласившего." };
}
