# StoryForge Studio

Студія сторіборду й промтів для AI-відео: тема / текст / URL статті + референс-картинка → сцени з хронометражем, закадровим текстом і промтами під обраний стиль → рендер через ваш відео-провайдер.

Інтерфейс англійською (промти для відеомоделей теж англійські). Мова закадрового тексту обирається окремо.

## Архітектура

```
src/
  core/            чиста логіка, без React і мережі
    types.ts       моделі даних
    styles.ts      5 стилів: system prompt, правила композиції, shot grammar, власний prompt-builder
    quality.ts     Draft / Standard / Cinema: роздільність, fps, shutter, обсяг промту
    storyboard.ts  планування таймінгу, beats, retime без API, перебудова промтів
    mock.ts        Demo-сценарист (детермінований, офлайн)
    cost.ts        оцінка токенів і вартості
  providers/
    openrouter.ts  платний виклик LLM (JSON storyboard) + безкоштовний /models для цін
    video.ts       універсальний адаптер відео-провайдера + mock-рендер
    extract.ts     URL → текст: proxy → r.jina.ai → direct → ручна вставка
  components/      UI (Source, Reference, Style, Timing, Timeline, SceneCard, Animatic, Settings, Confirm, Export)
  lib/storage.ts   localStorage з try/catch
proxy/
  worker.js        Cloudflare Worker: тримає ключі на сервері
  wrangler.toml
```

Потік такий. Вхід розбивається на план таймінгу (`planTiming`): кількість сцен, тривалості з кроком 0.5 с, beats (hook → context → development → turn → climax → resolution) і бюджет слів на сцену (~2.3 слова/с). Сценарист (Mock або OpenRouter) заповнює для кожної сцени `title`, `narration`, `visual` і `shot`. Потім **промт кожної сцени будується локально** білдером обраного стилю. Тому перемикання стилю, якості, аспекту чи картинки миттєво перебудовує промти без нових платних запитів. Зміна довжини робить локальний re-cut: зливає або ділить сцени й перераховує таймкоди. Вручну відредаговані промти позначаються 🔒 і при перебудові не перезаписуються.

## Логіка промтів за стилями

| Стиль | Порядок секцій промту | Ключові правила |
|---|---|---|
| Vibrant 3D Animation | Style → Performance → Character → Camera → Lighting (SSS, rim) → Depth → Motion (squash & stretch) → Render | емоція персонажа, shape language, shallow DOF |
| Documentary | Format → Subject & action → Environment → Camera → Light (natural) → Look → Technical → Sound cue | нічого не вигадувати, B-roll доводить текст |
| Cinematic Sci-Fi | Look → Scene → Camera (anamorphic) → Atmosphere → Light & colour → Motion → Technical | масштаб, haze, teal/orange |
| 2D Editorial Explainer | Style → Idea → Layout → Animation → Palette → Typography → Output → Transition | одна метафора на сцену, морфінг форм |
| Vintage Archival | Medium → Scene (period-accurate) → Camera → Film texture → Colour → Motion → Technical | епоха, 16mm grain, без анахронізмів |

Якість змінює структуру промту. **Draft** дає компактний абзац без міток. **Standard** дає марковані секції. **Cinema** додає технічний блок (shutter, grade, sensor) і рядок continuity з попередньою сценою. Референс-картинка додає рядок консистентності, сформульований під кожен стиль (стилізувати в 3D, лишити фото як є, спростити у flat vector тощо).

## OpenRouter і платні провайдери

- **Demo-режим** вмикається автоматично, коли немає ключа або proxy. Його також можна примусово ввімкнути в API & Billing. У цьому режимі мережевих платних запитів немає.
- Перед **кожним** платним викликом відкривається діалог: модель, оцінка токенів, оцінка в $, витрачено в сесії і ліміт сесії. Якщо ліміт буде перевищено, кнопка Confirm блокується.
- Фактична вартість береться з `usage.cost` OpenRouter (`usage: {include: true}`) і пишеться в Spend log.
- Ціни моделей підтягує кнопка **Prices** з публічного `GET /models`. Цей запит безкоштовний.
- Відео-провайдер має такий контракт (зручно зробити через n8n webhook, який мапить на fal.ai / Runway / Kling / Luma):
  ```
  POST endpoint { model, prompt, negative_prompt, duration, resolution, quality, aspect_ratio, fps, image?, scene_id }
  → { video_url }  або  { id, status } і далі GET endpoint/{id} → { status, video_url }
  ```

## Безпека ключів

Ключ у полі API key зберігається в `localStorage` і йде з браузера. Так нормально лише для локальних тестів на своїй машині. Для будь-якого публічного розміщення заповніть **Proxy URL** і не вводьте ключі в браузері: тоді ключі живуть лише в secrets воркера. Воркер перевіряє `ALLOWED_ORIGIN`, ріже `max_tokens` до `MAX_TOKENS_CAP` і обмежує `RATE_LIMIT_PER_MIN` запитів на IP (best-effort, у межах одного isolate). Для жорсткого ліміту додайте Cloudflare Rate Limiting rule.

## Деплой

- Фронт: Vercel, проєкт `storyforge-studio` (команда aivellostudio-4202), root directory `storyforge`, гілка з PR #4. Продакшн-URL: https://storyforge-studio-kappa.vercel.app
- Proxy: Cloudflare Worker, деплоїться вручну (див. нижче), бо потрібні твої ключі.

## Запуск (Windows, диск D)

```powershell
# 1. Скопіюйте папку storyforge з файлів проєкту в D:\Projects\storyforge
cd D:\Projects\storyforge
npm install
npm run dev            # http://localhost:5173

npm run build          # продакшн-білд у dist/  (можна залити на Netlify / Vercel / Cloudflare Pages)
npm run build:single   # один самодостатній HTML у dist-single/index.html
```

Потрібен Node.js 18+.

### Proxy (опційно, для продакшну)

```powershell
cd D:\Projects\storyforge\proxy
npx wrangler login
npx wrangler secret put OPENROUTER_KEY
npx wrangler secret put VIDEO_KEY
npx wrangler secret put VIDEO_ENDPOINT
# у wrangler.toml задайте ALLOWED_ORIGIN = "https://storyforge-studio-kappa.vercel.app"
npx wrangler deploy
```

Отриманий URL `https://storyforge-proxy.<акаунт>.workers.dev` вставте в поля Proxy URL (OpenRouter і Video) в API & Billing. Поля API key залиште порожніми.

## Обмеження

- Demo-сценарист шаблонний: у режимі «тема» пише англійською, у режимі «текст/URL» бере ключові речення з джерела. Справжній сценарій пише OpenRouter.
- Витягування URL: r.jina.ai є стороннім безкоштовним сервісом з лімітами, і URL сторінки йде до нього. Для чутливих посилань використовуйте свій proxy (`/extract`).
- Mock-рендер лише симулює прогрес. Реальних кліпів без відео-провайдера немає.
- Аніматик програє сторіборд у реальному таймінгу, з субтитрами й безкоштовним браузерним TTS.
