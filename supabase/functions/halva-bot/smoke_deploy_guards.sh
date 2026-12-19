#!/usr/bin/env bash
# Guards for halva-bot only. Does not deploy and does not touch other parks.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
fail() { echo "FAIL: $*" >&2; exit 1; }

need() {
  local file="$1" needle="$2"
  grep -aF -q -- "$needle" "$ROOT/$file" || fail "$file missing marker: $needle"
}

need index.ts 'de791ddf-42a4-4e4a-a48f-03233c68d29d'
need index.ts '8daf014116b74086a23b85c38e215b5b'
need index.ts 'halva_bot_token'
need index.ts 'halva_bot_webhook_secret'
need index.ts 'hv_bot_settings'
need index.ts 'hv_bot_park'
need index.ts 'payData(car.id)'
need index.ts 'carsForShift'
need index.ts 'BTN_DISPATCH'
need park_add.ts 'NEW_DRIVER_PARK_PERCENT = 3'
need park_add.ts 'SHIFT_OFF_PARK_PERCENT = 3'
need park_add.ts 'SHIFT_ON_PARK_PERCENT = 6'
need park_add.ts 'return city === "msk" ? 8 : 6;'
need staff.ts 'STAFF_WORK_RULE_PERCENTS = [3, 6, 8]'
need staff.ts 'Сменить класс/тариф'
need staff.ts 'Выключить смену'
need index.ts 'Санкт-Петербург · 6%'
need index.ts 'Москва · 8%'
need index.ts 'const MIN_DAYS = 6'
need index.ts '.eq("source", "bot")'
need driver_referral.ts 'halvapark_bot'
need i18n/index.ts 'hv_driver_language'

if grep -aF -q '42d1e30f-0b0b-48f5-9135-ec4a825a22b4' "$ROOT/index.ts"; then
  fail "halva-bot still points at Masha Boss"
fi
if grep -aF -q 'bfd2d437-2878-4146-b0e9-0a54fe4febb2' "$ROOT/index.ts"; then
  fail "halva-bot still points at Jigit"
fi
if grep -aF -q 'return 3;' "$ROOT/park_add.ts"; then
  fail "shift city percent is still a flat 3"
fi
if grep -aE -q 'from\("mb_|rpc\("mb_|mashaboss_|jigit_' "$ROOT"/*.ts "$ROOT"/*/*.ts; then
  fail "halva-bot still uses another park prefix"
fi

echo "halva smoke_deploy_guards: ok"
