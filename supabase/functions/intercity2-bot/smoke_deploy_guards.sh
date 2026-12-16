#!/usr/bin/env bash
# Pre-deploy regression guards for intercity2-bot (MAIN).
# Run before every: supabase functions deploy intercity2-bot … --use-api
#
# Fails if TP-80 parkWide or TP-93 address markers are missing.
# History: v93 (Solaris) and v95 (address PR) deployed tip without parkWide →
# owner «Рефералка» again «Код не выдан / Пока пусто».
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
fail() { echo "FAIL: $*" >&2; exit 1; }
need() {
  local file="$1"; shift
  local content
  content="$(cat "$DIR/$file")"
  for needle in "$@"; do
    grep -Fq -- "$needle" <<<"$content" || fail "$file missing marker: $needle"
  done
}

need staff.ts \
  "ownerUsesParkWideReferrals" \
  "parkWide" \
  "Рефералка парка" \
  "Сотрудники с кодом" \
  "HARD RULE (TP-80)"

grep -Eq 'export function ownerUsesParkWideReferrals\(' "$DIR/staff.ts" \
  || fail "staff.ts: ownerUsesParkWideReferrals must be exported"
grep -Eq 'const parkWide = ownerUsesParkWideReferrals\(' "$DIR/staff.ts" \
  || fail "staff.ts: staffReferralPage must gate on ownerUsesParkWideReferrals"
grep -Fq 'Код не выдан. Owner может прописать' "$DIR/staff.ts" \
  && fail "staff.ts: old owner-facing empty copy must not return"

need park_add.ts \
  "missing_required_field_address" \
  "contact_info: { phone, address }"

need index.ts \
  "missing_required_field_address" \
  "taxpayer_unregistred" \
  "duplicate_driver_license" \
  "BTN_DISPATCH" \
  "staff_msg_compose" \
  "dispatch_compose" \
  "beginDriverDispatchCompose" \
  "acceptDriverDispatchPhoto" \
  "acceptStaffComposePhoto" \
  "sendDispatchMediaToChat" \
  "SMP|"

need messages.ts \
  "telegram_file_id" \
  "dispatchPhotoBody" \
  "i2_messages" \
  "staffMessagesPage" \
  "staffDriverThreadCard" \
  "staffOutboundNotifyText" \
  "Сообщение от диспетчера" \
  "threadKeyForDriverTg" \
  "listUnansweredInbox" \
  "notifyAgentWebhook" \
  "markThreadAnswered" \
  "DISPATCH_FIRST_ACK_TEXT" \
  "loadDispatchAutoAckConfig" \
  "listStaleUnansweredNeedingAck" \
  "reply_required" \
  "DAY6_FREE_CLAIM_REPLY" \
  "driverClaimsFreeSixthDay" \
  "Вы включили смену раньше 00:00, оставшееся время вам идет на последний день, это и имеется ввиду бесплатный день, не сутки."

need index.ts \
  "dispatch_inbox" \
  "dispatch_reply" \
  "processDispatchReply" \
  "notifyAgentWebhook" \
  "sendDispatchFirstAck" \
  "dispatch_stale_ack" \
  "notifyStaffDispatcherReply" \
  "staffDriverThreadCard" \
  "SMT|" \
  "classifyDriverRequest" \
  "SAPC|" \
  "SAPR|" \
  "executeApprovedShiftOff" \
  "notifyApprovalConfirmedWebhook" \
  "shouldDeferAgentWake" \
  "shouldWakeAgentAfterConfirm" \
  "textClaimsPrematureOps" \
  "APPROVAL_PENDING_SAFE_REPLY" \
  "rewritten_for_approval_gate" \
  "driver_telegram_id mismatch" \
  "DAY6_FREE_CLAIM_REPLY" \
  "driverClaimsFreeSixthDay" \
  "rewritten_for_day6_reply"

need approvals.ts \
  "classifyDriverRequest" \
  "i2_staff_approvals" \
  "staffApprovalsPage" \
  "APPROVAL_REJECT_DRIVER_TEXT" \
  "APPROVAL_PENDING_SAFE_REPLY" \
  "staff_approval_confirmed" \
  "approval_required" \
  "shouldDeferAgentWake" \
  "shouldWakeAgentAfterConfirm" \
  "textClaimsPrematureOps" \
  "кафрот" \
  "amountWithCharge" \
  "comfortLike"

# TP-120: defer Automation by classified kinds even if insertApproval fails
grep -Eq 'const deferAgent = shouldDeferAgentWake\(kinds\)' "$DIR/index.ts" \
  || fail "index.ts: deferAgent must use shouldDeferAgentWake(kinds)"

grep -Fq 'Отправить сообщение' "$DIR/staff.ts" \
  || fail "staff.ts missing application message button"
grep -Fq 'SMT|' "$DIR/staff.ts" \
  || fail "staff.ts missing driver thread button SMT|"
grep -Fq 'SAP|0' "$DIR/staff.ts" \
  || fail "staff.ts missing approvals queue SAP|0"
grep -Fq 'approvals_pending' "$DIR/staff.ts" \
  || fail "staff.ts missing approvals_pending count"

need staff.ts \
  "SHIFT_MIN_PAID_DAYS" \
  "STAFF_WORK_RULE_PERCENTS" \
  "staffDriverEndShiftConfirm" \
  "staffDriverEnableShiftCity" \
  "staffDriverWorkRuleConfirm" \
  "staffEndShiftByDriver" \
  "SDE|" \
  "SDON|" \
  "Снять смену (force)" \
  "staffDriverCarClassPicker" \
  "staffDriverCarClassConfirm" \
  "SDT|" \
  "SDTC|" \
  "SDTX|" \
  "Сменить класс/тариф"

need index.ts \
  "SDEX|" \
  "SDOX|" \
  "SDWX|" \
  "SDT|" \
  "SDTC|" \
  "SDTX|" \
  "setDriverCarClass" \
  "staffEndShiftByDriver" \
  "staffDriverEndShiftConfirm" \
  "staffDriverCarClassPicker"

need park_add.ts \
  "setDriverCarClass" \
  "categoriesForTargetClass" \
  "/v2/parks/vehicles/car"

need index.ts \
  "isDriverMenuButton" \
  "handleVpnSub" \
  "task=vpn_sub" \
  "issueVpnToDriver" \
  "только на одно устройство"

need vpn/hiddify.ts \
  "usage_limit_GB" \
  "VPN_PANEL_ADMIN_PATH"

need approvals.ts \
  "isCashPaymentRequest" \
  "cashLike" \
  "наличн" \
  "APPROVAL_CONFIRM_CASHLESS_TEXT" \
  "isChargeDifferenceRequest" \
  "chargeDiffLike" \
  "абират"

need park_add.ts \
  "CASHLESS_BALANCE_LIMIT" \
  "ensureCashlessBalanceLimit" \
  "restoreCashlessBalanceLimitIfNeeded" \
  "markCashlessDriver" \
  "i2_cashless_driver_ids" \
  "i2_set_cashless_driver_ids"

need index.ts \
  "executeApprovedCashless" \
  "restoreCashlessBalanceLimitIfNeeded" \
  "isCashPaymentRequest"

echo "OK intercity2-bot deploy guards: TP-80 parkWide + TP-93 address + TP-94 messaging + TP-102 agent inbox + TP-106 first-ack + TP-107 staff outbound thread + TP-108 staff approvals + TP-109 approval gate + TP-113 staff driver card shift/% + TP-114 staff car class/tariff + TP-120 pricing typo/amount gate + TP-136 cash/payment approval present"

# Night billing must stay continuous and batched (TP-135 / TP-142).
need index.ts \
  "SHIFT_BILLING_BATCH" \
  "shiftBillingDueBefore" \
  "nextShiftChargeAt" \
  "processShiftBillingRun" \
  "alignActiveBotShiftPrice" \
  "enqueue_shift_billing" \
  "continueShiftBillingIfLeft" \
  "leaseUntil" \
  "eq(\"source\", \"bot\")"
if grep -Fq '.lt("charge_count", MIN_DAYS)' "$DIR/index.ts"; then
  fail "index.ts: night billing must not stop at charge_count < MIN_DAYS"
fi
if grep -Fq '23 * 60 + 30' "$DIR/index.ts" || grep -Fq '23:30' "$DIR/index.ts"; then
  fail "index.ts: shifts must become due at 23:58, not 23:30"
fi
grep -Fq 'SHIFT_BILLING_OPEN_MIN = 23 * 60 + 58' "$DIR/index.ts" \
  || fail "index.ts: night window must open at 23:58"
if grep -Fq '23:30' "$DIR/staff.ts"; then
  fail "staff.ts: shift copy must say 23:58, not 23:30"
fi
if grep -Fq '.limit(100)' "$DIR/index.ts" && grep -Fq 'async function processShiftBilling' "$DIR/index.ts"; then
  # .limit(100) may exist outside billing; fail only if billing itself selects 100.
  if awk '/async function processShiftBilling/,/async function processShiftBillingRun/' "$DIR/index.ts" | grep -Fq '.limit(100)'; then
    fail "index.ts: night billing must not use .limit(100)"
  fi
fi
