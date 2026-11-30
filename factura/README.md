# Factura Léman

Безкоштовний веб-застосунок для фрилансерів і дрібного бізнесу Романдії: **девіс (кошторис) і рахунок зі швейцарською QR-фактурою за 2 хвилини**, без реєстрації. Усі дані лишаються в браузері користувача (localStorage), сервера немає.

Не чат і не бот: звичайний сайт, який працює сам по собі й сам себе рекламує (на кожному PDF внизу є «Créé gratuitement avec Factura Léman»).

## Що вміє (v0.1)

- Devis і Facture, нумерація `D-2026-001` / `F-2026-001`, кнопка «Transformer en facture».
- QR-фактура за стандартом SIX v2.3: структуровані адреси (тип `S`), звичайний IBAN → `NON`, QR-IBAN → автоматична референція `QRR` (mod10). Перевірено: код зчитується, payload правильний.
- ПДВ 8,1 / 2,6 / 3,8 % або «Non assujetti», ціни з ПДВ або без, знижка, округлення до 5 сантимів.
- Логотип, збережені клієнти (автозаповнення), історія документів, резервна копія .json.
- PDF через друк браузера (A4, платіжна частина 210×105 мм унизу).
- Адаптивний (телефон), темна тема для редактора, документ завжди світлий.
- Pro: прибирає напис внизу документа. Код активації перевіряється офлайн (SHA-256).

## Файли

| Файл | Що це |
|---|---|
| `index.html` | Лендінг + застосунок (одна сторінка, SEO-мета, FAQ) |
| `app.js` | Логіка редактора, превʼю, історія, Pro |
| `swissqr.js` | Чисті функції QR-фактури (IBAN, mod10, payload) |
| `vendor/qrcode.js` | qrcode-generator 1.4.4 (MIT, Kazuhiko Arase), локально, без CDN |
| `config.js` | Назва, домен, Stripe Payment Link, хеші Pro-кодів |
| `_headers` | Суворий CSP для Netlify (нічого не йде назовні) |
| `test/` | `npm test`, тести QR-логіки на зразках SIX |

## Запуск локально

```bash
cd factura
npm test          # 6 тестів
npm run serve     # http://localhost:4173
```

## Деплой (найпростіше: Netlify, безкоштовно)

1. app.netlify.com → **Add new site → Import an existing project → GitHub** → репозиторій `aivello-studio`.
2. **Base directory:** `factura`, **Build command:** порожньо, **Publish directory:** `factura`.
3. Deploy. Отримаєш `*.netlify.app`.
4. Домен: купи `factura-leman.ch` (≈ CHF 10–15/рік, напр. Infomaniak) → Netlify → Domain settings → Add domain → прописати DNS, як покаже Netlify.
5. Якщо домен інший, заміни `factura-leman.ch` у `config.js`, `index.html` (canonical), `robots.txt`, `sitemap.xml`.

## Як увімкнути продаж Pro

1. Stripe Dashboard → **Payment Links → New** → продукт «Factura Léman Pro», CHF 39, разово або щорічно.
2. В «After payment» постав повідомлення: «Votre code arrive par e-mail sous 24 h».
3. Встав посилання в `config.js` → `proPaymentLink`.
4. Згенеруй коди: `npm run code -- 20` → код віддаєш клієнту, хеш кладеш у `proCodeHashes`, комміт → автодеплой.

Ключі Stripe у код **не потрібні**: Payment Link — це просто URL.

## Чесно про обмеження

- Pro-перевірка на клієнті: технічна людина може її обійти. Для MVP це нормально (платять за зручність і підтримку). Наступний крок: Netlify Function + Stripe webhook, який сам видає код.
- PDF робиться друком браузера; в Safari на iPhone «Enregistrer en PDF» ховається в меню «Partager».
- Перед масовим запуском зроби 1 реальний платіж за своєю QR-фактурою (TWINT/банк) і перевір у validator SIX: https://www.swiss-qr-invoice.org/validator/
