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
]);

mustInclude("messages.ts", messages, [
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
]);

// TP-120: typo / «снимает 2500» must classify as pricing (else Automation wakes, no ⏳).
{
  const classifySrc = approvals.slice(
    approvals.indexOf("export function classifyDriverRequest"),
    approvals.indexOf("export function shouldDeferAgentWake"),
  );
  for (const needle of ["кафрот", "снима(ет", "2500", "amountWithCharge", "comfortLike"] as const) {
    if (!classifySrc.includes(needle)) {
      throw new Error(`approvals.ts classifyDriverRequest missing ${needle} (TP-120 typo/amount gate)`);
    }
  }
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

// --- TP-126: year≤2021 never Comfort+ unless Mercedes ---
const carCatalog = await read("car_catalog.ts");
mustInclude("car_catalog.ts", carCatalog, [
  "COMFORT_PLUS_MIN_YEAR_NON_MERCEDES",
  "applyYearComfortPlusCap",
  "isMercedesBrand",
  "classForYear",
  "year?",
]);
mustInclude("staff.ts", staff, [
  "COMFORT_PLUS_MIN_YEAR_NON_MERCEDES",
  "не Комфорт+",
  "кроме Mercedes",
]);
mustInclude("index.ts", index, [
  '"year"',
  "car.year",
  "never Comfort+",
]);
{
  const { resolveClassFromCar, classForYear, findCatalogModel } = await import("./car_catalog.ts");
  const k5 = findCatalogModel("Kia", "K5");
  const camry = findCatalogModel("Toyota", "Camry");
  const merc = findCatalogModel("Mercedes-Benz", "CLS-klasse");
  const bmw = findCatalogModel("BMW", "X5");
  if (!k5 || !camry || !merc || !bmw) {
    throw new Error("car_catalog: missing K5/Camry/Mercedes CLS/BMW X5 fixtures for TP-126");
  }
  const cases: Array<[string, () => string | null | undefined, string]> = [
    ["K5 2021", () => classForYear(k5, 2021), "comfort"],
    ["K5 2022", () => classForYear(k5, 2022), "comfort_plus"],
    ["Camry 2021", () => classForYear(camry, 2021), "comfort"],
    ["Camry 2022", () => classForYear(camry, 2022), "comfort_plus"],
    ["BMW X5 2020 (cap)", () => classForYear(bmw, 2020), "comfort"],
    ["Mercedes CLS 2020", () => classForYear(merc, 2020), "comfort_plus"],
    [
      "resolve K5 2021",
      () => resolveClassFromCar("Kia", "K5", undefined, undefined, null, 2021).carClass,
      "comfort",
    ],
  ];
  for (const [label, fn, want] of cases) {
    const got = fn();
    if (got !== want) {
      throw new Error(`TP-126 ${label}: expected ${want}, got ${got}`);
    }
  }
}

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

console.log(
  "OK intercity2-bot deploy guards: TP-80 parkWide + TP-93 address + TP-94 messaging + TP-102 agent inbox + TP-106 first-ack + TP-107 staff outbound thread + TP-108 staff approvals + TP-109 approval gate + TP-113 staff driver card shift/% + TP-114 staff car class/tariff + TP-120 pricing typo/amount gate + TP-126 year≤2021 Comfort+ cap (Mercedes except) present",
);
