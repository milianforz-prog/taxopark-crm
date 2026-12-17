#!/usr/bin/env bash
# Guards for the live Halva tip: 23:30 continuous billing, park-wide owner
# referrals, and the driver language button. Fails if an I2 23:58 window
# is introduced into this function.
set -euo pipefail
root="$(cd "$(dirname "$0")" && pwd)"
index="$root/index.ts"
staff="$root/staff.ts"
fail() { echo "halva smoke: $1" >&2; exit 1; }

need() {
  grep -F -q -- "$1" "$2" || fail "missing '$1' in $(basename "$2")"
}

need 'const parkWide = role === "owner" && !code' "$staff"
need 'SHIFT_BILLING_BATCH' "$index"
need 'processShiftBillingRun' "$index"
need 'enqueue_shift_billing' "$index"
need 'shiftBillingDueBefore' "$index"
need '23 * 60 + 30' "$index"
need 'hv_driver_language' "$root/i18n/index.ts"
need '🌐 Сменить язык' "$root/i18n/index.ts"

if grep -F -q '23 * 60 + 58' "$index"; then
  fail "23:58 billing window must not replace Halva 23:30"
fi

echo "halva smoke: ok"
