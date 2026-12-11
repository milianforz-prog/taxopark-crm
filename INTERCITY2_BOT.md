# Бот парка «Интерсити 2»

Отдельный Telegram-бот (не путать с `@…` driver-bot и balance-ботом).  
Код: `supabase/functions/intercity2-bot/`.  
Миграции: `005`…`012` (в т.ч. `012_intercity2_shift_daily_billing.sql`).

## Для водителя

### Вход и выбор режима
1. `/start` → **🆕 Новый водитель** / **✅ Уже работаю**.
2. **Новый водитель**:
   - ФИО; **город** (СПб / Москва / другой); тип занятости; телефон Яндекс Про; ВУ;
   - заявка уходит **админу и сотрудникам** (город сохраняется);
   - в Fleet/парк — **только после подтверждения** («🆕 Заявки в парк» → «✅ В парк»),
     с условиями работы **3%** (`3 проц` в Диспетчерской);
   - затем кабинет смены; трудовой договор — позже по кнопке.
3. **Уже работаю**: телефон Яндекс Про текстом (или контакт) → кабинет
   (привязка **без** смены условий на 6%/8% и **без** выбора города).
4. PDF договора — нормальный текст с кириллицей (+ Word).

### Авто по госномеру
- В кабинете: **«🚗 Добавить / сменить авто по номеру»**.
- Бот ищет машину в Fleet парка (`POST /v1/parks/cars/list` по тексту номера).
- Если найдена — класс из каталога Яндекс Про СПб → `car-bindings` + CRM `drivers.car_*`.
- Если **нет в парке** — мастер создания: марка/модель (каталог) → год → цвет → VIN → СТС →
  КПП → топливо → `POST /v2/parks/vehicles/car` → bind → класс из каталога.

### Смена
- В кабинете: включить / отключить смену.
- При **«🛒 Включить смену»** водитель сначала **выбирает город** (СПб / Москва / другой → СПб),
  затем **авто** (привязанное или поиск по госномеру) →
  цена берётся автоматически по **классу** авто из каталога СПб
  (эконом / комфорт / комфорт+ / бизнес / премьер / ультима) — задаёт админ в боте.
- Перед оплатой авто привязывается к профилю в Fleet.
- **Условия работы (Fleet `work_rule_id`):**
  - включение смены (после оплаты) → **СПб/другой 6%** (`6 смена`) или **Москва 8%** (`8 смена`);
  - отключение смены (водителем или сотрудником) → **3%** (`3 проц`);
  - новые водители всегда стартуют на **3%** (город в анкете на % до смены не влияет).
  - привязка «Уже работаю» условия **не** меняет.
- Смена из бота — `source=bot` (ежедневный cron); импорт/диспетчер — `source=import`
  (бот не автосписывает).
- **Биллинг (`source=bot`, `status=active`):** день 1 — при «Включить смену»; далее
  каждый день в **00:00 Europe/Moscow** **без лимита 6 дней**, пока смена не выключена.
  `ended` / `source=import` (без `next_charge_at`) — бот не списывает.
  Повторное «Включить смену» — `charge_count` и `next_charge_at` с нуля.
  Пачка cron: `.limit(500)` (раньше 100 резало due-набор).
- Списания смены могут уводить баланс **до −8000 ₽** включительно.
- Баланс **ниже −8000 ₽** (или списание увело бы ниже) → смена завершается,
  бот просит пополнить, условия → **3%**.
- Ошибка списания → смена завершается (`ended_reason`), условия → **3%**.
- Отключить **нельзя раньше 6 оплаченных дней** (`charge_count < 6`); после 6 — в любой день.

```http
POST /functions/v1/intercity2-bot?task=shift_billing
Header: x-i2-secret: <секрет billing или webhook>
```

Cron `i2-shift-billing`: `0 21 * * *` UTC (= 00:00 МСК).

### Трудовой договор
1. Кнопка «📄 Трудовой договор» (или выбор «Новый водитель»).
2. Бот собирает: ФИО, гражданство, дата рождения, паспорт, место рождения, ИНН, СНИЛС, адрес.
3. Даты договора: старт — сегодня (МСК), конец — через год.
4. Работодатель: **ООО «АВТОСИЛА»**, оклад **40 000 ₽**, должность водитель такси.
5. Водителю уходят **картинка-превью**, **Word (.docx)** и **PDF**.
6. Статусы: `requested` → `issued` → `signed`. Подпись/печать в боте нет.
7. Статус «подписан» ставит **сотрудник в админ-кабинете**.

Шаблон: `supabase/functions/intercity2-bot/assets/contract-template.pdf`.

### VPN
1. Кнопка «🔐 Получить VPN» → сообщение **подтверждения платежа** (сумма, баланс до/после) → «✅ Оплатить».
2. После оплаты — отдельный чек «Платёж подтверждён», затем ключ Hiddify/VLESS; **249 ₽**/мес, автопродление ~раз в 30 дней.
3. «Уже работаю» — сразу; новым — после «подписан».
4. Нехватка баланса → доступ отключается, в боте видна причина.

```http
POST /functions/v1/intercity2-bot?task=vpn_billing
Header: x-i2-secret: <секрет billing или webhook>
```

## Для сотрудника (админ в том же боте)

Веб-CRM UI для этих операций **не делаем**.

### Доступ
Whitelist `i2_staff` по Telegram id и/или телефону. Bootstrap в `private.settings`:
- `intercity2_staff_telegram_ids`
- `intercity2_staff_phones`

### Кнопки
- **📋 Очереди** / **🛠 Админ** — компактная сводка (роль + 3–4 ключевых числа)
- **👥 Сотрудники**
- **👤 Кабинет водителя** — если есть привязка водителя
- **🚪 Выйти**

Inline — **5 разделов** (`SM|q/d/f/s/t`):
- **📋 Очереди** — заявки, new/existing, договоры к подписи/запрошены, VPN (нулевые только здесь)
- **🚕 Водители** — все / на линии live / смены бота / тарифы
- **💰 Финансы** — отчёты xlsx, рефералка, цены смен, разовое списание по %
- **🔄 Синк** — синк Fleet, импорт смен «6 смена»
- **👥 Команда** — whitelist сотрудников

Вложенные действия: approve заявки (+ **3000 ₽** с new), реф. deep-link
`t.me/<bot>?start=ref_<code>` (Маша: `masha` / +79627049891), live Fleet online,
`partner_service_manual` при разовом списании по %.

Реферальный бонус сотруднику **не** начисляется сразу при approve: создаётся
`i2_referral_payouts` со статусом `pending` («в ожидании»). Зачисление на
`bonus_balance` / ledger — когда баланс водителя снова **≥ 0** (долг подключения
покрыт). Проверка: `refresh()` водителя + cron `?task=referral_settle` каждые 15 мин.

Миграции: `014_intercity2_referral_fee_reports.sql`, `015_intercity2_referral_payout_pending.sql`.

### Отчёты утро / вечер
В 09:00 и 21:00 МСК (cron) всем активным сотрудникам с `telegram_id`:
сколько сейчас на смене; сколько отключилось за ~12 ч и почему (водитель / сотрудник).

Ручной вызов:

```http
POST /functions/v1/intercity2-bot?task=shift_report
Header: x-i2-secret: <секрет billing или webhook>
```

## Переписка с диспетчером + agent inbox (TP-94 / TP-102 / TP-106 / TP-108)

Водитель: «💬 Связаться с диспетчером» → `i2_messages`. Staff отвечает в том же боте.
Агент/Project: pull `?task=dispatch_inbox|dispatch_thread|dispatch_reply|dispatch_mark`
(header `x-i2-secret`) или push на webhook из settings. Деньги/деструктивный Fleet
этот контур сам не трогает. How-to: Project `docs/intercity2-dispatch-agent-inbox.md`.
Скрипт: `scripts/i2-dispatch-inbox.sh`. Миграция inbox: `019_i2_dispatch_agent_inbox.sql`.

TP-106: на inbound Edge сразу шлёт first-ack «от диспетчера» (без `answered_at`),
потом webhook будит Automation для полного `dispatch_reply`. Kill-switch:
`I2_DISPATCH_AUTO_ACK=0` / `intercity2_dispatch_auto_ack=0`. Backup poller:
`?task=dispatch_stale_ack&older_than_sec=30`.

TP-108: важные запросы (позвонить/связаться, выключить смену, цены/списания/тарифы)
→ `i2_staff_approvals` + staff push «⚠️ На согласование» с ✅/❌.
Обычный чат по-прежнему auto-ack. Деньги/ops только после Confirm
(`event=staff_approval_confirmed`); Reject → вежливый отказ водителю.
Миграция: `021_i2_staff_approvals.sql`.

## Секреты и настройки (не коммитить, не печатать в чат)

### `private.settings`
| key | назначение |
|-----|------------|
| `intercity2_bot_token` | токен бота |
| `intercity2_bot_webhook_secret` | `secret_token` webhook (+ запасной секрет для cron-задач) |
| `intercity2_billing_secret` | опционально: секрет для `vpn_billing` / `shift_billing` / `shift_report` / `referral_settle` / dispatch_* |
| `intercity2_bot_fn_url` | URL Edge Function для pg_cron (отчёты, биллинг смен, settle рефералок) |
| `intercity2_park_id` | опционально UUID парка |
| `intercity2_staff_telegram_ids` / `intercity2_staff_phones` | bootstrap whitelist |
| `intercity2_dispatch_webhook_url` | optional POST URL (Cursor Automation / Slack / ntfy) |
| `intercity2_dispatch_webhook_token` | Bearer / X-Automation-Key для webhook |
| `intercity2_dispatch_agent_notify` | `0` — выключить push (pull API остаётся) |
| `intercity2_dispatch_auto_ack` | `0` — выключить Edge first-ack (TP-106) |

### Env функции `intercity2-bot`
| переменная | назначение |
|------------|------------|
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | как у других функций |
| `VPN_PROVIDER` | `stub` или `hiddify` |
| `VPN_PANEL_URL` / `VPN_PANEL_API_KEY` / `VPN_INBOUND_ID` | панель VPN |
| `VPN_REMARK_PREFIX` | префикс имени клиента |
| `INTERCITY2_BILLING_SECRET` | секрет задач billing/report (или webhook secret) |
| `I2_DISPATCH_WEBHOOK_URL` / `I2_DISPATCH_WEBHOOK_TOKEN` / `I2_DISPATCH_AGENT_NOTIFY` | override push-настроек agent inbox |
| `I2_DISPATCH_AUTO_ACK` | `0` — выключить Edge first-ack |

## Что не трогаем
- `supabase/functions/driver-bot/`
- `bot.py` / `check_balances.py`
