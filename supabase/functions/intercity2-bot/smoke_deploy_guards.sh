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
  "beginDriverDispatchCompose"

need messages.ts \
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
  "reply_required"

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
  "driver_telegram_id mismatch"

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

# TP-135: continuous billing + paginated continue (never hard .limit(100/500) only)
need index.ts \
  "SHIFT_BILLING_BATCH" \
  '.eq("source", "bot")' \
  "пока смена включена" \
  "result.left > 0" \
  "shift_billing continue" \
  "isShiftBillingPaused"
if grep -n 'async function processShiftBilling' -A30 "$DIR/index.ts" | grep -Eq '\.limit\(100\)|\.limit\(500\)'; then
  fail "index.ts processShiftBilling must not use .limit(100/500); use SHIFT_BILLING_BATCH + continue"
fi
grep -Fq '.lt("charge_count", MIN_DAYS)' "$DIR/index.ts" \
  && fail "index.ts must not stop midnight billing at charge_count < 6"

echo "OK intercity2-bot deploy guards: TP-80 parkWide + TP-93 address + TP-94 messaging + TP-102 agent inbox + TP-106 first-ack + TP-107 staff outbound thread + TP-108 staff approvals + TP-109 approval gate + TP-113 staff driver card shift/% + TP-114 staff car class/tariff + TP-120 pricing typo/amount gate + TP-135 paginated continuous billing present"
