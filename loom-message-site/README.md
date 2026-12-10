# Loom Message — публичный сайт (loom-message.ru)

Статический лендинг для согласования буквенного SMS-отправителя (SMS.ru / Beeline).

## Локальный просмотр

```bash
cd loom-message-site
python3 -m http.server 8080 --bind 127.0.0.1
```

Открыть: http://127.0.0.1:8080/

## Деплой на Netlify (рекомендуется для Beeline HTTPS)

См. Project store: `docs/loom-message-netlify.md`.

Кратко:

1. Создайте сайт в Netlify из GitHub `milianforz-prog/taxopark-crm` **или** CLI:
   `npx netlify-cli deploy --dir=loom-message-site --prod`
2. Publish directory: `loom-message-site` (есть `netlify.toml`).
3. Domain management → Add `loom-message.ru` + `www.loom-message.ru`.
4. В DNS регистратора:
   - **A** `@` → `75.2.60.5`
   - **CNAME** `www` → `<site>.netlify.app`
5. Дождитесь Netlify SSL (Let's Encrypt) → проверка без предупреждения сертификата.

## Деплой на REG.RU (текущий хостинг домена)

1. В панели REG.RU откройте хостинг, привязанный к `loom-message.ru`
   (NS: `ns1.hosting.reg.ru` / `ns2.hosting.reg.ru`).
2. Загрузите содержимое этой папки в корень сайта (`public_html` / `www`):
   - `index.html`
   - `styles.css`
3. Включите **доверенный** SSL (Let's Encrypt), не self-signed.
4. Проверьте: https://loom-message.ru — лендинг с реквизитами ИП, замок без ошибки.

Подробный чеклист: store docs `loom-message-site-checklist.md`.
