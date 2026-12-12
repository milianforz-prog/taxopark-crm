# Deploy tip rule — night shift billing

Live bot code is not fully on `main`. Deploying `main`, or an older feature tip, overwrites the night billing fix. That already happened: Intercity 2 v115 (menu/VPN tip, 12.12.2026 13:07 MSK) put back `.limit(100)` and the day-6 stop after the TP-135 pagination deploy.

## Before every Edge deploy

1. Start from the live tip for that function, not from `main` and not from an older stack branch.
   - `intercity2-bot`: tip that still contains parkWide owner referrals, cash approval gate, menu/VPN, and batched continuous billing.
   - `halva-bot`, `imperia-bot`, `mashaboss-bot`: tip that still contains parkWide owner referrals and batched continuous billing.
2. Keep parkWide owner referrals. Do not deploy a tip that drops `ownerUsesParkWideReferrals` / `parkWide`.
3. Run the function's deploy guards. For `intercity2-bot`:

```bash
bash supabase/functions/intercity2-bot/smoke_deploy_guards.sh
```

4. Deploy with the API bundler. Docker bundling from this environment does not update the live bundle.

```bash
npx supabase functions deploy <function-name> --project-ref <20-char-ref> --use-api --no-verify-jwt --yes
```

5. After deploy, confirm the live bundle still contains `SHIFT_BILLING_BATCH`, `processShiftBillingRun`, and `enqueue_shift_billing`, and that `intercity2-bot` still contains `parkWide`.
6. Smoke `?task=shift_billing` only when no shifts are due, or accept that a smoke call charges the next due batch. Prefer checking markers in the deployed bundle when charges are in progress.

## What the live billing must keep

- Continuous charges while the bot shift stays active. Do not stop at `charge_count < 6`.
- Night charges start at 23:30 MSK. Rows due at the upcoming midnight are charged from 23:30.
- Batches (`SHIFT_BILLING_BATCH`), row lease, and continuation through `enqueue_shift_billing`.
- Cron every 5 minutes from 23:30 to 02:55 MSK, plus the 00:25 and 00:50 retries.
- After midnight, follow `supabase/functions/intercity2-bot/SHIFT_BILLING_OPS.md` for Intercity 2.
