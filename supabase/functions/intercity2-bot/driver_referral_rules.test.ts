import { assertEquals } from "jsr:@std/assert@1";
import {
  decideReferralSettle,
  driverReferralIdempotencyKey,
  fleetCreditDescription,
  INVITE_ALPHABET,
  isWellFormedInviteCode,
  licenseKey,
  moscowMonthStartIso,
  normalizeInviteCode,
  phoneKey,
  randomInviteCode,
  referralFlagOn,
  type ReferralSettleInput,
} from "./driver_referral_rules.ts";

const base = (over: Partial<ReferralSettleInput> = {}): ReferralSettleInput => ({
  status: "approved",
  balance: 10,
  inviteeFired: false,
  pendingUnfire: false,
  inviterFired: false,
  nowMs: Date.parse("2026-12-20T12:00:00Z"),
  expiresAtMs: Date.parse("2027-01-15T12:00:00Z"),
  paidThisMonth: 0,
  self: false,
  samePhone: false,
  duplicate: false,
  feeCharged: true,
  flagOn: false,
  fleetFailures: 0,
  ...over,
});

Deno.test("idempotency key is dref + id, at most 32 chars", () => {
  const id = "123e4567-e89b-12d3-a456-426614174000";
  const key = driverReferralIdempotencyKey(id);
  assertEquals(key.length, 32);
  assertEquals(key.startsWith("dref"), true);
  assertEquals(key, driverReferralIdempotencyKey(id));
  assertEquals(/[^a-zA-Z0-9]/.test(key), false);
  const other = driverReferralIdempotencyKey("ffffffff-ffff-ffff-ffff-ffffffffffff");
  assertEquals(other === key, false);
});

Deno.test("flag stays off unless explicitly on", () => {
  for (const v of [null, undefined, "", "0", "false", "off", "no", " FALSE "]) {
    assertEquals(referralFlagOn(v), false);
  }
  for (const v of ["1", "true", "on", "yes", " TRUE "]) {
    assertEquals(referralFlagOn(v), true);
  }
});

Deno.test("code alphabet skips lookalikes", () => {
  assertEquals(INVITE_ALPHABET.includes("0"), false);
  assertEquals(INVITE_ALPHABET.includes("O"), false);
  assertEquals(INVITE_ALPHABET.includes("1"), false);
  assertEquals(INVITE_ALPHABET.includes("I"), false);
  const code = randomInviteCode(new Uint8Array([0, 1, 15, 30, 31, 255]));
  assertEquals(code.length, 6);
  assertEquals(isWellFormedInviteCode(code), true);
  assertEquals(normalizeInviteCode(" k7 m2qp "), "K7M2QP");
  assertEquals(isWellFormedInviteCode("K7M2QP"), true);
  assertEquals(isWellFormedInviteCode("masha"), false);
  assertEquals(isWellFormedInviteCode("O0I1AB"), false);
});

Deno.test("phone last 10 and license key", () => {
  assertEquals(phoneKey("+7 (962) 704-98-91"), "9627049891");
  assertEquals(phoneKey("89627049891"), "9627049891");
  assertEquals(phoneKey("123"), null);
  assertEquals(licenseKey(" ab-12 34 "), "AB1234");
  assertEquals(licenseKey("12"), null);
});

Deno.test("Moscow month starts at midnight MSK", () => {
  const iso = moscowMonthStartIso(new Date("2026-12-15T12:00:00Z"));
  assertEquals(iso, "2026-11-30T21:00:00.000Z");
});

Deno.test("fleet comment names the invitee and a short id", () => {
  const text = fleetCreditDescription("Иванов Иван", "123e4567-e89b-12d3-a456-426614174000");
  assertEquals(text.includes("1000"), true);
  assertEquals(text.includes("Иванов Иван"), true);
  assertEquals(text.includes("123e4567"), true);
  assertEquals(text.startsWith("Реферальный бонус 1000"), true);
});

Deno.test("flag off qualifies and does not pay", () => {
  assertEquals(decideReferralSettle(base({ flagOn: false })).type, "qualify");
  assertEquals(decideReferralSettle(base({ flagOn: true })).type, "pay");
});

Deno.test("negative balance waits, then expires", () => {
  assertEquals(decideReferralSettle(base({ balance: -100, flagOn: true })).type, "wait");
  assertEquals(
    decideReferralSettle(base({
      balance: -1,
      flagOn: true,
      nowMs: Date.parse("2027-02-01T00:00:00Z"),
    })).type,
    "expire",
  );
});

Deno.test("late balance after 30 days expires", () => {
  assertEquals(
    decideReferralSettle(base({
      balance: 50,
      flagOn: true,
      nowMs: Date.parse("2027-02-01T00:00:00Z"),
    })).type,
    "expire",
  );
});

Deno.test("qualified still pays after the window if the flag is on", () => {
  assertEquals(
    decideReferralSettle(base({
      status: "qualified",
      balance: -20,
      flagOn: true,
      nowMs: Date.parse("2027-03-01T00:00:00Z"),
    })).type,
    "pay",
  );
  assertEquals(
    decideReferralSettle(base({
      status: "qualified",
      flagOn: false,
      nowMs: Date.parse("2027-03-01T00:00:00Z"),
    })).type,
    "wait",
  );
});

Deno.test("month limit, fired inviter, self, duplicate, missing fee", () => {
  assertEquals(decideReferralSettle(base({ flagOn: true, paidThisMonth: 100 })), {
    type: "hold",
    reason: "month_limit",
  });
  assertEquals(decideReferralSettle(base({ flagOn: true, paidThisMonth: 99 })).type, "pay");
  assertEquals(decideReferralSettle(base({ flagOn: true, inviterFired: true })), {
    type: "hold",
    reason: "inviter_fired",
  });
  assertEquals(decideReferralSettle(base({ self: true })), { type: "reject", reason: "self" });
  assertEquals(decideReferralSettle(base({ samePhone: true })), {
    type: "reject",
    reason: "same_phone",
  });
  assertEquals(decideReferralSettle(base({ duplicate: true })), {
    type: "reject",
    reason: "already_rewarded",
  });
  assertEquals(decideReferralSettle(base({ feeCharged: false, flagOn: true })).type, "wait");
});

Deno.test("invitee fired rejects, former driver still fired waits inside 30 days", () => {
  assertEquals(decideReferralSettle(base({ inviteeFired: true, flagOn: true })), {
    type: "reject",
    reason: "invitee_fired",
  });
  assertEquals(
    decideReferralSettle(base({
      inviteeFired: true,
      pendingUnfire: true,
      balance: -10,
      flagOn: true,
    })).type,
    "wait",
  );
  assertEquals(
    decideReferralSettle(base({
      inviteeFired: true,
      pendingUnfire: true,
      flagOn: true,
      nowMs: Date.parse("2027-02-01T00:00:00Z"),
    })),
    { type: "reject", reason: "invitee_fired" },
  );
});

Deno.test("held and paid are left alone", () => {
  assertEquals(decideReferralSettle(base({ status: "held", flagOn: true })).type, "noop");
  assertEquals(decideReferralSettle(base({ status: "paid", flagOn: true })).type, "noop");
});

Deno.test("repeated fleet errors become held", () => {
  assertEquals(
    decideReferralSettle(base({ status: "failed", flagOn: true, fleetFailures: 5 })),
    { type: "hold", reason: "fleet_error" },
  );
  assertEquals(
    decideReferralSettle(base({ status: "failed", flagOn: true, fleetFailures: 1 })).type,
    "pay",
  );
});
