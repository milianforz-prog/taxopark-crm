#!/usr/bin/env bash
# Guards before deploy of mashaboss-bot only.
# Keeps billing auth, continuous 6-day charges, staff card, referrals,
# K5/Camry/Octavia/Cerato/Solaris/minivan classes, and dispatch approvals.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
fail() { echo "FAIL: $*" >&2; exit 1; }

need() {
  local file="$1" needle="$2"
  grep -aF -q -- "$needle" "$ROOT/$file" || fail "$file missing marker: $needle"
}

need index.ts 'dbBillingSecretOk'
need index.ts 'mb_bot_billing_secret'
need index.ts 'taskSecretOk(secret) || await dbBillingSecretOk(secret)'
need index.ts 'shift_billing accepts x-mb-secret: dbBillingSecretOk'
need index.ts 'shift_billing continue'
need index.ts 'shift_billing continue error'
need index.ts 'shift_billing lease 45s'
need index.ts 'shift_billing left includes lease'
need index.ts 'shift_billing drain'
need index.ts 'shift_billing retry 429'
need index.ts 'shift charge uses class price'
need index.ts '20, 58, 0, 0'
need index.ts 'processShiftBilling(p, 48)'
need index.ts 'chain=0'
need index.ts 'shiftBillingDayKey'
need index.ts 'nextShiftBillingAt'
# A later deploy must not put the settings secret behind percent3 only.
if grep -aF -q 'percent3_charge1500" && await dbBillingSecretOk(secret)' "$ROOT/index.ts"; then
  if ! grep -aF -q 'taskSecretOk(secret) || await dbBillingSecretOk(secret)' "$ROOT/index.ts"; then
    fail "shift_billing lost dbBillingSecretOk; settings secret would 403"
  fi
fi
need index.ts 'const MIN_DAYS = 6'
need index.ts 'SDEX|'
need index.ts 'SDWX|'
need index.ts 'SDTX|'
need index.ts 'staffEndShiftByDriver'
need staff.ts 'Снять смену (force)'
need staff.ts 'Рано для водителя'
need staff.ts 'Сменить класс/тариф'
need staff.ts 'STAFF_WORK_RULE_PERCENTS'
need park_add.ts 'setDriverCarClass'
need park_add.ts 'fleetLicenseError'
need park_add.ts 'В Fleet одинаковые даты не отправляю'
need index.ts 'fleetLicenseError'
need park_add.ts 'mb_shift_class_prices'
need index.ts 'x-mb-secret'
need index.ts 'task === "dispatch_reply"'
need index.ts 'executeApprovedShiftOff'
need index.ts 'classifyDriverRequest'
need index.ts 'shouldDeferAgentWake'
need index.ts 'sendDispatchFirstAck'
need index.ts 'BTN_DISPATCH'
need index.ts 'request_contact: true'
need index.ts 'request_contact last'
need index.ts 'SAPC|'
need index.ts 'staff_approval_backfill'
need index.ts 'APPROVAL_PENDING_SAFE_REPLY'
need approvals.ts 'кафрот'
need approvals.ts 'списыва'
need approvals.ts 'На согласование'
need approvals.ts '✅ Подтвердить'
need approvals.ts 'mb_staff_approvals'
need approvals.ts 'staff_approval_confirmed'
need approvals.ts 'execute_allowed: true'
need approvals.ts 'Передали ваш запрос на согласование'
need approvals.ts 'textAsksWithdrawalRetry'
need approvals.ts 'WITHDRAWAL_MINUTE_REPLY'
need approvals.ts '12-ю минуту'
need index.ts 'textAsksWithdrawalRetry'
need index.ts 'sendWithdrawalMinuteReply'
need index.ts 'driverRepliesPaused'
need index.ts 'task === "driver_broadcast"'
need index.ts 'driver broadcast bypasses reply pause'
need index.ts 'Вас перевели в парк Джигит.'
need index.ts 'Вас перевели в парк Халва. Бот парка: @halvapark_bot'
need index.ts 'Вас перевели в парк Финик.'
need messages.ts 'mashaboss_driver_replies'
need messages.ts 'mb_driver_replies_setting'
need approvals.ts 'textRefusesMoneyRefund'
need approvals.ts 'вернуть не могу'
need index.ts 'textRefusesMoneyRefund'
need messages.ts 'mb_messages'
need messages.ts 'photo_file_id'
need index.ts 'acceptDriverDispatchPhoto'
need index.ts 'sendPhoto'
need messages.ts 'Приняли ваше сообщение'
need messages.ts 'MASHABOSS_DISPATCH_WEBHOOK_URL'
need messages.ts 'MASHABOSS_DISPATCH_AGENT_NOTIFY'
need messages.ts 'MASHABOSS_DISPATCH_AUTO_ACK'
need messages.ts 'x-mb-secret'
need staff.ts 'formatDriverCatalogClass'
need staff.ts 'Смена бота'
need staff.ts 'staffReferralPage'
need staff.ts 'mb_referral_payouts'
need staff.ts 'SAP|0'
need staff.ts 'SMG|0'
need staff.ts '📜 Переписка'
need index.ts 'SMT|'
need index.ts 'task === "dispatch_reply"'
need approvals.ts 'threadExcerpt'
need staff.ts 'minivan: "Минивен"'
need staff.ts 'профиль уже в парке'
need staff.ts 'в Fleet ещё не создан'
need index.ts 'Повторно профиль не создаю'
need car_catalog.ts 'cerato'
need car_catalog.ts 'camry'
need car_catalog.ts 'solaris'

need data/spb_classifier.ts '"model":"K5","classes":{"econom":2012,"comfort":2019,"comfort_plus":2022}'
need data/spb_classifier.ts '"model":"Camry","classes":{"econom":2012,"comfort":2019,"comfort_plus":2022}'
need data/spb_classifier.ts '"model":"Octavia","classes":{"econom":2017,"comfort":2020}'
need data/spb_classifier.ts '"model":"Solaris","classes":{"econom":2014}'
need data/spb_classifier.ts '"model":"HS","classes":{"econom":2012}'
need data/spb_classifier.ts '"model":"Cerato","classes":{"econom":2004,"comfort":2021}'
need data/spb_classifier.ts '"bot_classes":["econom","minivan","comfort","comfort_plus","business","premier","ultima"]'
grep -aF -q "values ('minivan', 2200)" "$ROOT/../../migrations/021_mashaboss_minivan_cerato1.sql" \
  || fail "minivan 2200 price migration missing"

# parkWide owner referrals live on intercity2-bot, not on this mashaboss tip.
# Fail only if a mashaboss file starts calling the i2 helper or drops referrals.
if grep -R --include='*.ts' -n 'ownerUsesParkWideReferrals' "$ROOT" >/dev/null; then
  echo "note: parkWide marker present, keep it"
fi
if grep -R --include='*.ts' -n 'intercity2' "$ROOT" >/dev/null; then
  fail "mashaboss function references intercity2"
fi

echo "mashaboss smoke_deploy_guards: ok"
