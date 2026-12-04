# Бот парка «Интерсити 2»

Отдельный Telegram-бот (не путать с `@…` driver-bot и balance-ботом).  
Код: `supabase/functions/intercity2-bot/`. Миграции: `005_intercity2_bot.sql`, `006_intercity2_staff.sql`.

В этой версии: **только код и PR**. Деплой, `setWebhook` и запись секретов в прод — отдельно, по команде.

## Для водителя

### Вход
1. `/start` → кнопка «📱 Отправить номер телефона» (только свой контакт).
2. Номер ищется **только** в парке «Интерсити 2».
3. Если профиль найден — Telegram привязывается к нему.
4. Если нет — бот сообщает об этом и дальше не пускает.

Уже работающие (`work_status = working`) помечаются как существующие водители парка: смена и VPN без нового договора.  
Новым нужно пройти трудовой договор до статуса **подписан**.

### Смена
- В кабинете: купить / отключить смену.
- Списание с баланса Яндекс Про идёт в **Интерсити 2** (`partner_service_manual`).
- Отключить нельзя, пока с покупки не прошло **6 дней**.
- Новым — только после договора со статусом «подписан».
- Цена смены по-прежнему в `shift_prices` (ставит сотрудник в CRM).

### Трудовой договор
1. Кнопка «📄 Трудовой договор».
2. Бот собирает: ФИО, гражданство, дата рождения, паспорт (серия/номер, выдача, срок, кем выдан), место рождения, ИНН, СНИЛС, адрес.
3. Даты договора: старт — сегодня (МСК), конец — через год (как в шаблоне).
4. Работодатель фиксированный: **ООО «АВТОСИЛА»**, оклад **40 000 ₽**, должность водитель такси.
5. Водителю уходят **картинка-превью**, **Word (.docx)** и **PDF**.
6. Статусы: `requested` → `issued` → `signed`. Подпись/печать в боте нет.
7. Статус «подписан» ставит **сотрудник в админ-кабинете** этого же бота (кнопка «✅ Подписан»).

Шаблон-оригинал (для сверки реквизитов): `supabase/functions/intercity2-bot/assets/contract-template.pdf`.

### VPN
1. Кнопка «🔐 Получить VPN».
2. Создаётся ключ Hiddify/VLESS (через интерфейс панели или заглушку).
3. Сразу списывается **500 ₽** с баланса в Интерсити 2; далее ~раз в 30 дней.
4. Существующим водителям парка — сразу; новым — после «подписан».
5. Если на очередное списание баланса не хватает — доступ отключается, в боте видна причина.
6. **1 ключ = 1 устройство (hard ban):** водитель получает **gateway**-ссылку (`?task=vpn_sub`). При refresh подписки с **2-го IP** за окно бот **отключает** пользователя в Hiddify, **ротирует UUID** и пишет водителю + сотрудникам. Hiddify `max_ips` в v14 не работает — это наш enforcement.
7. **Временный тест без списания:** секрет `VPN_SKIP_CHARGE=1` (также `true`/`yes`/`on`) — create Hiddify идёт как обычно, Fleet charge и проверка баланса пропускаются. Выключить: `VPN_SKIP_CHARGE=0` / unset + redeploy. Не оставлять включённым навсегда.

Биллинг / IP-guard (cron или вручную), когда бот уже задеплоен:

```http
POST /functions/v1/intercity2-bot?task=vpn_billing
Header: x-i2-secret: <INTERCITY2_BILLING_SECRET>

POST /functions/v1/intercity2-bot?task=vpn_ip_guard
Header: x-i2-secret: <INTERCITY2_BILLING_SECRET>
```

Миграция `010_i2_vpn_ip_guard.sql` ставит pg_cron `i2-vpn-ip-guard` каждые 5 мин (нужны `private.settings.intercity2_bot_fn_url` + `intercity2_billing_secret`).

## Для сотрудника (админ-кабинет в том же боте)

Веб-CRM UI для этих операций **не делаем** — всё в Telegram.

### Как получить доступ
1. Владелец (или bootstrap) добавляет вас в whitelist таблицы `i2_staff` **по Telegram id и/или телефону** — тот же принцип, что `TELEGRAM_CHAT_ID` у balance-бота.
2. Bootstrap без UI (один раз в `private.settings`):
   - `intercity2_staff_telegram_ids` = `111111111,222222222` (через запятую)
   - `intercity2_staff_phones` = `+79001234567,+79007654321`
3. Дальше сотрудники с ролью **owner** добавляют других прямо в боте («👥 Сотрудники» → «➕ Добавить»).
4. Вход:
   - если ваш **Telegram id** уже в whitelist → `/start` сразу открывает админ-кабинет;
   - если в whitelist только **телефон** → отправьте контакт кнопкой, бот привяжет id к записи;
   - если вы ещё и водитель парка — будут обе клавиатуры (водитель + «🛠 Админ»).

### Кнопки сотрудника
Клавиатура:
- **📋 Очереди** / **🛠 Админ** — сводка и меню очередей
- **👥 Сотрудники** — whitelist
- **👤 Кабинет водителя** — только если есть привязка водителя
- **🚪 Выйти**

Внутри админ-экрана (inline):
- **📄 К подписи** — договоры со статусом «выдан»; кнопка **✅ Подписан**
- **📝 Запрошены** — договоры в процессе заполнения; карточка + при необходимости «подписан»
- **🔐 VPN проблемы** — отключённые подписки и причина
- **🕐 Смены** — активные смены; **⛔ Снять** если уже прошли 6 дней
- **👥 Сотрудники** — список; **➕ Добавить** (телефон или `tg:123` / числовой id); владелец может добавить владельца и убрать менеджера

Роли: `owner` (полный доступ к whitelist), `manager` (очереди и подпись договоров; добавляет менеджеров).

## Секреты и настройки (не коммитить, не печатать в чат)

### `private.settings` (Supabase)
| key | назначение |
|-----|------------|
| `intercity2_bot_token` | токен Telegram-бота Интерсити 2 |
| `intercity2_bot_webhook_secret` | `secret_token` для webhook |
| `intercity2_park_id` | опционально UUID парка в CRM, если имя не «Интерсити 2» |
| `intercity2_staff_telegram_ids` | bootstrap whitelist Telegram id через запятую |
| `intercity2_staff_phones` | bootstrap whitelist телефонов через запятую |
| `intercity2_bot_fn_url` | публичный URL Edge Function, напр. `https://<ref>.supabase.co/functions/v1/intercity2-bot` (cron IP-guard) |
| `intercity2_billing_secret` | копия `INTERCITY2_BILLING_SECRET` для `pg_cron` → `vpn_ip_guard` |
| `intercity2_vpn_ip_guard_cron` | `1`/`0` — вкл/выкл cron (по умолчанию вкл, если URL задан) |

### Env функции `intercity2-bot`
| переменная | назначение |
|------------|------------|
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | как у других функций |
| `VPN_PROVIDER` | `stub` (по умолчанию) или `hiddify` |
| `VPN_PANEL_URL` | origin панели (`https://intersity.ru`) **или** origin+admin path |
| `VPN_PANEL_ADMIN_PATH` | Hiddify **Proxy Path for Admins** (если URL без path). Обязателен для API |
| `VPN_PANEL_API_KEY` | **UUID админа** из admin-ссылки (`…/<admin_path>/<UUID>/admin/`). Это **не** «общий секретный ключ» из Settings |
| `VPN_PANEL_CLIENT_PATH` | Hiddify **Proxy Path for Clients** — для subscription URI `https://domain/<client>/<user_uuid>/` |
| `VPN_INBOUND_ID` | опционально id inbound/profile |
| `VPN_REMARK_PREFIX` | префикс в `comment` Hiddify для админки (по умолчанию `Intercity`); **не** попадает в title INCY |
| `VPN_PROFILE_TITLE` | бренд = поле `name` пользователя + сообщение бота + `#fragment` (по умолчанию `Интерсити VPN`) |
| `VPN_PACKAGE_DAYS` | срок пакета с выдачи/продления (по умолчанию `30`). После успешного `vpn_billing` бот PATCH `package_days`+`start_date` ещё на 30 дней |
| `VPN_USAGE_LIMIT_GB` | лимит GB (по умолчанию `1000`; **не 0** — Hiddify режет трафик). Строку usage в INCY: панель **Show Usage in Sublink = OFF** |
| `VPN_MAX_IPS` | поле в create/repair (`max_ips`/`ip_limit`, default 1). В Hiddify v14 **игнорируется** — см. IP-guard ниже |
| `VPN_IP_GUARD` | `1`/`0` — gateway + бан по IP (по умолчанию **вкл**, если есть секрет) |
| `VPN_IP_GUARD_SECRET` | HMAC для `?t=` на `vpn_sub` (если пусто — берётся `INTERCITY2_BILLING_SECRET`) |
| `VPN_IP_WINDOW_MINUTES` | окно уникальных IP (по умолчанию `1440` = 24 ч) |
| `VPN_IP_MAX` | порог бана (по умолчанию `1` → 2-й IP банит) |
| `VPN_IP_ROTATE_ON_BAN` | `1`/`0` — ротировать UUID в панели при бане (по умолчанию `1`) |
| `INTERCITY2_BOT_FN_URL` | опционально явный URL функции для сборки gateway-ссылок |
| `VPN_SKIP_CHARGE` | временно `1`/`true`/`yes`/`on` — не списывать 500 ₽ при «Получить VPN» (только тест). По умолчанию выкл. |
| `INTERCITY2_BILLING_SECRET` | секрет для `vpn_billing` / `vpn_ip_guard` / HMAC fallback |

**Имена / срок в INCY:** create шлёт `name=Интерсити VPN`, `package_days=30`, `usage_limit_GB=1000`, `start_date=сегодня`, `max_ips=1`/`ip_limit=1`. Tech-id только в `comment`. При «Показать ключ» бот ещё раз PATCH name/usage/days/max_ips (sync) и переписывает URI на gateway. Usage-строку в клиенте гасит панель (**Show Usage in Sublink = OFF**). См. `docs/intercity2-vpn-plan.md` §4b.

Hiddify Admin API v2: `POST https://<domain>/<ADMIN_PATH>/api/v2/admin/user/` с заголовком `Hiddify-API-Key: <ADMIN_UUID>`. Без admin path корень домена отдаёт decoy-сайт (не панель) → 404/HTML и ошибка «Не удалось создать VPN-ключ».

Пока нет реальной панели — оставляйте `VPN_PROVIDER=stub`. Заглушка **не выдаёт живые credentials** (URI с `127.0.0.1` / `stub.invalid`).

Интерфейс выдачи ключей: `vpn/types.ts` → `VpnIssuer`; реализации `vpn/stub.ts`, `vpn/hiddify.ts`; фабрика `vpn/index.ts`.  
Админ-кабинет: `staff.ts`.

## Что не трогаем
- `supabase/functions/driver-bot/` — старый бот водителей
- `bot.py` / `check_balances.py` — balance-бот
- Деплой и `setWebhook` в рамках этого PR не выполняются
