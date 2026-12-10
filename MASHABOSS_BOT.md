# Бот парка «Маша Босс»

Отдельный Telegram-бот, копия сценариев «Интерсити 2».  
Код Интерсити 2 не меняется: `supabase/functions/intercity2-bot/`.  
Код этого бота: `supabase/functions/mashaboss-bot/`.  
Схема: `supabase/migrations/017_mashaboss_bot.sql` (итоговое состояние миграций `005`…`016`).

Парк берётся так же, как у Интерсити 2: активный парк с именем `ilike '%маша босс%'`
или UUID из `private.settings.mashaboss_park_id`. В репозитории записи парка нет —
имя в Fleet/CRM должно содержать «маша босс», либо задайте UUID.

## Для водителя

Сценарии те же, что в `INTERCITY2_BOT.md`:

1. `/start` → **🆕 Новый водитель** / **✅ Уже работаю**.
2. Новый водитель: ФИО, город (СПб / Москва / другой), тип занятости, телефон Яндекс Про, ВУ.
   Заявка уходит админу и сотрудникам. В Fleet — только после «✅ В парк», условия **3%**.
3. Уже работаю: телефон Яндекс Про → кабинет, условия 6%/8% не меняются.
4. Авто по госномеру, класс из каталога Яндекс Про СПб.
5. Смена: город → авто → цена по классу. День 1 при включении, далее каждый день
   в 00:00 МСК пока смена вкл (`source=bot`), без стопа на 6-м дне.
   СПб/другой → **6%**, Москва → **8%**, выключение и пол ниже −8000 ₽ → **3%**.
   Отключить нельзя раньше 6 оплаченных дней (`charge_count`); re-enable — счётчик с нуля.
   Import/`ended` бот не списывает.
6. Трудовой договор: PDF + Word. Работодатель в шаблоне — **ООО «АВТОСИЛА»**
   (тот же шаблон, что у Интерсити 2; другого юрлица в репозитории нет).
7. VPN **249 ₽**/мес, подтверждение платежа, затем ключ. Без панели — stub.

```http
POST /functions/v1/mashaboss-bot?task=shift_billing
Header: x-mb-secret: <секрет billing или webhook>
```

То же для `vpn_billing`, `shift_report`, `referral_settle`, `import_active_shifts`.

Cron (UTC, как у Интерсити 2):

- `mb-shift-report-morning` — `0 6 * * *` (09:00 МСК)
- `mb-shift-report-evening` — `0 18 * * *` (21:00 МСК)
- `mb-shift-billing` — `0 21 * * *` (00:00 МСК)
- `mb-referral-settle` — `*/15 * * * *`

Пока `mashaboss_bot_fn_url` пустой, эти задания падают с ошибкой «url is not set» и ничего не списывают.

## Для сотрудника

Whitelist `mb_staff`. Bootstrap:

- `mashaboss_staff_telegram_ids`
- `mashaboss_staff_phones`

Кнопки и разделы те же: очереди, водители, финансы, синк, команда.
Подключение нового водителя — **3000 ₽**. Реферальный бонус — `pending`, пока баланс водителя &lt; 0.
Deep-link: `t.me/<bot>?start=ref_<code>`.

Сидом Интерсити 2 был сотрудник с телефоном `+79627049891` и кодом `masha`.
В этот бот он **не** скопирован: это человек в рефералке Интерсити 2, не парк «Маша Босс».
Код рефералки выдаётся сотруднику уже внутри бота.

## Что задать (значения не выдумываются)

### `private.settings`

| key | назначение |
|-----|------------|
| `mashaboss_bot_token` | токен бота от BotFather. Если ключа в таблице нет, бот читает секрет функции `mashaboss_bot_token` |
| `mashaboss_bot_webhook_secret` | `secret_token` webhook и запасной секрет cron. Если ключа в таблице нет — секрет функции с тем же именем |
| `mashaboss_billing_secret` | опционально, для `x-mb-secret` |
| `mashaboss_bot_fn_url` | URL Edge Function после деплоя |
| `mashaboss_park_id` | UUID парка, если имя не содержит «маша босс» |
| `mashaboss_staff_telegram_ids` / `mashaboss_staff_phones` | первые сотрудники (owner) |

Парк должен быть в CRM (`add_park`: имя, Fleet park id, client id, API key).
Webhook Telegram: `https://<project>.supabase.co/functions/v1/mashaboss-bot`
с заголовком `secret_token` = `mashaboss_bot_webhook_secret`.
Деплой — тем же способом, что `intercity2-bot`.

### Env функции `mashaboss-bot`

| переменная | назначение |
|------------|------------|
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | как у других функций |
| `mashaboss_bot_token` | токен BotFather, если его нет в `private.settings` |
| `mashaboss_bot_webhook_secret` | webhook secret, если его нет в `private.settings` |
| `MASHABOSS_BILLING_SECRET` | секрет cron, если не берётся из settings |
| `MASHABOSS_VPN_REMARK_PREFIX` | префикс клиента VPN, по умолчанию `mashaboss` |
| `VPN_PROVIDER` | `stub` или `hiddify` (общее имя с Интерсити 2) |
| `VPN_PANEL_URL` / `VPN_PANEL_API_KEY` / `VPN_INBOUND_ID` | панель VPN, те же имена |
| `SMS_RU_API_ID` | SMS.ru, то же имя |
| `SMS_OTP_PEPPER` / `SMS_RU_FROM` / `SMS_RU_TEST` / `SMS_AUTH_DISABLED` | как у Интерсити 2 |

Секреты проекта Supabase общие на все функции. Если `VPN_*` и `SMS_RU_API_ID` уже стоят для Интерсити 2, этот бот их увидит. Префикс VPN читается только из `MASHABOSS_VPN_REMARK_PREFIX`, чтобы не взять префикс `intercity2`.

## Что не трогаем

- `supabase/functions/intercity2-bot/`
- `supabase/functions/driver-bot/`
- `bot.py` / `check_balances.py`
