import type { FC } from 'hono/jsx';
import { Layout, type Site } from '../ui/layout';

export const NotFound: FC<{ site: Site }> = ({ site }) => (
  <Layout site={site} title="Няма такава страница" noindex>
    <div class="wrap legal"><h1>Няма такава страница</h1>
      <p>Адресът може да е сгрешен или страницата да е преместена.</p>
      <p class="acts"><a class="btn" href="/">Към началото</a><a class="btn alt" href="/pomosht">Помощ</a></p></div>
  </Layout>
);

export const Trouble: FC<{ site: Site }> = ({ site }) => (
  <Layout site={site} title="Временен проблем" noindex>
    <div class="wrap legal"><h1>Имаме временен проблем</h1>
      <p>Опитайте след малко или ни пишете на <a class="lk" href={`mailto:${site.env.CONTACT_EMAIL}`}>{site.env.CONTACT_EMAIL}</a>.</p>
      <p class="acts"><a class="btn" href={site.path}>Опитай пак</a></p></div>
  </Layout>
);
