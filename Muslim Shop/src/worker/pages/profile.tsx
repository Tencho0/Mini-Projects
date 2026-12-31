import type { FC } from 'hono/jsx';
import type { Course } from '../db/courses';
import { freeLesson } from '../db/courses';
import type { MyOrder } from '../db/orders';
import type { MyCourse } from '../domain/library';
import type { OrderState } from '../domain/orders';
import type { Session } from '../lib/session';
import { date, price } from '../lib/text';
import { EMAIL_ERROR, Field, Fold, MIN_PASSWORD, NoScript, PASSWORD_ERROR, PASSWORD_HINT, Submit } from '../ui/form';
import { Layout, type Site } from '../ui/layout';
import { StepTitle, countText, stepButton } from '../ui/library';
import { Cover, FreeButton, Icon, about, courseUrl, lessonUrl } from '../ui/parts';

/** За администрацията: записаното състояние. */
export const ORDER_STATUS: Record<string, { text: string; tone: string }> = {
  awaiting_payment: { text: 'Чакаме плащането ви', tone: 'wt' }, paid: { text: 'Платена', tone: 'ok' },
  cancelled: { text: 'Отменена', tone: 'muted' }, refunded: { text: 'Върната сума', tone: 'muted' },
};
/** За човека: какво значи това за него. */
const STATE: Record<OrderState, { text: string; tone: string }> = {
  waiting: { text: 'Чакаме плащането ви', tone: 'wt' }, ready: { text: 'Достъпът е готов', tone: 'ok' }, stopped: { text: 'Достъпът е спрян', tone: 'muted' },
  cancelled: { text: 'Отменена', tone: 'muted' }, refunded: { text: 'Сумата е върната', tone: 'muted' },
};

/** Докъде е стигнал човекът в курса, който гледа. */
const Continue: FC<{ course: MyCourse; now: number }> = ({ course: c, now }) => {
  const l = c.step.watch;
  return (
    <div class="cont"><Cover course={c} />
      <div><h2><StepTitle step={c.step} now={now} /></h2><p>{countText(c, now)}</p>
        <div class="dots" aria-hidden="true">{c.lessons.map((x) => <i class={x.state === 'watched' ? 'd' : x.state === 'started' ? 'n' : undefined}></i>)}</div>
        {l ? <a class="btn" href={lessonUrl(c, l)}><Icon name="play" />{stepButton(l)}</a> : <a class="btn" href="/moite-kursove">Към моите курсове</a>}</div></div>
  );
};

export const Profile: FC<{ site: Site; me: Session; orders: MyOrder[]; course: Course | undefined; mine: MyCourse | undefined; now: number }> = ({ site, me, orders, course, mine, now }) => {
  const free = course && freeLesson(course);
  const mail = site.env.CONTACT_EMAIL;
  const until = me.isAdmin ? 'Администраторският вход трае до 12 часа'
    : me.remember ? `Оставате влезли до ${date(me.expiresAt, now)}` : 'Излизате, щом затворите браузъра, или най-късно след 24 часа';
  return (
    <Layout site={site} title="Профил" here="profil" noindex scripts={['/auth/profile.js']}>
      <section class="sky">
        <div class="wrap ph g hi">
          <div><h1>Профил</h1><p class="mail">{me.email}</p></div>
          {mine ? <Continue course={mine} now={now} /> : course && orders.some((o) => o.state === 'waiting') ? <div class="cont"><Cover course={course} />
            <div><h2>Курсът ви чака</h2><p>Отваряме го, щом преводът пристигне.{free && ' Дотогава гледайте безплатния урок.'}</p>{free && <a class="btn alt" href={lessonUrl(course, free)}>Гледай урока</a>}</div></div>
            : course && free && <div class="cont"><Cover course={course} />
            <div><h2>Започнете с една история</h2><p>Първият урок е безплатен и трае {about(free)}.</p><FreeButton course={course} /></div></div>}
        </div>
      </section>
      <div class="wrap">
        <section class="row"><h2>Заявки</h2>
          <div class="gaps">{orders.length === 0
            ? <><p>Още нямате заявки. {course?.salesOpen ? 'Когато поръчате курс, тук ще виждате кода и докъде е стигнало плащането.' : 'Поръчките още не са отворени.'}</p>
                {course && <p><a class="lk tap" href={courseUrl(course)}>Виж курса</a></p>}</>
            : orders.map((o) => {
              const s = STATE[o.state], waiting = o.state === 'waiting', url = `/zayavka/${o.code}`;
              return <div class={`pcard${waiting ? ' wait' : ''}`}>
                <div class="hd"><h3>{o.course}</h3><span class={s.tone}>{s.text}</span></div>
                <dl><div><dt>Код</dt><dd>{o.code}</dd></div><div><dt>Сума</dt><dd>{price(o.amountCents)}</dd></div><div><dt>Подадена на</dt><dd>{date(o.createdAt, now)}</dd></div></dl>
                {waiting ? <><p>Преведете сумата до {date(o.expiresAt, now).replace(/\.$/, '')}. Ако вече сте го направили, не е нужно нищо повече.</p>
                  <p><a class="btn" href={url}>Виж данните за превод</a></p></> : <p><a class="lk tap" href={url} aria-label={`Виж заявката с код ${o.code}`}>Виж заявката</a></p>}
              </div>;
            })}</div>
        </section>
      </div>
      <div class="wrap acc2" id="account" data-project={site.env.FIREBASE_PROJECT_ID} data-key={site.env.FIREBASE_API_KEY} data-email={me.email} data-remember={me.remember ? '1' : undefined}>
        <section class="row"><h2>Вход и сигурност</h2>
          <div><NoScript />
            <ul class="set" role="list">
              <Fold title="Имейл" note={me.email} open="Смени">
                <form data-form="imeil">
                  <p class="srv" role="alert" hidden></p>
                  <Field id="ne" label="Нов имейл" type="email" autocomplete="off" hint="Ще изпратим там писмо за потвърждаване. Курсовете ви остават." error={EMAIL_ERROR} />
                  <Field id="sp2" label="Сегашна парола" type="password" autocomplete="current-password" error="Напишете сегашната си парола." />
                  <Submit>Изпрати писмо</Submit>
                </form>
                <p data-done tabindex={-1} hidden>Ако адресът не е зает от друг акаунт, до няколко минути там ще пристигне писмо. Имейлът се сменя, след като натиснете линка в него. После влезте с новия адрес.</p>
              </Fold>
              <Fold title="Парола" note="След смяна излизате от другите устройства" open="Смени">
                <form data-form="parola">
                  <p class="srv" role="alert" hidden></p>
                  <Field id="sp" label="Сегашна парола" type="password" autocomplete="current-password" error="Напишете сегашната си парола." />
                  <Field id="np" label="Нова парола" type="password" autocomplete="new-password" hint={PASSWORD_HINT} min={MIN_PASSWORD} error={PASSWORD_ERROR} />
                  <Submit>Запази паролата</Submit>
                </form>
                <p class="ok" data-done tabindex={-1} hidden>Паролата е сменена. Другите устройства излязоха от акаунта.</p>
              </Fold>
              <li><div class="it"><span><b>Това устройство</b><span class="muted">{until}</span></span>
                <form method="post" action="/izhod"><button class="act">Изход</button></form></div></li>
              <Fold title="Всички устройства" note="Ако сте влизали от чужд телефон или нещо ви притеснява" open="Изход отвсякъде">
                <p>Ще излезете от всички телефони и компютри, включително от този. Курсовете и прогресът ви остават.</p>
                <form method="post" action="/izhod"><button class="btn" name="all" value="1">Да, изход отвсякъде</button></form>
              </Fold>
            </ul></div>
        </section>
        <section class="row"><h2>Вашите данни</h2>
          <ul class="set" role="list">
            <Fold title="Изтриване на акаунта" note="Губите достъпа до купените курсове" open="Как става">
              <p>Пишете ни от имейла на акаунта. Изтриваме имейла, прогреса и входа. Остава само това, което законът изисква за счетоводството. Изтриването е окончателно и не може да се отмени.</p>
              <p><a class="btn alt" href={`mailto:${mail}?subject=${encodeURIComponent('Изтриване на акаунт')}`}>Напиши имейл</a></p>
            </Fold>
            <li><div class="it stk"><span><b>Отказ от договора</b><span class="muted">Подава се онлайн, с кода на заявката</span></span><a class="act" href="/otkaz">Откажете се от договора тук</a></div></li>
          </ul>
        </section>
      </div>
    </Layout>
  );
};
