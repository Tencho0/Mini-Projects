# Proof of Concept

Проверява дали Cloudflare Workers, D1, R2 и Firebase Authentication работят заедно: вход, защитено MP4 видео и права по курсове. Само измислени данни. Това не е началото на `production`, но модулите в `src/domain` и `src/lib` са писани, за да се пренесат.

## Състояние

| Част | Локално | В облака |
|---|---|---|
| Проверка на токен, сесии, права, администратор | Минава | **Не е пробвано** |
| MP4 с Range от частен R2 | Минава | **Не е пробвано** |
| Екран за вход, 360 px | Зарежда се | **Нужен е Firebase проект** |
| Регистрация, писма, нова парола, Google | **Не може локално** | **Не е пробвано** |
| Квоти, CPU, TikTok | **Не може локално** | **Не е пробвано** |

## Измерено локално (31.12.2026)

- 76 автоматични теста минават, включително проверките за нулев разход. При пет нарочно развалени защити точно техните тестове падат.
- 10-минутно видео от 120 MB в Chromium: 1 заявка при пускане и по 1 за всяко превъртане. Safari не е мерен и обикновено прави повече.
- Worker: 38 KB компресиран (лимитът на Free е 3 MB). `login.js` с Firebase SDK: 40 KB компресиран, зарежда се само за вход.
- Ключовете на Google за проверка на токени се зареждат от JWK адреса.
- CSP пропуска заявките към Firebase. Прозорецът за Google не е стигал до истински вход.
- Firebase SDK не оставя токени в браузъра. Създава празна техническа база `firebase-heartbeat-database`, която се споменава в текста за поверителност.

## Пускане локално

```bash
npm install
npm test
ffmpeg -f lavfi -i "testsrc2=s=1280x720:r=25:d=600" -f lavfi -i "sine=f=220:d=600" -c:v libx264 -b:v 1500k \
  -maxrate 1500k -bufsize 3000k -pix_fmt yuv420p -c:a aac -movflags +faststart seed/media/long.mp4
npx wrangler d1 migrations apply DB --local
npx wrangler d1 execute DB --local --file seed/seed.sql
npm run upload -- seed/media/long.mp4 proben-a/01/v1.mp4 --local
npm run dev
```

Командата за качване се повтаря за `proben-a/02` и `proben-b/01`.

## Какво трябва да направи собственикът

**Cloudflare**

1. Акаунт „Muslim Shop“ с включено R2 (готово).
2. От папка `poc`: `npx wrangler auth create muslim-shop`, в браузъра се избира акаунтът „Muslim Shop“. После `npx wrangler auth activate muslim-shop .` връзва входа само с тази папка.
3. Номерът на акаунта се записва като `account_id` в `wrangler.jsonc`, за да не може нищо да се качи в друг акаунт.
4. Budget alert на най-ниската сума. Не се включват Workers Paid, публичен достъп до R2 и S3 ключове.

**Firebase** (console.firebase.google.com, план Spark, без Google Analytics)

1. Нов проект с неутрално име: то се вижда в адреса на подателя на писмата.
2. Authentication → Sign-in method: включване на Email/Password и Google.
3. Settings → Password policy: поне 10 знака, режим Require.
4. Settings → Authorized domains: адресът на Worker, след първото качване.
5. Templates: език български и action URL `https://<адрес>/akaunt`.
6. Project settings: Project ID и Web API key. Те не са тайни.

## Качване

```bash
npx wrangler d1 create istorii-poc --jurisdiction eu      # полученият database_id влиза в wrangler.jsonc
npx wrangler r2 bucket create istorii-poc-media --jurisdiction eu
# FIREBASE_PROJECT_ID и FIREBASE_API_KEY също се попълват в wrangler.jsonc
npx wrangler d1 migrations apply DB --remote
npx wrangler d1 execute DB --remote --file seed/seed.sql
npm run upload -- seed/media/long.mp4 proben-a/01/v1.mp4      # отказва над 5 GB общо
npx wrangler secret put TEST_EMAILS        # тестовите адреси, разделени със запетая
npm run build:login && npx wrangler deploy
npx wrangler tail                          # показва google_id при първия вход с Google
npx wrangler secret put ADMIN_GOOGLE_ID
```

След записването на `ADMIN_GOOGLE_ID` администраторът излиза и влиза отново с Google.

**Затворена регистрация.** Докато `REGISTRATION_OPEN` е `"0"`, сесия получават само адресите в `TEST_EMAILS`. Някой все пак може да създаде акаунт направо във Firebase, защото API ключът е публичен. Затова след създаването на тестовите акаунти регистрацията се спира и там: Authentication → Settings → User actions (`disabledUserSignup`).

## Почистване след пробата

`npx wrangler delete`, после изтриване на D1 базата, R2 bucket и Firebase проекта.
