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

Парк в Fleet выбирается так. Ключи сначала из секретов функции, если пусто — из базы:

- `IMPERIA_FLEET_PARK_ID`, `IMPERIA_FLEET_CLIENT_ID`, `IMPERIA_FLEET_API_KEY` (`Deno.env`);
- иначе `public.parks` + `private.park_keys` (`parks.name ilike '%империя%'` или `private.settings.imperia_park_id`).

Локальный `parks.id` по-прежнему нужен для водителей и кабинета. Если строки парка нет, функция ищет её по `fleet_park_id`, затем по имени.

## Что уже подключено и почему `/start` молчит

Функция `imperia-bot` выложена в Supabase (`verify_jwt` выключен) и читает токен, webhook secret и ключи Fleet из секретов функции. Миграция `017` применена, `imperia_bot_fn_url` указывает на `/functions/v1/imperia-bot`. В этом деплое выкладывалась только `imperia-bot`.

В секретах функции сейчас есть имя `IMPERIA_BOT_TOKEN`. Имен `IMPERIA_WEBHOOK_SECRET`, `IMPERIA_FLEET_PARK_ID`, `IMPERIA_FLEET_CLIENT_ID`, `IMPERIA_FLEET_API_KEY` ещё нет. `setWebhook` не вызывался: для него нужны оба значения в окружении функции. Ждём, пока эти секреты сохранят на странице Edge Functions → Secrets. После этого `POST /functions/v1/imperia-bot?task=set_webhook` поставит webhook и `/start` сможет ответить. Парк для первого приветствия не нужен; три fleet-секрета нужны для кабинета, смены и авто. Значения не печатаются.

## Секреты (не коммитить и не печатать)

Основное место — страница Supabase → Edge Functions → Secrets. Функция читает их через `Deno.env`. Если имя пустое, берётся запасной путь в базе. В репозиторий значения не попадают.

| `Deno.env` | запасной путь |
|------------|----------------|
| `IMPERIA_BOT_TOKEN` | `private.settings.imperia_bot_token` |
| `IMPERIA_WEBHOOK_SECRET` | `private.settings.imperia_bot_webhook_secret` |
| `IMPERIA_FLEET_PARK_ID` | `public.parks.fleet_park_id` |
| `IMPERIA_FLEET_CLIENT_ID` | `private.park_keys.client_id` |
| `IMPERIA_FLEET_API_KEY` | `private.park_keys.api_key` |

Webhook: `POST /functions/v1/imperia-bot?task=set_webhook`. Задача вызывает Telegram `setWebhook` только если в окружении функции уже есть непустые `IMPERIA_BOT_TOKEN` и `IMPERIA_WEBHOOK_SECRET`. Иначе отвечает `not configured` и Telegram не трогает. `secret_token` — значение `IMPERIA_WEBHOOK_SECRET`. URL собирается из `SUPABASE_URL`, чужой адрес из запроса не принимается.

Остальные ключи `private.settings` (значений в репозитории нет):

| key | назначение |
|-----|------------|
| `imperia_bot_fn_url` | URL Edge Function для pg_cron (`…/functions/v1/imperia-bot`) |
| `imperia_billing_secret` | необязательно; иначе cron шлёт webhook secret |
| `imperia_park_id` | необязательный uuid, если имя парка не матчится |
| `imperia_staff_telegram_ids` / `imperia_staff_phones` | bootstrap whitelist сотрудников |

Запись сотрудника из бота «Интерсити 2» в `imperia_staff` не копируется. Whitelist пустой, пока не заполнены bootstrap-ключи.

Cron (заголовок `x-imperia-secret`). URL функции уже записан. Пока в окружении функции нет непустого webhook secret и запасная строка в `private.settings` тоже пустая, задания получают `not configured`:

| job | расписание UTC | task |
|-----|----------------|------|
| `imperia-shift-billing` | `0 21 * * *` (00:00 МСК) | `shift_billing` |
| `imperia-shift-report-morning` | `0 6 * * *` | `shift_report` |
| `imperia-shift-report-evening` | `0 18 * * *` | `shift_report` |
| `imperia-referral-settle` | `*/15 * * * *` | `referral_settle` |

Ручной вызов: `POST /functions/v1/imperia-bot?task=shift_billing` (также `vpn_billing`, `shift_report`, `referral_settle`, `import_active_shifts`) с заголовком `x-imperia-secret`.

Функция по желанию принимает env `IMPERIA_BILLING_SECRET` как ещё один секрет этих task. Он не обязателен: достаточно webhook secret из окружения функции или из `private.settings`. SMS и VPN-панель — те же имена env, что у `intercity2-bot` (`SMS_RU_*`, `VPN_*`), без отдельных значений в этом репозитории.
