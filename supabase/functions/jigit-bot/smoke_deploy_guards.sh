#!/usr/bin/env bash
# Guards for jigit-bot only. Does not deploy and does not touch mashaboss-bot.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
fail() { echo "FAIL: $*" >&2; exit 1; }

need() {
  local file="$1" needle="$2"
  grep -aF -q -- "$needle" "$ROOT/$file" || fail "$file missing marker: $needle"
}

need index.ts 'bfd2d437-2878-4146-b0e9-0a54fe4febb2'
need index.ts '0163ea0f13f8494e95d830893dc43321'
need index.ts 'jigit_bot_token'
need index.ts 'jigit_bot_webhook_secret'
need index.ts 'jigit_bot_settings'
need index.ts 'jigit_bot_park'
need park_add.ts 'NEW_DRIVER_PARK_PERCENT = 3'
need park_add.ts 'SHIFT_OFF_PARK_PERCENT = 3'
need park_add.ts 'SHIFT_ON_PARK_PERCENT = 6'
need park_add.ts 'return city === "msk" ? 8 : 6;'
need staff.ts 'STAFF_WORK_RULE_PERCENTS = [3, 6, 8]'
need staff.ts 'СПб · 6%'
need index.ts 'Санкт-Петербург · 6%'
need index.ts 'Москва · 8%'
need index.ts 'const MIN_DAYS = 6'
need index.ts 'asksPriorityMinus'
need index.ts 'Тип занятости не подтверждён'
need index.ts '.eq("source", "bot")'

if grep -aF -q '42d1e30f-0b0b-48f5-9135-ec4a825a22b4' "$ROOT/index.ts"; then
  fail "jigit-bot still points at Masha Boss"
fi
if grep -aF -q 'return 3;' "$ROOT/park_add.ts"; then
  fail "shift city percent is still a flat 3"
fi
if grep -aE -q 'from\("mb_|rpc\("mb_|mashaboss_' "$ROOT"/*.ts "$ROOT"/*/*.ts; then
  fail "jigit-bot still uses mb_ or mashaboss_ names"
fi

MB="$ROOT/../mashaboss-bot/index.ts"
grep -aF -q '42d1e30f-0b0b-48f5-9135-ec4a825a22b4' "$MB" || fail "mashaboss-bot park id missing"
grep -aF -q 'mashaboss_bot_token' "$MB" || fail "mashaboss-bot token key missing"

echo "jigit smoke_deploy_guards: ok"
