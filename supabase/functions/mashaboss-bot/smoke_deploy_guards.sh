#!/usr/bin/env bash
# Smoke guards for TP-113/114 staff driver card port.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
fail=0
need() {
  local file="$1"; shift
  for m in "$@"; do
    if ! rg -F -- "$m" "$file" >/dev/null; then
      echo "MISSING in $(basename "$file"): $m"
      fail=1
    fi
  done
}
need "$ROOT/staff.ts" \
  "SHIFT_MIN_PAID_DAYS" "STAFF_WORK_RULE_PERCENTS" "staffEndShiftByDriver" \
  "staffDriverEndShiftConfirm" "staffDriverEnableShiftCity" "staffDriverWorkRuleConfirm" \
  "staffDriverCarClassPicker" "staffDriverCarClassConfirm" \
  "SDE|" "SDON|" "SDW|" "SDT|"
need "$ROOT/park_add.ts" "setDriverCarClass" "categoriesForTargetClass" \
  "defaultRegistrationAddress" "missing_required_field_address" "contact_info: { phone, address }" \
  "findInFleetByLicense" "upsertCrmDriverFromFleet"
need "$ROOT/index.ts" "SDE|" "SDEX|" "SDON|" "SDC|" "SDOX|" "SDW|" "SDWX|" "SDT|" "SDTC|" "SDTX|" \
  "setDriverCarClass" "staffEndShiftByDriver" "STAFF_WORK_RULE_PERCENTS" \
  "SE→park_employee" "duplicate_driver_license" "findInFleetByLicense" "upsertCrmDriverFromFleet" \
  "FNS_UNAVAILABLE" \
  "request_contact: true" "request_contact last" "bindStaffTelegram" "isSharePhoneLabel" \
  "staff_login_probe" "one_time_keyboard: false" \
  "staff contact miss" "не в whitelist сотрудников"
# Keep owner park-wide referrals if present in tip
if rg -F "parkWide" "$ROOT/staff.ts" >/dev/null; then
  need "$ROOT/staff.ts" "parkWide"
fi
if [[ "$fail" -ne 0 ]]; then
  echo "SMOKE FAIL"
  exit 1
fi
echo "SMOKE OK ($ROOT): staff card + address approve + parkWide + request_contact"
