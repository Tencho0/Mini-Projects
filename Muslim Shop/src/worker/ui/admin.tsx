import type { FC, PropsWithChildren } from 'hono/jsx';
import { Icon } from './parts';

export type Notice = { good: boolean; text: string } | null;

const NAV = [['', 'Днес', 'today'], ['zayavki', 'Заявки', 'orders'], ['potrebiteli', 'Хора', 'users'], ['kursove', 'Курсове', 'film-strip'], ['statistika', 'Числа', 'numbers']] as const;

/** Рамката на всички страници под /admin. open: на телефон се вижда само избраното, без списъка. */
export const Shell: FC<PropsWithChildren<{ title: string; here?: (typeof NAV)[number][0]; open?: boolean }>> = ({ title, here, open, children }) => (
  <html lang="bg">
    <head>
      <meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <meta name="robots" content="noindex" /><title>{`${title} | Администрация`}</title>
      <link rel="icon" href="/icon.svg" type="image/svg+xml" />
      <link rel="stylesheet" href="/style.css" /><link rel="stylesheet" href="/admin.css" />
    </head>
    <body class={open ? 'ad open' : 'ad'}>
      <a class="skip" href="#main">Към съдържанието</a>
      <div class="shell">
        <header class="rail">
          <a class="brand" href="/admin">Администрация</a>
          <nav aria-label="Администрация">{NAV.map(([path, name, icon]) =>
            <a href={path ? `/admin/${path}` : '/admin'} aria-current={here === path ? 'page' : undefined}><Icon name={icon} />{name}</a>)}</nav>
          <div class="out"><a href="/">Към сайта</a><form method="post" action="/izhod"><button>Изход</button></form></div>
        </header>
        <main id="main" class="work">{children}</main>
      </div>
    </body>
  </html>
);

export const Refused: FC = () => (
  <Shell title="Няма достъп"><div class="pan"><h1>Тази страница е само за администратора</h1>
    <p class="gap">Влезте с администраторския Google акаунт.</p>
    <p class="gap"><a class="btn" href="/profil">Към профила</a></p></div></Shell>
);
