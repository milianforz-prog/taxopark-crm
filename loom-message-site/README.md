# Loom Message — публичный сайт (loom-message.ru)

Статический лендинг для согласования буквенного SMS-отправителя (SMS.ru / Beeline).

## Локальный просмотр

```bash
cd loom-message-site
python3 -m http.server 8080 --bind 127.0.0.1
```

Открыть: http://127.0.0.1:8080/

## Деплой на REG.RU (хостинг домена)

1. В панели REG.RU откройте хостинг, привязанный к `loom-message.ru`
   (сейчас NS: `ns1.hosting.reg.ru` / `ns2.hosting.reg.ru`).
2. Загрузите содержимое этой папки в корень сайта (`public_html` / `www`):
   - `index.html`
   - `styles.css`
3. Включите бесплатный SSL (Let's Encrypt) для `loom-message.ru` и `www`.
4. Проверьте: https://loom-message.ru — открывается лендинг с реквизитами ИП.

Подробный чеклист для Алексея: store docs `loom-message-site-checklist.md`.
