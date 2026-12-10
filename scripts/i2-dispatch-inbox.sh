#!/usr/bin/env bash
# Pull unanswered driver→dispatcher messages for MAIN (Интерсити 2).
# Usage:
#   I2_FN_URL=https://<ref>.supabase.co/functions/v1/intercity2-bot \
#   I2_SECRET=<billing|webhook secret> \
#   ./scripts/i2-dispatch-inbox.sh [inbox|thread|reply|mark] ...
#
# Examples:
#   ./scripts/i2-dispatch-inbox.sh inbox
#   ./scripts/i2-dispatch-inbox.sh thread --message-id <uuid>
#   ./scripts/i2-dispatch-inbox.sh reply --message-id <uuid> --text 'Ок, уже смотрим смену'
#   ./scripts/i2-dispatch-inbox.sh mark --message-id <uuid>
#   ./scripts/i2-dispatch-inbox.sh stale-ack [--limit 20]
set -euo pipefail

FN_URL="${I2_FN_URL:-${INTERCITY2_BOT_FN_URL:-}}"
SECRET="${I2_SECRET:-${INTERCITY2_BILLING_SECRET:-}}"
if [[ -z "$FN_URL" || -z "$SECRET" ]]; then
  echo "Set I2_FN_URL and I2_SECRET (or INTERCITY2_BOT_FN_URL / INTERCITY2_BILLING_SECRET)" >&2
  exit 2
fi

cmd="${1:-inbox}"
shift || true

message_id=""
thread_key=""
text=""
limit="20"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --message-id) message_id="${2:-}"; shift 2 ;;
    --thread-key) thread_key="${2:-}"; shift 2 ;;
    --text) text="${2:-}"; shift 2 ;;
    --limit) limit="${2:-}"; shift 2 ;;
    *) echo "Unknown arg: $1" >&2; exit 2 ;;
  esac
done

hdr=(-H "x-i2-secret: ${SECRET}" -H "Content-Type: application/json")

case "$cmd" in
  inbox)
    curl -fsS "${FN_URL}?task=dispatch_inbox&limit=${limit}" "${hdr[@]}"
    echo
    ;;
  thread)
    q="task=dispatch_thread"
    [[ -n "$message_id" ]] && q+="&message_id=${message_id}"
    [[ -n "$thread_key" ]] && q+="&thread_key=${thread_key}"
    curl -fsS "${FN_URL}?${q}" "${hdr[@]}"
    echo
    ;;
  reply)
    [[ -n "$message_id" && -n "$text" ]] || { echo "reply needs --message-id and --text" >&2; exit 2; }
    curl -fsS -X POST "${FN_URL}?task=dispatch_reply" "${hdr[@]}" \
      -d "$(jq -n --arg id "$message_id" --arg t "$text" '{message_id:$id, text:$t}')"
    echo
    ;;
  mark)
    [[ -n "$message_id" || -n "$thread_key" ]] || { echo "mark needs --message-id or --thread-key" >&2; exit 2; }
    curl -fsS -X POST "${FN_URL}?task=dispatch_mark" "${hdr[@]}" \
      -d "$(jq -n --arg id "$message_id" --arg tk "$thread_key" '{message_id:$id, thread_key:$tk, answered_by:"agent"}')"
    echo
    ;;
  stale-ack)
    curl -fsS "${FN_URL}?task=dispatch_stale_ack&older_than_sec=30&limit=${limit}" "${hdr[@]}"
    echo
    ;;
  *)
    echo "Usage: $0 [inbox|thread|reply|mark|stale-ack]" >&2
    exit 2
    ;;
esac
