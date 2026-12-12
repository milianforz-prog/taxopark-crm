/**
 * Жёсткий бан VPN при 2-м IP: subscription gateway + окно уникальных IP.
 * Hiddify v14 не отдаёт devices/max_ips — IP берём с refresh подписки (клиент → Edge).
 */

const enc = new TextEncoder();

export type IpGuardConfig = {
  enabled: boolean;
  maxIps: number;
  windowMinutes: number;
  /** HMAC secret for ?t= on vpn_sub links */
  secret: string;
  /** Rotate UUID in panel on ban (kills shared configs). Default true. */
  rotateOnBan: boolean;
};

function truthy(raw: string | undefined, defaultOn: boolean): boolean {
  if (raw == null || raw === "") return defaultOn;
  const v = raw.trim().toLowerCase();
  if (["0", "false", "no", "off"].includes(v)) return false;
  if (["1", "true", "yes", "on"].includes(v)) return true;
  return defaultOn;
}

function optInt(name: string, fallback: number): number {
  const raw = Deno.env.get(name);
  if (raw == null || raw === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** Читает конфиг IP-guard из env (секреты не логировать). */
export function loadIpGuardConfig(): IpGuardConfig {
  const secret =
    (Deno.env.get("VPN_IP_GUARD_SECRET") || "").trim() ||
    (Deno.env.get("INTERCITY2_BILLING_SECRET") || "").trim();
  return {
    // Вкл. по умолчанию, если есть секрет (иначе ссылки не подписать).
    enabled: truthy(Deno.env.get("VPN_IP_GUARD"), Boolean(secret)),
    maxIps: optInt("VPN_IP_MAX", 1),
    windowMinutes: optInt("VPN_IP_WINDOW_MINUTES", 24 * 60),
    secret,
    rotateOnBan: truthy(Deno.env.get("VPN_IP_ROTATE_ON_BAN"), true),
  };
}

export async function hmacToken(secret: string, providerUserId: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(providerUserId));
  const bytes = new Uint8Array(sig);
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex.slice(0, 24);
}

export async function verifySubToken(
  secret: string,
  providerUserId: string,
  token: string,
): Promise<boolean> {
  if (!secret || !providerUserId || !token) return false;
  const expected = await hmacToken(secret, providerUserId);
  if (expected.length !== token.length) return false;
  let ok = 0;
  for (let i = 0; i < expected.length; i++) {
    ok |= expected.charCodeAt(i) ^ token.charCodeAt(i);
  }
  return ok === 0;
}

/** Client IP from Edge / Cloudflare / proxy headers. */
export function clientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf && cf.trim()) return cf.trim().split(",")[0]!.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff && xff.trim()) return xff.trim().split(",")[0]!.trim();
  const real = req.headers.get("x-real-ip");
  if (real && real.trim()) return real.trim();
  return "0.0.0.0";
}

export function windowStartIso(windowMinutes: number, now = new Date()): string {
  return new Date(now.getTime() - windowMinutes * 60_000).toISOString();
}

/**
 * Gateway subscription URL for drivers (INCY imports this).
 * Fragment = brand title; query holds uuid + HMAC.
 */
export function buildGuardedSubUrl(
  fnBase: string,
  providerUserId: string,
  token: string,
  brand: string,
): string {
  const base = fnBase.replace(/\/+$/, "");
  const u = new URL(`${base}`);
  u.searchParams.set("task", "vpn_sub");
  u.searchParams.set("u", providerUserId);
  u.searchParams.set("t", token);
  if (brand) u.hash = brand;
  return u.toString();
}

/** Base URL of this Edge Function (no query). */
export function functionPublicBase(reqUrl?: string): string {
  const fromEnv = (Deno.env.get("INTERCITY2_BOT_FN_URL") || "").trim().replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  const supabase = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  if (supabase) return `${supabase}/functions/v1/intercity2-bot`;
  if (reqUrl) {
    try {
      const u = new URL(reqUrl);
      u.search = "";
      u.hash = "";
      return u.toString().replace(/\/+$/, "");
    } catch { /* ignore */ }
  }
  return "";
}

/** Extract IPs from Hiddify Admin GET payload if present (usually empty on v14). */
export function extractPanelIps(panel: Record<string, unknown> | null | undefined): string[] {
  if (!panel) return [];
  const out = new Set<string>();
  const push = (v: unknown) => {
    if (typeof v === "string" && v.trim()) {
      for (const part of v.split(/[\s,;]+/)) {
        const p = part.trim();
        if (p && p !== "[]") out.add(p);
      }
    } else if (Array.isArray(v)) {
      for (const item of v) push(item);
    }
  };
  for (const key of [
    "devices",
    "ips",
    "connected_devices",
    "last_ip",
    "last_ips",
    "ip_list",
    "online_ips",
  ]) {
    push(panel[key]);
  }
  return [...out];
}
