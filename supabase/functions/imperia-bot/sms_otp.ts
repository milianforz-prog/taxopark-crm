/** SMS.ru OTP: 4-digit codes, hashed at rest, rate-limited. */
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { t } from "./i18n/index.ts";
import { phoneKey, toFleetPhone } from "./park_add.ts";

export type OtpPurpose = "new_yandex" | "exist_yandex";

const CODE_TTL_MS = 10 * 60_000;
const RESEND_COOLDOWN_MS = 60_000;
const MAX_SENDS_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

function apiId(): string | null {
  const v = Deno.env.get("SMS_RU_API_ID")?.trim();
  return v || null;
}

function pepper(): string {
  return (
    Deno.env.get("SMS_OTP_PEPPER")?.trim() ||
    Deno.env.get("SMS_RU_API_ID")?.trim() ||
    "imperia-otp-dev"
  );
}

function senderFrom(): string | null {
  const v = Deno.env.get("SMS_RU_FROM")?.trim();
  return v || null;
}

function testMode(): boolean {
  return Deno.env.get("SMS_RU_TEST") === "1";
}

export function normalizePhone(raw: string): string | null {
  return toFleetPhone(raw);
}

export function smsConfigured(): boolean {
  return !!apiId();
}

/** Temporary kill-switch: SMS_AUTH_DISABLED=1|true|yes|on — skip OTP gate (login → cabinet without SMS). */
export function smsAuthDisabled(): boolean {
  const raw = (Deno.env.get("SMS_AUTH_DISABLED") || "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

/** 4 digits, cryptographically random. */
export function generateOtpCode(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(buf[0] % 10000).padStart(4, "0");
}

export async function hashOtpCode(phone: string, code: string): Promise<string> {
  const key = phoneKey(phone);
  const material = `${pepper()}|${key}|${code}`;
  const data = new TextEncoder().encode(material);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashesEqual(a: string, b: string): Promise<boolean> {
  if (a.length !== b.length) return false;
  const enc = new TextEncoder();
  const aa = enc.encode(a);
  const bb = enc.encode(b);
  // constant-time-ish compare
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}

type SmsSendResult = { ok: true; smsId?: string } | { ok: false; error: string };

/** SMS.ru: POST https://sms.ru/sms/send — api_id + to + msg + json=1 */
export async function sendSmsRu(toPhone: string, message: string): Promise<SmsSendResult> {
  const id = apiId();
  if (!id) return { ok: false, error: "SMS_RU_API_ID не задан в secrets Edge Function" };

  const digits = phoneKey(toPhone);
  if (digits.length !== 10) return { ok: false, error: "Нужен российский номер (+7…)" };
  const to = `7${digits}`;

  const body = new URLSearchParams();
  body.set("api_id", id);
  body.set("to", to);
  body.set("msg", message);
  body.set("json", "1");
  if (testMode()) body.set("test", "1");
  const from = senderFrom();
  if (from) body.set("from", from);

  let res: Response;
  try {
    res = await fetch("https://sms.ru/sms/send", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
  } catch (e) {
    console.error("sms.ru network:", e);
    return { ok: false, error: "Сеть SMS.ru недоступна" };
  }

  const raw = await res.text();
  let data: {
    status?: string;
    status_code?: number;
    status_text?: string;
    sms?: Record<string, { status?: string; status_code?: number; status_text?: string; sms_id?: string }>;
  };
  try {
    data = JSON.parse(raw);
  } catch {
    console.error("sms.ru non-json:", raw.slice(0, 200));
    return { ok: false, error: "Некорректный ответ SMS.ru" };
  }

  if (data.status !== "OK" || data.status_code !== 100) {
    console.error("sms.ru auth/global:", data.status_code, data.status_text);
    return { ok: false, error: data.status_text || `SMS.ru ошибка ${data.status_code}` };
  }

  const per = data.sms?.[to] || data.sms?.[Object.keys(data.sms || {})[0]];
  if (!per || per.status !== "OK") {
    console.error("sms.ru per-number:", per);
    return { ok: false, error: per?.status_text || `SMS.ru код ${per?.status_code ?? "?"}` };
  }
  return { ok: true, smsId: per.sms_id };
}

export type IssueOtpResult =
  | { ok: true; otpId: string; phone: string; resent: boolean; cooldownSec?: number }
  | { ok: false; error: string; cooldownSec?: number };

export async function issueOtp(
  sb: SupabaseClient,
  telegramId: number,
  rawPhone: string,
  purpose: OtpPurpose,
): Promise<IssueOtpResult> {
  const phone = normalizePhone(rawPhone);
  if (!phone) return { ok: false, error: t("Не понял номер. Пример: <code>+79991234567</code>") };
  if (!smsConfigured()) {
    return { ok: false, error: t("SMS-авторизация не настроена (нет SMS_RU_API_ID). Обратитесь к администратору.") };
  }

  const key = phoneKey(phone);
  const hourAgo = new Date(Date.now() - 60 * 60_000).toISOString();

  const { count: hourCount } = await sb
    .from("imperia_sms_otp")
    .select("id", { count: "exact", head: true })
    .eq("telegram_id", telegramId)
    .gte("created_at", hourAgo);

  if ((hourCount ?? 0) >= MAX_SENDS_PER_HOUR) {
    return { ok: false, error: t("Слишком много SMS за час. Попробуйте позже.") };
  }

  const { data: recent } = await sb
    .from("imperia_sms_otp")
    .select("id, last_sent_at, consumed_at")
    .eq("telegram_id", telegramId)
    .eq("purpose", purpose)
    .eq("phone_key", key)
    .is("consumed_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (recent?.last_sent_at) {
    const elapsed = Date.now() - new Date(recent.last_sent_at).getTime();
    if (elapsed < RESEND_COOLDOWN_MS) {
      const wait = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
      return {
        ok: false,
        error: t("Подождите {0} сек. перед повторной отправкой кода.", wait),
        cooldownSec: wait,
      };
    }
  }

  const code = generateOtpCode();
  const codeHash = await hashOtpCode(phone, code);
  const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();
  const now = new Date().toISOString();

  // invalidate previous active codes for this tg+purpose
  await sb
    .from("imperia_sms_otp")
    .update({ consumed_at: now })
    .eq("telegram_id", telegramId)
    .eq("purpose", purpose)
    .is("consumed_at", null);

  const { data: row, error } = await sb
    .from("imperia_sms_otp")
    .insert({
      telegram_id: telegramId,
      phone,
      phone_key: key,
      purpose,
      code_hash: codeHash,
      attempts: 0,
      max_attempts: MAX_ATTEMPTS,
      expires_at: expiresAt,
      last_sent_at: now,
    })
    .select("id")
    .single();

  if (error || !row) {
    console.error("imperia_sms_otp insert:", error);
    return { ok: false, error: t("Не удалось сохранить код. Попробуйте ещё раз.") };
  }

  const msg = t("Империя: код {0}", code);
  const sent = await sendSmsRu(phone, msg);
  if (!sent.ok) {
    console.error("imperia sms send:", sent.error);
    await sb.from("imperia_sms_otp").update({ consumed_at: now }).eq("id", row.id);
    return { ok: false, error: t("Не отправили SMS. Попробуйте ещё раз или обратитесь к диспетчеру.") };
  }

  return { ok: true, otpId: row.id as string, phone, resent: !!recent };
}

export type VerifyOtpResult =
  | { ok: true; phone: string }
  | { ok: false; error: string; locked?: boolean };

export async function verifyOtp(
  sb: SupabaseClient,
  telegramId: number,
  purpose: OtpPurpose,
  rawCode: string,
): Promise<VerifyOtpResult> {
  const code = String(rawCode || "").replace(/\D/g, "");
  if (!/^\d{4}$/.test(code)) {
    return { ok: false, error: t("Введите <b>4 цифры</b> из SMS.") };
  }

  const { data: row } = await sb
    .from("imperia_sms_otp")
    .select("id, phone, code_hash, attempts, max_attempts, expires_at, consumed_at")
    .eq("telegram_id", telegramId)
    .eq("purpose", purpose)
    .is("consumed_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!row) {
    return { ok: false, error: t("Нет активного кода. Запросите SMS заново.") };
  }

  if (new Date(row.expires_at).getTime() < Date.now()) {
    await sb.from("imperia_sms_otp").update({ consumed_at: new Date().toISOString() }).eq("id", row.id);
    return { ok: false, error: t("Код истёк. Запросите новый.") };
  }

  if (row.attempts >= row.max_attempts) {
    await sb.from("imperia_sms_otp").update({ consumed_at: new Date().toISOString() }).eq("id", row.id);
    return { ok: false, error: t("Слишком много попыток. Запросите новый код."), locked: true };
  }

  const expected = String(row.code_hash);
  const got = await hashOtpCode(String(row.phone), code);
  const match = await hashesEqual(expected, got);

  if (!match) {
    const attempts = Number(row.attempts) + 1;
    await sb.from("imperia_sms_otp").update({ attempts }).eq("id", row.id);
    const left = Math.max(0, Number(row.max_attempts) - attempts);
    if (left <= 0) {
      await sb.from("imperia_sms_otp").update({ consumed_at: new Date().toISOString() }).eq("id", row.id);
      return { ok: false, error: t("Неверный код. Попытки закончились — запросите новый."), locked: true };
    }
    return { ok: false, error: t("Неверный код. Осталось попыток: <b>{0}</b>.", left) };
  }

  await sb.from("imperia_sms_otp").update({
    consumed_at: new Date().toISOString(),
    attempts: Number(row.attempts) + 1,
  }).eq("id", row.id);

  return { ok: true, phone: String(row.phone) };
}
