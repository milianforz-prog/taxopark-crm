#!/usr/bin/env bash
# Guards for amira-bot only. Does not deploy and does not touch mashaboss-bot.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
fail() { echo "FAIL: $*" >&2; exit 1; }

need() {
  local file="$1" needle="$2"
  grep -aF -q -- "$needle" "$ROOT/$file" || fail "$file missing marker: $needle"
}

need index.ts 'd4920aa5-3a28-4278-a278-33d6e1ab427d'
need index.ts 'a627d25ddc554fb6b731e6ba0edab59f'
need index.ts 'amira_bot_token'
need index.ts 'amira_bot_webhook_secret'
need index.ts 'amira_bot_settings'
need index.ts 'amira_bot_park'
need park_add.ts 'NEW_DRIVER_PARK_PERCENT = 3'
need park_add.ts 'SHIFT_OFF_PARK_PERCENT = 3'
need park_add.ts 'SHIFT_ON_PARK_PERCENT = 6'
need park_add.ts 'return city === "msk" ? 8 : 6;'
need staff.ts 'STAFF_WORK_RULE_PERCENTS = [3, 6, 8]'
need staff.ts 'СПб · 6%'
need index.ts 'Санкт-Петербург · 6%'
need index.ts 'Москва · 8%'
need index.ts 'const MIN_DAYS = 6'
need index.ts '.eq("source", "bot")'

if grep -aF -q '42d1e30f-0b0b-48f5-9135-ec4a825a22b4' "$ROOT/index.ts"; then
  fail "amira-bot still points at Masha Boss"
fi
if grep -aF -q 'return 3;' "$ROOT/park_add.ts"; then
  fail "shift city percent is still a flat 3"
fi
if grep -aE -q 'from\("mb_|rpc\("mb_|mashaboss_' "$ROOT"/*.ts "$ROOT"/*/*.ts; then
  fail "amira-bot still uses mb_ or mashaboss_ names"
fi

MB="$ROOT/../mashaboss-bot/index.ts"
grep -aF -q '42d1e30f-0b0b-48f5-9135-ec4a825a22b4' "$MB" || fail "mashaboss-bot park id missing"
grep -aF -q 'mashaboss_bot_token' "$MB" || fail "mashaboss-bot token key missing"

echo "amira smoke_deploy_guards: ok"
