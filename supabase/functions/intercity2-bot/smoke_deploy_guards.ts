/**
 * Pre-deploy regression guards for intercity2-bot (MAIN).
 *
 * Run before every `supabase functions deploy intercity2-bot … --use-api`:
 *   deno run --allow-read supabase/functions/intercity2-bot/smoke_deploy_guards.ts
 *
 * Fails closed if:
 * - owner park-wide referrals (TP-80) markers missing
 * - Fleet address-on-create / approve fallbacks (TP-93) markers missing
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

console.log("OK intercity2-bot deploy guards: TP-80 parkWide + TP-93 address present");
