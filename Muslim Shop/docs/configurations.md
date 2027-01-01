# Конфигурации

Всички настройки на външните услуги и на средата на едно място. Последна проверка: 1.01.2027.

**Правила за този файл**
- При всяка промяна в Cloudflare, Firebase или друга услуга се обновява и той.
- **Тук не се записват** пароли, тайни, токени, IBAN и лични имейли: хранилището в GitHub е публично. Собствениците на акаунтите са в `configurations.local.md`, който git пропуска.
- „Потвърдено“ значи, че стойността е прочетена от самата услуга, а не само зададена.

## 1. Накратко

| Услуга | Име | План | Състояние |
|---|---|---|---|
| Cloudflare, акаунт | Muslim Shop | Free, с включено R2 | Готов |
| Cloudflare D1 | `istorii-poc` | Free | Готова, с тестови данни |
| Cloudflare R2 | `istorii-poc-media` | Безплатна квота | Готово, 3 тестови файла |
| Cloudflare Worker | `istorii-poc` | Free | **Не е качен**, няма адрес |
| Firebase | `istorii-proba` | Spark, без карта | Готов, без настройките за адреса |
| Домейн | няма | | По-късен етап |

Всичко е за **пробата (PoC)**. Истинският сайт ще има отделни ресурси, които се добавят тук при създаването им.

## 2. Cloudflare

### 2.1. Акаунт и вход от компютъра

| Настройка | Стойност |
|---|---|
| Име | Muslim Shop |
| Account ID | `e244e472710dc7df123f9eeffe3e3bb9` |
| Wrangler профил | `muslim-shop` |
| Папки, вързани с профила | `poc/` и `src/` |
| Къде е входът | `%APPDATA%\xdg.config\.wrangler\config\muslim-shop.toml` (съдържа тайни, не се споделя) |

- **Внимание:** във всяка друга папка Wrangler използва профила `default`, който е **друг, личен акаунт**. Преди команда в нова папка: `npx wrangler whoami`.
- `account_id` е записан в `poc/wrangler.jsonc`, за да не може нищо да се качи в друг акаунт. Същото се прави и за `src/`.
- Нов компютър: `npx wrangler auth create muslim-shop`, после в папката `npx wrangler auth activate muslim-shop .`

### 2.2. D1 (база данни)

| Настройка | Стойност |
|---|---|
| Име | `istorii-poc` |
| Database ID | `f8a312a5-2200-454b-8715-e98d26c5c727` |
| Юрисдикция | `eu`, потвърдено. Задава се само при създаване |
| Регион | EEUR |
| Read replication | Изключена |
| Binding | `DB` |
| Миграции | `poc/migrations/`, приложена `0001_init.sql` |
| Данни | Измислени: 2 курса, 4 урока (`poc/seed/seed.sql`) |

### 2.3. R2 (видео и PDF)

| Настройка | Стойност |
|---|---|
| Име | `istorii-poc-media` |
| Юрисдикция | `eu`. Всяка команда иска `--jurisdiction eu` |
| Регион | EEUR |
| Клас | Standard |
| Публичен адрес `r2.dev` | **Изключен**, потвърдено |
| Собствен домейн | Няма, потвърдено |
| S3 ключове | Не сме създавали |
| Автоматично чистене | Прекъснати качвания се трият след 7 дни (по подразбиране) |
| Binding | `MEDIA` |
| Файлове | `proben-a/01/v1.mp4`, `proben-a/02/v1.mp4`, `proben-b/01/v1.mp4`: едно и също пробно видео, 120 MB всяко |

Качва се само с `npm run upload` от `poc/`. Командата отказва файл над 300 MB и общо над 5 GB. **Показателят на Cloudflare за заетото място закъснява:** скоро след качването още показваше 0 файла. Затова в `src/` командата помни и качените файлове в `uploads.json` и взема по-голямото число.

### 2.4. Worker

Настройките са в `poc/wrangler.jsonc`:

| Настройка | Стойност |
|---|---|
| Име | `istorii-poc` |
| `main` | `src/index.tsx` |
| `compatibility_date` | `2026-12-01` |
| `workers_dev` | `true` |
| `preview_urls` | `false` |
| Static assets | `./public` |
| Логове | Включени, без запис на отделните заявки (`invocation_logs: false`) |
| Име на акаунта в `workers.dev` | `muslim-shop` |

### 2.5. Променливи и тайни

| Име | Вид | Стойност |
|---|---|---|
| `FIREBASE_PROJECT_ID` | Променлива | `istorii-proba` |
| `FIREBASE_API_KEY` | Променлива, публична | Виж 3.1 |
| `REGISTRATION_OPEN` | Променлива | `"0"`: влизат само адресите в `TEST_EMAILS` |
| `TEST_EMAILS` | **Тайна** | Още не е зададена |
| `ADMIN_GOOGLE_ID` | **Тайна** | Още не е зададена |

Тайните се задават с `npx wrangler secret put <ИМЕ>`, а за локална работа са в `.dev.vars`, който git пропуска.

### 2.6. Сигурност и разходи на акаунта

| Настройка | Състояние |
|---|---|
| Вход в две стъпки | **Да се потвърди от собственика** |
| Известие за разходи на най-ниската сума | **Да се потвърди от собственика.** Само предупреждава, не спира |
| Workers Paid | Не се включва |

## 3. Firebase

### 3.1. Проект

| Настройка | Стойност |
|---|---|
| Име и Project ID | `istorii-proba` |
| Project number | `854366035228` |
| Публично име | `istorii-proba` |
| План | Spark, без карта |
| Уеб приложение | `poc-web`, без Hosting |
| Auth domain | `istorii-proba.firebaseapp.com` |
| Web API key | `AIzaSyDuc3w174jq5eWKdz4fCDE9Q-iUZ6AMxAU` |
| Имейл за поддръжка | Имейлът на собственика на проекта. Клиентите може да го видят при вход с Google |
| Конзола | <https://console.firebase.google.com/project/istorii-proba> |

Web API key не е тайна: той стои в страницата за вход и само показва кой е проектът. **Не се ограничава по адрес на сайт** в Google Cloud: сървърът ни го ползва без такъв адрес и всеки вход би спрял.

Изключени при създаването: Google Analytics, Gemini in Firebase и Google Developer Program. Приети са само условията на Firebase.

### 3.2. Authentication

| Настройка | Стойност |
|---|---|
| Email/Password | Включен |
| Email link (вход без парола) | Изключен |
| Google | Включен |
| Акаунти с един и същ имейл | Свързват се в един (по подразбиране) |
| Пароли | От 10 до 4096 знака, режим **Require**, без други изисквания. Потвърдено |
| Език на писмата | Български, потвърдено |
| Подател | `noreply@istorii-proba.firebaseapp.com`, без име на подателя |
| Връзка в писмата | Стандартната страница на Firebase |
| Разрешени домейни | `localhost`, `istorii-proba.firebaseapp.com`, `istorii-proba.web.app`. Потвърдено |
| Нови акаунти | **Разрешени** |
| Identity Platform и SMS | Не се включват |

Докато новите акаунти са разрешени, всеки с API ключа може да си създаде акаунт във Firebase. Това не дава достъп до сайта: сървърът пуска само адресите в `TEST_EMAILS`.

### 3.3. Остава, когато има адрес на сайта

1. Settings → Authorized domains: адресът на Worker.
2. Templates → Customize action URL: `https://<адрес>/akaunt`.
3. След създаване на тестовите акаунти: Settings → User actions, изключване на създаването на нови акаунти.

### 3.4. Истинският проект

| Настройка | Стойност |
|---|---|
| Име и Project ID | `muslim-shop-stories` |
| Project number | `284323445082` |
| Публично име | „Мюсюлмански магазин“ |
| План | Spark, без карта. Без Google Analytics и Gemini |
| Уеб приложение | `site-web`, без Hosting |
| Web API key | `AIzaSyAeRjEFgl8A3-iGxNh5_vt8nvArmjKTsZ4` |
| Вход | Email/Password и Google. Без вход с линк |
| Пароли | От 10 до 4096 знака, режим **Require** |
| Разрешени домейни | `istorii.muslim-shop.workers.dev` и трите по подразбиране |
| Писма | На български, подател „Мюсюлмански магазин“, отговор до имейла за контакт (за потвърждаването на имейл) |
| Връзка в писмата | Стандартната страница на Firebase. Собствен адрес (`/akaunt`) Google отказва за този проект: `EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED` |

## 4. Правила в кода

| Правило | Стойност | Къде |
|---|---|---|
| Сесия без „Запомни ме“ | До 24 часа | `poc/src/lib/session.ts` |
| Сесия със „Запомни ме“ | 30 дни | същото |
| Сесия на администратор | 12 часа | същото |
| Бисквитка | `__Host-s` | същото |
| Най-стар вход във Firebase, който приемаме | 5 минути | `poc/src/app.tsx` |
| Най-голям файл / общо в R2 | 300 MB / 5 GB | `poc/scripts/upload-video.mjs` |

## 5. Нулев разход

Правилото е: **нито стотинка**. Лимитите и източниците им са в [техническата спецификация](technical-specification.md), раздел 10.

- **R2 е единствената услуга, която може да таксува.** Безплатни са 10 GB, 1 млн. операции за запис и 10 млн. за четене на месец.
- Workers, D1 и Firebase Spark спират при лимита и не таксуват.
- Не се включват: Workers Paid, `r2.dev`, S3 ключове, клас Infrequent Access, Firebase Blaze и Identity Platform.

## 6. GitHub

| Настройка | Стойност |
|---|---|
| Хранилище | `Tencho0/Mini-Projects`, **публично** |
| Клон | `muslim-shop-design` |
| Извън git | `node_modules/`, `.wrangler/`, `.dev.vars`, `seed/media/`, `public/login.js`, `public/auth/`, `docs/configurations.local.md` |

## 7. Истинският сайт (`src/`)

**Пробната среда е качена на 31.12.2026** в акаунта „Muslim Shop“: Worker, база и хранилище в ЕС, 10 урока, пробно видео за „Адем“ и измислени данни за плащане. Регистрацията и поръчките са затворени, търсачките не я показват, но страниците се отварят от всеки с адреса. **Истинската среда е качена на 1.01.2027** на <https://istorii.muslim-shop.workers.dev>, с истинското видео и текстове за „Адем“ и текстовете за „Нух“. Регистрацията и продажбите са отворени, а „Условия“ и „Поверителност“ са означени като чернови по решение на собственика. `wrangler.jsonc` описва и двете, `staging` (Worker `istorii-proba`, D1 `shop-staging`, R2 `shop-media-staging`) и `production` (Worker `istorii`, D1 `shop`, R2 `shop-media`). Черновите не спират `npm run deploy` и `npm run sales`. Стъпките са в [opening-checklist.md](opening-checklist.md).

| Настройка | Стойност |
|---|---|
| Worker | `istorii-local`, нарочно различно от истинския `istorii` |
| D1 | `shop-local`, **не е създадена** (`database_id: local-only`) |
| R2 | `shop-media-local`, юрисдикция `eu`, **не е създадено** |
| `STAGE` | `test`: скрит от Google, с бележка най-долу. Истинският сайт е `production` |
| `CONTACT_EMAIL` | `muslim.shop.stories@gmail.com`, публичният имейл на магазина |
| `TIKTOK_URL`, `FACEBOOK_URL`, `YOUTUBE_URL` | Празни. Празен адрес не се показва |
| Събития на ден | До 10 000 опита, после записването спира. Разделите и въпросите спират на 5 000 (`worker/domain/events.ts`) |
| `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY` | Пробният проект `istorii-proba` от раздел 3. Истинският сайт ще има отделен |
| `REVOLUT_TAG`, `BIC` | По желание. Стои само в `.dev.vars`, а в облака е тайна. Празно: само банков превод |
| `PAYEE_NAME`, `IBAN` | В `wrangler.jsonc` са измислени, а истинските стоят само в `.dev.vars`. В облака са **тайни**, защото хранилището е публично |
| Нощна задача | Всеки ден в 02:00 UTC (`triggers.crons`): изтекли заявки и стари лични данни |
| Резервни копия | `npm run backup`, в `src/backups/`, извън git, шифровани с парола на собственика |
| Таван на качените файлове | 5 GB за `production`, 0,5 GB за `staging` |
| `REGISTRATION_OPEN` | `0`: влизат само адресите в `TEST_EMAILS`, а „Вход“ не се показва в менюто. `1` отваря регистрацията за всички |
| `TEST_EMAILS` | Тайна. Локално е в `src/.dev.vars`, извън git. **Празна** |
| `ADMIN_GOOGLE_ID` | Тайна. Номерът на Google акаунта на администратора. **Празна.** Как се намира: `src/README.md` |
| Сесии и вход | Същите правила като в раздел 4. Кодът е в `src/worker/lib/session.ts` и `src/worker/routes/account.tsx` |

### Google Search Console

Собственост `https://istorii.muslim-shop.workers.dev/` в профила на имейла за контакт, от 1.01.2027. Потвърдена е с meta код в началната страница (`worker/ui/layout.tsx`), който трябва да остане. Картата на сайта е `/sitemap.xml`.

## 8. Отворени настройки

- [ ] Вход в две стъпки за Cloudflare и за Google акаунта на Firebase
- [ ] Известие за разходи в Cloudflare
- [x] Име на акаунта в `workers.dev`: `muslim-shop`
- [ ] `TEST_EMAILS` и `ADMIN_GOOGLE_ID`
- [ ] Трите настройки от 3.3
- [ ] Имейл за контакт и адресите на трите канала
- [x] Отделни D1, R2 и Firebase проект за истинския сайт
- [ ] `ADMIN_GOOGLE_ID` за истинския сайт, след първия вход с Google

## 9. История

| Дата | Промяна |
|---|---|
| 31.12.2026 | Вързан Wrangler профил `muslim-shop`; създадени D1 `istorii-poc` и R2 `istorii-poc-media` в ЕС; качени тестови данни |
| 31.12.2026 | Създаден Firebase проект `istorii-proba`; включен вход с имейл и с Google; правила за пароли; писма на български |
| 31.12.2026 | Качена пробната среда: `shop-staging`, `shop-media-staging`, Worker `istorii-proba` |
| 1.01.2027 | Качена истинската среда: `shop`, `shop-media`, Worker `istorii`, Firebase `muslim-shop-stories`. Тайни: `PAYEE_NAME`, `IBAN`, `BIC`, `REVOLUT_TAG` |
