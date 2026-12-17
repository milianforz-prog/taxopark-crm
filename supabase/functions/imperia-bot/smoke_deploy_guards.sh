#!/usr/bin/env bash
# Refuse a deploy that would drop live owner referrals, batched 23:58 billing,
# or the driver language button. Run from anywhere.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
INDEX="$ROOT/index.ts"
STAFF="$ROOT/staff.ts"
I18N="$ROOT/i18n/index.ts"
fail() { echo "FAIL: $*" >&2; exit 1; }

grep -q 'const parkWide = role === "owner" && !code' "$STAFF" || fail "parkWide owner referrals missing"
grep -q 'SHIFT_BILLING_BATCH' "$INDEX" || fail "SHIFT_BILLING_BATCH missing"
grep -q 'processShiftBillingRun' "$INDEX" || fail "processShiftBillingRun missing"
grep -q 'enqueue_shift_billing' "$INDEX" || fail "enqueue_shift_billing missing"
grep -q 'p_bot: "imperia"' "$INDEX" || fail "enqueue_shift_billing p_bot imperia missing"
grep -q '23 \* 60 + 58' "$INDEX" || fail "23:58 billing clock missing"
grep -q 'пока смена включена' "$INDEX" || fail "continuous shift copy missing"
grep -q '🌐 Сменить язык' "$I18N" || fail "language button missing"
grep -q 'imperia_driver_language' "$I18N" || fail "imperia_driver_language missing"

if grep -q '23:30' "$INDEX"; then fail "23:30 billing must not return"; fi
if grep -q 'charge_count", MIN_DAYS' "$INDEX"; then fail "shift must not stop at day 6"; fi
if grep -n 'processShiftBilling' "$INDEX" | grep -q 'limit(100)'; then
  fail "shift billing must not use a single limit(100) page"
fi

echo "imperia smoke_deploy_guards: ok"
