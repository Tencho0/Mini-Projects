import type { FC, PropsWithChildren } from 'hono/jsx';
import type { Env } from '../env';
import { raw } from 'hono/html';

export interface Site {
  origin: string;
  /** Пътят на страницата, без параметрите. */
  path: string;
  env: Env;
  user: { isAdmin: boolean } | null;
}

interface Props {
  site: Site;
  title: string;
  description?: string;
  /** Коя връзка от менюто е текущата. */
  here?: 'kursove' | 'za-nas' | 'vhod' | 'profil' | 'moite';
  scripts?: string[];
  /** Страници, които никога не бива да са в Google. */
  noindex?: boolean;
  /** Данни за броенето: само на страниците, които се броят. */
  count?: { viewId: string; courseId: number | null; source: string | null; /** Вместо „посещение“: входът и формата за поръчка. */ event?: 'login_seen' | 'order_form_seen' };
  jsonLd?: object[];
}

export const BRAND = 'Мюсюлмански магазин';
export const isPublic = (env: Env) => env.STAGE === 'production';

const channels = (env: Env) =>
  ([['TikTok', env.TIKTOK_URL], ['Facebook', env.FACEBOOK_URL], ['YouTube', env.YOUTUBE_URL]] as const).filter(([, url]) => url.startsWith('https://'));

/** След входа човекът се връща на курса или урока, от който е тръгнал. */
export const loginUrl = (site: Site) => (site.path.startsWith('/kursove/') ? `/vhod?next=${encodeURIComponent(site.path)}` : '/vhod');

export const OurChannel: FC<{ env: Env }> = ({ env }) => {
  const first = channels(env)[0];
  return first ? <a class="lk" href={first[1]} rel="noopener">нашия канал</a> : <>нашия канал</>;
};

export const Layout: FC<PropsWithChildren<Props>> = ({ site, title, description, here, scripts = [], noindex, count, jsonLd = [], children }) => {
  const { env } = site;
  const full = title.includes(BRAND) ? title : `${title} | ${BRAND}`;
  const hidden = noindex || !isPublic(env);
  const url = site.origin + site.path;
  return (
    <html lang="bg">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {hidden && <meta name="robots" content="noindex" />}
        {site.path === '/' && isPublic(env) && <meta name="google-site-verification" content="7pCXJGNW3aQL1bWiLm-tPd5L20hDyIknDNAbTRebKRA" />/* Search Console: без него губим достъпа. Не е тайна. */}
        <meta name="theme-color" content="#ffffff" />
        <title>{full}</title>
        {description && <meta name="description" content={description} />}
        {!noindex && <>
          <link rel="canonical" href={url} />
          <meta property="og:type" content="website" />
          <meta property="og:site_name" content={BRAND} />
          <meta property="og:locale" content="bg_BG" />
          <meta property="og:title" content={title} />
          {description && <meta property="og:description" content={description} />}
          <meta property="og:url" content={url} />
          <meta property="og:image" content={`${site.origin}/img/spodelyane.jpg`} />
          <meta name="twitter:card" content="summary_large_image" />
        </>}
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <link rel="preload" href="/fonts/onest-cyrillic.woff2" as="font" type="font/woff2" crossorigin="anonymous" />
        <link rel="stylesheet" href="/style.css" />
        {scripts.map((s) => <script type="module" src={s}></script>)}
        {/* „<“ се екранира, за да не може текст от базата да затвори елемента. */}
        {jsonLd.map((d) => <script type="application/ld+json">{raw(JSON.stringify({ '@context': 'https://schema.org', ...d }).replaceAll('<', '\\u003c'))}</script>)}
      </head>
      <body>
        <a class="skip" href="#main">Към съдържанието</a>
        <header class={site.user ? 'top u' : 'top'}>
          <div class="wrap">
            <a class="brand" href="/">{BRAND}</a>
            <nav class="m" aria-label="Основна">
              {!site.user?.isAdmin && <a href="/#kursove" aria-current={here === 'kursove' ? 'true' : undefined}>Курсове</a>}
              {site.user ? <>
                <a href="/moite-kursove" aria-current={here === 'moite' ? 'page' : undefined}>Моите курсове</a>
                <a href="/profil" aria-current={here === 'profil' ? 'page' : undefined}>Профил</a>
                {site.user.isAdmin && <a href="/admin">Администрация</a>}
              </> : <>
                <a href="/za-nas" aria-current={here === 'za-nas' ? 'page' : undefined}>За нас</a>
                {env.REGISTRATION_OPEN === '1' && <a class="in" href={loginUrl(site)} aria-current={here === 'vhod' ? 'page' : undefined}>Вход</a>}
              </>}
            </nav>
          </div>
        </header>
        <main id="main" data-view={count?.viewId} data-course={count?.courseId ? String(count.courseId) : undefined} data-source={count?.source ?? undefined} data-event={count?.event}>
          {children}
        </main>
        <footer>
          <div class="wrap">
            <a class="brand" href="/">{BRAND}</a>
            <div class="cols">
              <div><h2>Разгледай</h2><a href="/#kursove">Курсове</a><a href="/za-nas">За нас</a>
                {channels(env).map(([name, href]) => <a href={href} rel="noopener">{name}</a>)}</div>
              <div><h2>Помощ</h2><a href="/pomosht#kak-se-plashta">Как се плаща</a><a href="/pomosht#ne-tragva">Проблем с видеото</a><a href="/pomosht#pishete-ni">Пишете ни</a></div>
              <div><h2>Правна информация</h2><a href="/usloviya">Условия</a><a href="/poveritelnost">Поверителност</a><a href="/otkaz">Откажете се от договора тук</a></div>
            </div>
            <small>{!isPublic(env) && 'Пробна версия. '}Снимки: Unsplash.</small>
          </div>
        </footer>
      </body>
    </html>
  );
};
