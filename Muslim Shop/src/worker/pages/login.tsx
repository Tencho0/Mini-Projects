import type { FC, PropsWithChildren } from 'hono/jsx';
import { EMAIL_ERROR, Field, MIN_PASSWORD, NoScript, PASSWORD_ERROR, PASSWORD_HINT, Submit } from '../ui/form';
import { Layout, type Site } from '../ui/layout';
import { CountNote } from '../ui/parts';

export type Start = 'vhod' | 'registratsia' | 'parola' | 'potvardi' | 'nova-parola' | 'nevaliden';
export type LinkKind = 'verifyEmail' | 'verifyAndChangeEmail' | 'recoverEmail' | 'resetPassword';

const CONFIRM: Record<Exclude<LinkKind, 'resetPassword'>, { title: string; text: string; button: string }> = {
  verifyEmail: { title: 'Потвърдете имейла си', text: 'Ако вие се регистрирахте при нас, натиснете бутона. Ако не сте, просто затворете страницата.', button: 'Потвърждавам' },
  verifyAndChangeEmail: { title: 'Потвърдете новия си имейл', text: 'Ако вие поискахте смяната, натиснете бутона. Ако не сте, просто затворете страницата.', button: 'Потвърждавам' },
  recoverEmail: { title: 'Връщане на стария имейл', text: 'Някой е сменил имейла на акаунта ви. Натиснете бутона, за да върнете стария. После ще си изберете нова парола.', button: 'Върни стария имейл' },
};

export const LoginPage: FC<{
  site: Site; start: Start; link: LinkKind | null; next: string; embedded: boolean; open: boolean;
  /** Само за обикновеното отваряне на входа: линковете от писмата и сменената парола не се броят. */
  visit?: { viewId: string; source: string | null };
}> = ({ site, start, link, next, embedded, open, visit }) => {
  const S: FC<PropsWithChildren<{ id: string; title: string }>> = ({ id, title, children }) => (
    <section data-s={id} hidden={id !== start}><h1 tabindex={-1}>{title}</h1>{children}</section>
  );
  const Fail: FC = () => <p class="srv" role="alert" hidden></p>;
  const Google: FC = () => embedded
    ? <p class="hint">За вход с Google отворете страницата в Chrome или Safari.</p>
    : <><p class="or">или</p>
      <button class="btn alt goog" type="button" data-google disabled><img src="/img/google-g.webp" width="22" height="22" alt="" />Вход с Google</button></>;
  const toOrder = /^\/kursove\/[^/]+\/zayavka$/.test(new URL(next).pathname);
  const confirm = CONFIRM[link && link !== 'resetPassword' ? link : 'verifyEmail'];
  return (
    <Layout site={site} title="Вход" here="vhod" noindex scripts={visit ? ['/auth/login.js', '/count.js'] : ['/auth/login.js']}
      count={visit && { ...visit, courseId: null, event: 'login_seen' }}>
      <div class="wrap auth">
        <div class="box" id="login" data-project={site.env.FIREBASE_PROJECT_ID} data-key={site.env.FIREBASE_API_KEY} data-next={next} data-start={start} data-link={link ?? undefined}>
          <NoScript />
          <S id="vhod" title="Вход">
            <p class="muted">Акаунтът пази курса ви и мястото, докъдето сте стигнали.</p>
            {toOrder && <p class="note">След входа продължавате към заявката за курса.</p>}
            <form data-form="vhod">
              <Fail />
              <Field id="im" label="Имейл" type="email" autocomplete="username" error={EMAIL_ERROR} />
              <Field id="pa" label="Парола" type="password" autocomplete="current-password" error="Напишете паролата си."><a class="lk tap" href="#parola">Забравена парола</a></Field>
              <div class="ch"><input type="checkbox" id="zap" name="zap" /><label for="zap">Запомни ме на това устройство за 30 дни</label></div>
              <Submit>Влез</Submit>
            </form>
            <Google />
            {open ? <p>Нямате акаунт? <a class="lk" href="#registratsia">Регистрирайте се</a></p>
              : <p class="hint">Регистрацията още не е отворена.</p>}
          </S>
          <S id="registratsia" title="Регистрация">
            <p class="muted">Нужни са само имейл и парола. Безплатният урок се гледа и без акаунт.</p>
            {!open && <p class="note">Регистрацията още не е отворена. Засега работи само за тестови адреси.</p>}
            {toOrder && <p class="note">После продължавате към заявката за курса.</p>}
            <form data-form="registratsia">
              <Fail />
              <Field id="rim" label="Имейл" type="email" autocomplete="username" error={EMAIL_ERROR} />
              <Field id="rpa" label="Парола" type="password" autocomplete="new-password" hint={PASSWORD_HINT} min={MIN_PASSWORD} error={PASSWORD_ERROR} />
              <Submit>Създай акаунт</Submit>
            </form>
            <Google />
            <p class="hint">Какви данни пазим, пише в <a class="lk" href="/poveritelnost">Поверителност</a>.</p>
            <p>Имате акаунт? <a class="lk" href="#vhod">Влезте</a></p>
          </S>
          <S id="pismo" title="Проверете пощата си">
            <p id="prashta">Изпратихме писмо до</p><p class="mail" data-mail></p>
            <p>Натиснете линка в него, за да потвърдите имейла си. Ако го няма, вижте и в папка „Спам“.</p>
            <p><button class="lk" type="button" id="pak">Прати пак</button> <span id="prat" role="status"></span></p>
            <p>Адресът е грешен? <a class="lk" href="#registratsia">Напишете го отново</a></p>
            <p>Потвърдихте го? <a class="lk" href="#vhod">Влезте</a></p>
          </S>
          <S id="potvardi" title={confirm.title}>
            <p>{confirm.text}</p>
            <form data-form="potvardi"><Fail /><Submit>{confirm.button}</Submit></form>
          </S>
          <S id="potvarden" title={link === 'verifyAndChangeEmail' ? 'Имейлът е сменен' : 'Имейлът е потвърден'}>
            <p>{link === 'verifyAndChangeEmail' ? 'Влезте с новия адрес и старата си парола. Курсовете ви са същите.' : 'Остава да влезете с него.'}</p>
            <p><a class="btn" href="#vhod">Продължи</a></p>
          </S>
          <S id="varnat" title="Старият имейл е върнат">
            <p>Сега сменете и паролата си, за да не влезе пак същият човек.</p>
            <p><a class="btn" href="#parola">Избери нова парола</a></p>
          </S>
          <S id="nevaliden" title="Линкът вече не работи">
            <p>Може да е използван или да е изтекъл. Ако вече сте го натиснали веднъж, просто влезте.</p>
            <p><a class="btn" href="#vhod">Към входа</a></p>
            <p>Нова парола? <a class="lk" href="#parola">Поискайте нов линк</a></p>
          </S>
          <S id="parola" title="Забравена парола">
            <p class="muted">Ще ви изпратим линк, с който да си изберете нова.</p>
            <form data-form="parola">
              <Fail />
              <Field id="fim" label="Имейл" type="email" autocomplete="username" error={EMAIL_ERROR} />
              <Submit>Изпрати линк</Submit>
            </form>
            <p><a class="lk tap" href="#vhod">Обратно към входа</a></p>
          </S>
          <S id="link" title="Проверете пощата си">
            <p>Ако има акаунт с този имейл, до няколко минути ще получите линк за нова парола:</p><p class="mail" data-mail></p>
            <p>Вижте и в папка „Спам“. <a class="lk" href="/pomosht#nyama-pismo">Писмото не идва</a></p>
          </S>
          <S id="nova-parola" title="Нова парола">
            <p class="muted">След смяната излизате от всички други устройства.</p>
            <form data-form="nova-parola">
              <Fail />
              <Field id="npa" label="Нова парола" type="password" autocomplete="new-password" hint={PASSWORD_HINT} min={MIN_PASSWORD} error={PASSWORD_ERROR} />
              <Submit>Запази и влез</Submit>
            </form>
          </S>
        </div>
        <img src="/img/mosque-light.webp" alt="Слънчева светлина през цветните прозорци на джамия" width="900" height="1350" loading="lazy" />
      </div>
      {visit && <CountNote />}
    </Layout>
  );
};
