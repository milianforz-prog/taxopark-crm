# Бот парка «Империя»

Отдельный Telegram-бот. Клон `supabase/functions/intercity2-bot/` без трудового договора.  
Код: `supabase/functions/imperia-bot/`.  
Схема: `supabase/migrations/017_imperia_bot.sql` (таблицы и RPC с префиксом `imperia_`, по миграциям `005`…`016`; таблицы договора нет).

Бот «Интерсити 2» (`intercity2-bot`, объекты `i2_*`) этой копией не изменяется и не вызывается.

## Для водителя

Те же шаги, что у «Интерсити 2», кроме трудового договора. Тексты бота — «Империя».

1. `/start` → **🆕 Новый водитель** / **✅ Уже работаю**.
2. **Новый водитель**: анкета (город СПб / Москва / другой) → заявка сотрудникам → в Fleet только после «✅ В парк» → кабинет.
3. **Уже работаю**: телефон Яндекс Про → кабинет, условия работы при входе не меняются.
4. **Авто**: поиск по госномеру в Fleet парка; если номера нет — мастер создания и привязка, класс из каталога Яндекс Про СПб.
5. **Смена**: город → авто → цена по классу → списание.

Трудового договора в этом боте нет: ни кнопки в кабинете, ни анкеты, ни PDF/Word, ни статусов. В «Интерсити 2» договор остаётся.

Коммерческие условия скопированы как есть:

| условие | значение |
|---------|----------|
| новый водитель и смена выключена | **3%** (`3 проц`) |
| смена, СПб / другой | **6%** (`6 смена`) |
| смена, Москва | **8%** (`8 смена`) |
| биллинг смены | **6 дней**, день 1 при включении, дни 2–6 в **00:00 Europe/Moscow**, пол **−8000 ₽** |
| цена смены | по классу авто, задаёт админ в боте (`imperia_shift_class_prices`) |
| подключение нового водителя | **3000 ₽** |
| VPN | **249 ₽**/мес |

Парк в Fleet выбирается так:

- `public.parks.name ilike '%империя%'`, или
- `private.settings` key `imperia_park_id` (uuid парка).

Нужна строка `private.park_keys` этого парка. Функция читает `fleet_park_id`, `client_id`, `api_key` из БД, не из репозитория.

## Что уже подключено и почему `/start` молчит

Функция `imperia-bot` выложена в Supabase (`verify_jwt` выключен). Миграция `017` на проекте применена: таблицы `imperia_*` и четыре cron-задания есть. `private.settings.imperia_bot_fn_url` указывает на `/functions/v1/imperia-bot`. Бот «Интерсити 2» при этом не перевыкладывался.

`/start` всё равно молчит, потому что Telegram до функции не доходит и ответить ей нечем:

- В `private.settings` нет непустых `imperia_bot_token` и `imperia_bot_webhook_secret`.
- Webhook Telegram на эту функцию не установлен.
- Активного парка с именем `ilike '%империя%'` нет, ключа `imperia_park_id` нет, строки `private.park_keys` для него нет. Для первого приветствия парк не нужен; он нужен для кабинета, смены и авто.

Имена `IMPERIA_BOT_TOKEN`, `IMPERIA_WEBHOOK_SECRET`, `IMPERIA_FLEET_PARK_ID`, `IMPERIA_FLEET_CLIENT_ID`, `IMPERIA_FLEET_API_KEY` привязаны к приложению, но не лежат в этой среде и не в секретах Edge Functions. Строки и `setWebhook` отсюда не ставятся: значений нет, и печатать их нельзя. Пока токен и webhook secret пустые, функция отвечает `not configured` и сообщение в Telegram не отправляет. Пустой секрет запрос без заголовка не пропускает.

## Секреты (не коммитить и не печатать)

Миграция секретные строки не вставляет. Их нужно записать в Supabase из уже привязанных env (только имена):

| куда | key / колонка | env |
|------|----------------|-----|
| `private.settings` | `imperia_bot_token` | `IMPERIA_BOT_TOKEN` |
| `private.settings` | `imperia_bot_webhook_secret` | `IMPERIA_WEBHOOK_SECRET` |
| `public.parks.fleet_park_id` парка «Империя» | `fleet_park_id` | `IMPERIA_FLEET_PARK_ID` |
| `private.park_keys` этого `park_id` | `client_id` | `IMPERIA_FLEET_CLIENT_ID` |
| `private.park_keys` этого `park_id` | `api_key` | `IMPERIA_FLEET_API_KEY` |

Webhook Telegram на `POST /functions/v1/imperia-bot`. Заголовок `secret_token` — то же значение, что ушло в `imperia_bot_webhook_secret` из `IMPERIA_WEBHOOK_SECRET`.

Остальные ключи `private.settings` (значений в репозитории нет):

| key | назначение |
|-----|------------|
| `imperia_bot_fn_url` | URL Edge Function для pg_cron (`…/functions/v1/imperia-bot`) |
| `imperia_billing_secret` | необязательно; иначе cron шлёт webhook secret |
| `imperia_park_id` | необязательный uuid, если имя парка не матчится |
| `imperia_staff_telegram_ids` / `imperia_staff_phones` | bootstrap whitelist сотрудников |

Запись сотрудника из бота «Интерсити 2» в `imperia_staff` не копируется. Whitelist пустой, пока не заполнены bootstrap-ключи.

Cron (заголовок `x-imperia-secret`). URL функции уже записан; пока нет токена и webhook secret, задания получают `not configured`:

| job | расписание UTC | task |
|-----|----------------|------|
| `imperia-shift-billing` | `0 21 * * *` (00:00 МСК) | `shift_billing` |
| `imperia-shift-report-morning` | `0 6 * * *` | `shift_report` |
| `imperia-shift-report-evening` | `0 18 * * *` | `shift_report` |
| `imperia-referral-settle` | `*/15 * * * *` | `referral_settle` |

Ручной вызов: `POST /functions/v1/imperia-bot?task=shift_billing` (также `vpn_billing`, `shift_report`, `referral_settle`, `import_active_shifts`) с заголовком `x-imperia-secret`.

Функция по желанию принимает env `IMPERIA_BILLING_SECRET` как ещё один секрет этих task. Он не обязателен: достаточно webhook secret из `private.settings`. SMS и VPN-панель — те же имена env, что у `intercity2-bot` (`SMS_RU_*`, `VPN_*`), без отдельных значений в этом репозитории.
