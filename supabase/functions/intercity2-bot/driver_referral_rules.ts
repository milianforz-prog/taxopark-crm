/** Чистые правила рефералки водитель → водитель. Без БД и без Fleet. */ export const DRIVER_REFERRAL_AMOUNT = 1000;
export const DRIVER_REFERRAL_FLEET_AMOUNT = "1000.00";
export const DRIVER_REFERRAL_MONTH_LIMIT = 100;
export const DRIVER_REFERRAL_EXPIRE_DAYS = 30;
export const DRIVER_REFERRAL_FLAG = "intercity2_driver_referral_enabled";
export const INVITE_CODE_ATTEMPTS = 5;
/** Без 0, O, 1, I — похожие знаки не используем. */ export const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const OCCUPYING = new Set([
  "applied",
  "approved",
  "qualified",
  "held",
  "paid",
  "failed"
]);
export function referralFlagOn(value) {
  const v = String(value ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "on" || v === "yes";
}
export function phoneKey(raw) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.slice(-10);
}
export function licenseKey(raw) {
  const s = String(raw ?? "").replace(/[\s-]/g, "").toUpperCase();
  return s.length >= 5 ? s : null;
}
export function normalizeInviteCode(raw) {
  return String(raw ?? "").replace(/\s+/g, "").toUpperCase();
}
export function isWellFormedInviteCode(code) {
  return new RegExp(`^[${INVITE_ALPHABET}]{6}$`).test(code);
}
export function randomInviteCode(bytes) {
  let out = "";
  for (const b of bytes)out += INVITE_ALPHABET[b % INVITE_ALPHABET.length];
  return out;
}
/** `dref` + id без дефисов, не длиннее 32 символов. */ export function driverReferralIdempotencyKey(referralId) {
  const hex = String(referralId || "").replace(/-/g, "");
  return `dref${hex}`.replace(/[^a-zA-Z0-9]/g, "").slice(0, 32);
}
export function shortReferralId(referralId) {
  return String(referralId || "").replace(/-/g, "").slice(0, 8);
}
export function fleetCreditDescription(inviteeName, referralId) {
  const name = String(inviteeName || "водитель").replace(/\s+/g, " ").trim().slice(0, 80);
  return `Реферальный бонус 1000 ₽ за приглашённого водителя ${name}, приглашение ${shortReferralId(referralId)}`;
}
export function expiresAtIso(approvedAt) {
  return new Date(approvedAt.getTime() + DRIVER_REFERRAL_EXPIRE_DAYS * 24 * 60 * 60 * 1000).toISOString();
}
/** Начало текущего календарного месяца в Europe/Moscow, как ISO UTC. */ export function moscowMonthStartIso(now = new Date()) {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
  const [y, m] = ymd.split("-").map((x)=>Number(x));
  return new Date(Date.UTC(y, m - 1, 1, -3, 0, 0, 0)).toISOString();
}
export function occupyingStatus(status) {
  return OCCUPYING.has(status);
}
export function fleetFailureCount(holdReason) {
  const m = String(holdReason || "").match(/^fleet:(\d+)$/);
  return m ? Number(m[1]) : 0;
}
function pastExpiry(input) {
  return input.expiresAtMs != null && input.nowMs > input.expiresAtMs;
}
function payOrHold(input) {
  if (input.inviterFired) return {
    type: "hold",
    reason: "inviter_fired"
  };
  if (input.paidThisMonth >= DRIVER_REFERRAL_MONTH_LIMIT) {
    return {
      type: "hold",
      reason: "month_limit"
    };
  }
  if (!input.flagOn) {
    return input.status === "qualified" ? {
      type: "wait"
    } : {
      type: "qualify"
    };
  }
  if (input.fleetFailures >= 5) return {
    type: "hold",
    reason: "fleet_error"
  };
  return {
    type: "pay"
  };
}
/**
 * Что делать с приглашением. `pay` — единственное действие, после которого
 * можно звать Fleet, и только если flagOn уже true.
 */ export function decideReferralSettle(input) {
  if (input.status === "paid" || input.status === "rejected" || input.status === "expired" || input.status === "held") {
    return {
      type: "noop"
    };
  }
  if (input.status !== "approved" && input.status !== "qualified" && input.status !== "failed") {
    return {
      type: "noop"
    };
  }
  if (input.self) return {
    type: "reject",
    reason: "self"
  };
  if (input.samePhone) return {
    type: "reject",
    reason: "same_phone"
  };
  if (input.duplicate) return {
    type: "reject",
    reason: "already_rewarded"
  };
  if (!input.feeCharged) return {
    type: "wait"
  };
  if (input.inviteeFired) {
    if (input.pendingUnfire && !pastExpiry(input) && input.status !== "qualified") {
      return {
        type: "wait"
      };
    }
    return {
      type: "reject",
      reason: "invitee_fired"
    };
  }
  if (input.status === "qualified" || input.status === "failed") {
    return payOrHold(input);
  }
  if (!(input.balance >= 0)) {
    return pastExpiry(input) ? {
      type: "expire"
    } : {
      type: "wait"
    };
  }
  if (pastExpiry(input)) return {
    type: "expire"
  };
  return payOrHold(input);
}
