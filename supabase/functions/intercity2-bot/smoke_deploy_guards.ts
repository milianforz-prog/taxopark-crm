/**
 * Pre-deploy regression guards for intercity2-bot (MAIN).
 *
 * Run before every `supabase functions deploy intercity2-bot … --use-api`:
 *   deno run --allow-read supabase/functions/intercity2-bot/smoke_deploy_guards.ts
 *
 * Fails closed if:
 * - owner park-wide referrals (TP-80) markers missing
 * - Fleet address-on-create / approve fallbacks (TP-93) markers missing
 * - dispatcher messaging (TP-94) / agent inbox (TP-102) markers missing
 *
 * History: v93 (Solaris) and v95 (address PR) overwrote tip without parkWide →
 * owner «Рефералка» again showed «Код не выдан / Пока пусто».
 */

const ROOT = new URL(".", import.meta.url).pathname;

async function read(rel: string): Promise<string> {
  return await Deno.readTextFile(`${ROOT}${rel}`);
}

function mustInclude(file: string, haystack: string, needles: string[]) {
  const missing = needles.filter((n) => !haystack.includes(n));
  if (missing.length) {
    throw new Error(`${file}: missing required markers:\n- ${missing.join("\n- ")}`);
  }
}

function mustNotMatch(file: string, haystack: string, patterns: RegExp[], label: string) {
  for (const re of patterns) {
    if (re.test(haystack)) {
      throw new Error(`${file}: forbidden regression pattern (${label}): ${re}`);
    }
  }
}

const staff = await read("staff.ts");
const parkAdd = await read("park_add.ts");
const index = await read("index.ts");
const messages = await read("messages.ts");

// --- TP-80: owner without referral_code → park-wide ---
mustInclude("staff.ts", staff, [
  "ownerUsesParkWideReferrals",
  "parkWide",
  "Рефералка парка",
  "Сотрудники с кодом",
  "HARD RULE (TP-80)",
]);

// Personal empty UX must not be the only path for owners: helper + parkWide branch required.
if (!/export function ownerUsesParkWideReferrals\(/.test(staff)) {
  throw new Error("staff.ts: ownerUsesParkWideReferrals must be exported");
}
if (!/const parkWide = ownerUsesParkWideReferrals\(/.test(staff)) {
  throw new Error("staff.ts: staffReferralPage must gate on ownerUsesParkWideReferrals");
}

// --- TP-93: address on Fleet create + approve fallbacks ---
mustInclude("park_add.ts", parkAdd, [
  "missing_required_field_address",
  "contact_info: { phone, address }",
]);
mustInclude("index.ts", index, [
  "missing_required_field_address",
  "taxpayer_unregistred",
  "duplicate_driver_license",
  "BTN_DISPATCH",
  "staff_msg_compose",
  "dispatch_compose",
  "beginDriverDispatchCompose",
  "acceptDriverDispatchPhoto",
  "acceptStaffComposePhoto",
  "sendDispatchMediaToChat",
  "SMP|",
  "dispatch_inbox",
  "dispatch_reply",
  "processDispatchReply",
  "notifyAgentWebhook",
  "sendDispatchFirstAck",
  "dispatch_stale_ack",
  "notifyStaffDispatcherReply",
  "staffDriverThreadCard",
  "SMT|",
  "classifyDriverRequest",
  "SAPC|",
  "SAPR|",
  "executeApprovedShiftOff",
  "notifyApprovalConfirmedWebhook",
  "shouldDeferAgentWake",
  "shouldWakeAgentAfterConfirm",
  "textClaimsPrematureOps",
  "APPROVAL_PENDING_SAFE_REPLY",
  "rewritten_for_approval_gate",
  "driver_telegram_id mismatch",
  "DAY6_FREE_CLAIM_REPLY",
  "driverClaimsFreeSixthDay",
  "rewritten_for_day6_reply",
]);

mustInclude("messages.ts", messages, [
  "telegram_file_id",
  "dispatchPhotoBody",
  "i2_messages",
  "staffMessagesPage",
  "staffDriverThreadCard",
  "staffOutboundNotifyText",
  "Сообщение от диспетчера",
  "threadKeyForDriverTg",
  "listUnansweredInbox",
  "notifyAgentWebhook",
  "markThreadAnswered",
  "DISPATCH_FIRST_ACK_TEXT",
  "loadDispatchAutoAckConfig",
  "listStaleUnansweredNeedingAck",
  "reply_required",
  "approval_required",
  "execute_allowed",
  "DAY6_FREE_CLAIM_REPLY",
  "driverClaimsFreeSixthDay",
  "Вы включили смену раньше 00:00, оставшееся время вам идет на последний день, это и имеется ввиду бесплатный день, не сутки.",
]);

const approvals = await read("approvals.ts");
mustInclude("approvals.ts", approvals, [
  "classifyDriverRequest",
  "i2_staff_approvals",
  "staffApprovalsPage",
  "APPROVAL_REJECT_DRIVER_TEXT",
  "APPROVAL_PENDING_SAFE_REPLY",
  "staff_approval_confirmed",
  "approval_required",
  "shouldDeferAgentWake",
  "shouldWakeAgentAfterConfirm",
  "textClaimsPrematureOps",
  "кафрот",
  "amountWithCharge",
  "comfortLike",
  "isCashPaymentRequest",
  "cashLike",
  "наличн",
  "APPROVAL_CONFIRM_CASHLESS_TEXT",
  "isChargeDifferenceRequest",
  "chargeDiffLike",
  "абират",
]);

// TP-120: typo / «снимает 2500» must classify as pricing (else Automation wakes, no ⏳).
{
  const classifySrc = approvals.slice(
    approvals.indexOf("export function classifyDriverRequest"),
    approvals.indexOf("export function shouldDeferAgentWake"),
  );
  for (const needle of ["кафрот", "снима(ет", "2500", "amountWithCharge", "comfortLike", "cashLike", "isCashPaymentRequest", "chargeDiffLike", "isChargeDifferenceRequest"] as const) {
    if (!classifySrc.includes(needle)) {
      throw new Error(`approvals.ts classifyDriverRequest missing ${needle} (TP-120/TP-136 gate)`);
    }
  }
}

// Charge-difference asks such as «Можна абират 500» must stay inside the pricing gate.
if (!/export function isChargeDifferenceRequest\(/.test(approvals)) {
  throw new Error("approvals.ts missing isChargeDifferenceRequest");
}
if (!approvals.includes("абират")) {
  throw new Error("approvals.ts missing typo gate абират for charge-difference requests");
}

// TP-136: cash/payment-method must gate + durable restore after shift −8000.
mustInclude("park_add.ts", await read("park_add.ts"), [
  "CASHLESS_BALANCE_LIMIT",
  "CASHLESS_DRIVERS_SETTING_KEY",
  "ensureCashlessBalanceLimit",
  "restoreCashlessBalanceLimitIfNeeded",
  "markCashlessDriver",
  "isCashlessDriver",
  "i2_cashless_driver_ids",
  "i2_set_cashless_driver_ids",
]);
if (!/restoreCashlessBalanceLimitIfNeeded/.test(index)) {
  throw new Error("index.ts missing restoreCashlessBalanceLimitIfNeeded after shift ops (TP-136)");
}
if (!/executeApprovedCashless/.test(index)) {
  throw new Error("index.ts missing executeApprovedCashless on staff Confirm (TP-136)");
}
if (!/isCashPaymentRequest\(bodyForKind\)/.test(index) && !/isCashPaymentRequest\(/.test(index)) {
  throw new Error("index.ts must call isCashPaymentRequest on SAPC Confirm (TP-136)");
}

// TP-120: defer Automation by kinds even when insertApproval fails.
if (!/const deferAgent = shouldDeferAgentWake\(kinds\)/.test(index)) {
  throw new Error(
    "index.ts: deferAgent must use shouldDeferAgentWake(kinds) (not only approval row)",
  );
}

if (!staff.includes("Отправить сообщение")) {
  throw new Error("staff.ts missing application message button");
}
if (!staff.includes("SMT|")) {
  throw new Error("staff.ts missing driver thread button SMT|");
}
if (!staff.includes("SAP|0")) {
  throw new Error("staff.ts missing approvals queue SAP|0");
}
if (!staff.includes("approvals_pending")) {
  throw new Error("staff.ts missing approvals_pending count");
}

// --- TP-113: staff driver card shift toggle + 3/6/8% work rules ---
mustInclude("staff.ts", staff, [
  "SHIFT_MIN_PAID_DAYS",
  "STAFF_WORK_RULE_PERCENTS",
  "staffDriverEndShiftConfirm",
  "staffDriverEnableShiftCity",
  "staffDriverEnableShiftConfirm",
  "staffDriverWorkRuleConfirm",
  "staffEndShiftByDriver",
  "SDE|",
  "SDON|",
  "SDW|",
  "Снять смену (force)",
]);
mustInclude("index.ts", index, [
  "SDE|",
  "SDEX|",
  "SDON|",
  "SDC|",
  "SDOX|",
  "SDW|",
  "SDWX|",
  "staffEndShiftByDriver",
  "staffDriverEndShiftConfirm",
  "staffDriverWorkRuleConfirm",
]);

// --- TP-114: staff driver card car class / tariff (Эконом…Ультима) ---
mustInclude("staff.ts", staff, [
  "staffDriverCarClassPicker",
  "staffDriverCarClassConfirm",
  "SDT|",
  "SDTC|",
  "SDTX|",
  "Сменить класс/тариф",
]);
mustInclude("index.ts", index, [
  "SDT|",
  "SDTC|",
  "SDTX|",
  "setDriverCarClass",
  "staffDriverCarClassPicker",
  "staffDriverCarClassConfirm",
]);
mustInclude("park_add.ts", parkAdd, [
  "setDriverCarClass",
  "categoriesForTargetClass",
  "car_class_source",
  "/v2/parks/vehicles/car",
]);

mustInclude("index.ts", index, [
  "isDriverMenuButton",
  "handleVpnSub",
  "issueVpnToDriver",
  "только на одно устройство",
]);

// Soft check: do not reintroduce old personal-only empty copy as the owner path.
mustNotMatch(
  "staff.ts",
  staff,
  [
    // Old owner-facing copy before parkWide existed (managers may still see a variant).
    /Код не выдан\. Owner может прописать/,
  ],
  "old owner-facing empty copy",
);

mustInclude("index.ts", index, [
  "SHIFT_BILLING_BATCH",
  "shiftBillingDueBefore",
  "nextShiftChargeAt",
  "processShiftBillingRun",
  "alignActiveBotShiftPrice",
  "enqueue_shift_billing",
  "continueShiftBillingIfLeft",
  "leaseUntil",
]);
if (index.includes('.lt("charge_count", MIN_DAYS)')) {
  throw new Error("index.ts: night billing must not stop at charge_count < MIN_DAYS");
}
if (index.includes("23 * 60 + 30") || index.includes("23:30")) {
  throw new Error("index.ts: shifts must become due at 23:58, not 23:30");
}
if (!index.includes("SHIFT_BILLING_OPEN_MIN = 23 * 60 + 58")) {
  throw new Error("index.ts: night window must open at 23:58");
}
if (staff.includes("23:30")) {
  throw new Error("staff.ts: shift copy must say 23:58, not 23:30");
}

console.log(
  "OK intercity2-bot deploy guards: TP-80 parkWide + TP-93 address + TP-94 messaging + TP-102 agent inbox + TP-106 first-ack + TP-107 staff outbound thread + TP-108 staff approvals + TP-109 approval gate + TP-113 staff driver card shift/% + TP-114 staff car class/tariff + TP-120 pricing typo/amount gate + TP-136 cash/payment approval + cashless restore + night billing continuation present",
);
