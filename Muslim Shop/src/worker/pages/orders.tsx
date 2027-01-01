import type { Child, FC, PropsWithChildren } from 'hono/jsx';
import type { Course } from '../db/courses';
import type { MyOrder } from '../db/orders';
import { CONSENTS, NAME_MAX, payee, revolut, type OrderForm } from '../domain/orders';
import { date, price } from '../lib/text';
import { Check, Field, firstBad } from '../ui/form';
import { Layout, OurChannel, type Site } from '../ui/layout';
import { CountNote, Cover, Icon, courseUrl } from '../ui/parts';
import { Qr } from '../ui/qr';
import { PAYMENT_ANSWERS } from './help';

/** Заглавие и обяснение вляво, карта вдясно. */
const Screen: FC<PropsWithChildren<{ site: Site; title: string; text: string; note?: string; track?: Child; after?: Child; scripts?: string[] }>> =
  ({ site, title, text, note, track, after, scripts, children }) => (
    <Layout site={site} title={title} noindex scripts={scripts}>
      <section class="sky"><div class="wrap ordr">
        <div class="in1"><h1>{title}</h1><p>{text}</p>{note && <p class="muted">{note}</p>}</div>
        <div class="card">{children}</div>
        {track}
      </div></section>
      {after}
    </Layout>
  );
const WriteUs: FC<{ children?: Child }> = ({ children }) => <a class="lk" href="/pomosht#pishete-ni">{children}</a>;

const Summary: FC<{ course: Course; now: number }> = ({ course: c, now }) => {
  const total = c.lessons.length, soon = c.lessons.filter((l) => !l.published), ready = total - soon.length;
  // Срок за последния урок има само ако всеки предстоящ урок има дата и тя не е минала.
  const last = soon.length && soon.every((l) => l.dueAt !== null) ? Math.max(...soon.map((l) => l.dueAt!)) : 0;
  return (
    <aside class="sum first"><Cover course={c} />
      <h2>{c.title}</h2><p class="price"><b>{price(c.priceCents)}</b> еднократно</p>
      <ul class="ck" role="list">
        <li><Icon name="check" /><span>{total} {total === 1 ? 'анимиран урок' : 'анимирани урока'} и PDF книжка{!c.bookletReady && ', която още се подготвя'}</span></li>
        <li><Icon name="check" /><span>{soon.length ? `${ready === 1 ? 'Днес е готов' : 'Днес са готови'} ${ready} от ${total} урока` : 'Всички уроци са готови'}</span></li>
        {last + 12 * 3600 > now && <li><Icon name="check" /><span>Последният излиза до {date(last, now)}</span></li>}
      </ul></aside>
  );
};

const EMPTY: OrderForm = { payer: '', checked: [], errors: {} };
export const OrderFormPage: FC<{ site: Site; course: Course; email: string; now: number; form?: OrderForm;
  /** Само при първото отваряне: формата с грешки е същото отваряне. */
  visit?: { viewId: string; source: string | null } }> = ({ site, course: c, email, now, form = EMPTY, visit }) => {
  const { errors } = form, focus = firstBad(errors, ['ime', ...CONSENTS.map((x) => x.field)]);
  return (
    <Layout site={site} title="Заявка за курса" noindex scripts={visit ? ['/once.js', '/count.js'] : ['/once.js']}
      count={visit && { ...visit, courseId: c.id, event: 'order_form_seen' }}>
      <div class="wrap pay"><div>
        <nav class="crumb" aria-label="Път"><a href={courseUrl(c)}>{c.subtitle || c.title}</a><span aria-hidden="true">›</span><span aria-current="page">Заявка</span></nav>
        <h1>Заявка за курса</h1><p>Влезли сте като <b class="any">{email}</b>. Достъпът ще е за този имейл.</p>
        <form method="post" action={`${courseUrl(c)}/zayavka`} novalidate data-once>
          <Field id="ime" label="Име на платеца" type="text" autocomplete="name" max={NAME_MAX} value={form.payer} error={errors.ime} bad={!!errors.ime} focus={focus === 'ime'}
            hint="Както е изписано в банковата сметка, от която ще платите. По него намираме превода, ако кодът липсва." />
          <div>{CONSENTS.map((x) => {
            const [before, after] = x.key === 'terms' ? x.text.split('условията') : [x.text];
            return <Check id={x.field} checked={form.checked.includes(x.field)} error={errors[x.field]} focus={focus === x.field}>
              {before}{x.key === 'terms' && <a class="lk" href="/usloviya" target="_blank" rel="noopener">условията</a>}{after}
            </Check>;
          })}</div>
          <p class="note"><b>Общо {price(c.priceCents)}.</b> След това ще видите данните за {revolut(site.env) ? 'банков превод и за Revolut' : 'банков превод'}. В нашия сайт не се въвежда карта.</p>
          <button class="btn">Поръчка със задължение за плащане</button>
        </form>
      </div><Summary course={c} now={now} /></div>
      {visit && <CountNote />}
    </Layout>
  );
};

export const AlreadyYours: FC<{ site: Site }> = ({ site }) => (
  <Screen site={site} title="Вече имате този курс" text="Няма нужда да го поръчвате отново. Новите уроци се добавят без доплащане.">
    <h2>Продължете оттам, докъдето сте стигнали</h2><p class="gap2"><a class="btn" href="/moite-kursove">Към моите курсове</a></p>
  </Screen>
);

export const SalesClosed: FC<{ site: Site; course: Course }> = ({ site, course }) => (
  <Screen site={site} title="Поръчките не са отворени" text="В момента не приемаме заявки за този курс." note={course.title}>
    <h2>Дотогава</h2><p class="gap1">Разгледайте уроците от курса. Новините са в <OurChannel env={site.env} />.</p>
    <p class="gap2"><a class="btn" href={courseUrl(course)}>Към курса</a></p>
  </Screen>
);

export const NoOrder: FC<{ site: Site }> = ({ site }) => (
  <Screen site={site} title="Не намираме такава заявка във вашия акаунт" text="Може да сте влезли с друг имейл или адресът да е непълен.">
    <h2>Вижте заявките си</h2><p class="gap1">Всички заявки за този имейл са в профила ви.</p><p class="gap2"><a class="btn" href="/profil">Към профила</a></p>
  </Screen>
);

/** copy е стойността за банката, когато се различава от показаната: IBAN без интервали, сума без знак. */
const Row: FC<{ id: string; label: string; value: string; copy?: string; small?: string }> = ({ id, label, value, copy, small }) => (
  <div class={small ? 'big' : undefined}><dt>{label}</dt><dd class="v" id={id}>{value}</dd>
    <dd class="as"><button class="cp" type="button" data-copy={id} data-value={copy} aria-label={`Копирай: ${label}`} hidden><Icon name="copy" /><span>Копирай</span></button></dd>
    {small && <dd class="as"><small>{small}</small></dd>}</div>
);
const Track: FC<{ steps: [mark: 'd' | 'n' | undefined, title: string, note: string][] }> = ({ steps }) => (
  <ol class="trk" role="list">{steps.map(([mark, title, note]) => <li class={mark}><b>{title}</b><span>{note}</span></li>)}</ol>
);

interface Props { site: Site; order: MyOrder; course: Course | undefined; email: string; now: number }
const Waiting: FC<Props & { note: string }> = ({ site, order: o, email, now, note }) => {
  const to = payee(site.env), sum = price(o.amountCents), rev = revolut(site.env);
  if (!to) return (
    <Screen site={site} title="Данните за превода временно ги няма" text="Заявката ви е запазена. Моля, още не превеждайте." note={note}>
      <h2>Пишете ни</h2><p class="gap1">Посочете кода {o.code} и ще ви изпратим данните.</p><p class="gap2"><a class="btn" href="/pomosht#pishete-ni">Пишете ни</a></p>
    </Screen>
  );
  return (
    <Screen site={site} title={`Преведете ${sum}`} text={rev ? 'Изберете банков превод или Revolut.' : 'Въведете тези данни в банковото си приложение.'} note={note} scripts={['/copy.js']}
      track={<Track steps={[['d', 'Заявката е приета', `Важи до ${date(o.expiresAt, now)}`], ['n', 'Чакаме плащането ви', 'Сега е ваш ред'], [undefined, 'Отваряме курса', 'Обикновено до 24 часа, след като преводът пристигне']]} />}
      after={<div class="wrap acc2"><section class="row"><h2>След превода</h2><div>
        <p>Готови сте, няма какво да отбелязвате тук. Ще ви пишем на <b class="any">{email}</b>, когато курсът е отворен. Можете да затворите страницата, заявката ви стои в <a class="lk" href="/profil">Профил</a>.</p>
        <div class="gap2">{PAYMENT_ANSWERS.map((a) => <details><summary>{a.q}<Icon name="caret-right" /></summary><p class="muted">{a.text}</p></details>)}</div>
        <p class="gap2">Друг въпрос? <WriteUs>Пишете ни</WriteUs></p></div></section></div>}>
      <h2>Данни за превода</h2><span id="said" class="skip" role="status"></span>
      <dl class="tr">
        <Row id="poluchatel" label="Получател" value={to.name} />
        <Row id="iban" label="IBAN" value={to.iban.replace(/(.{4})(?=.)/g, '$1 ')} copy={to.iban} />
        {to.bic && <Row id="bic" label="BIC, ако банката го поиска" value={to.bic} />}
        <Row id="suma" label="Сума" value={sum} copy={sum.replace(/[^\d,]/g, '')} />
        <Row id="osnovanie" label="Основание" value={o.code} small="Само този код, без други думи. По него ви намираме." />
      </dl>
      {rev && <section class="rev"><h2>Или с Revolut</h2>
        <p class="gap1">Напишете сумата <b>{sum}</b>, а в полето за бележка („Note“) само кода <b>{o.code}</b>. Платете от своята Revolut сметка, не с карта. Нямате Revolut? Ползвайте банковия превод.</p>
        <p class="gap2"><a class="btn alt" href={rev} target="_blank" rel="noopener noreferrer">Плати с Revolut</a></p>
        <figure><Qr url={rev} label="QR код за плащане през Revolut" /><figcaption><b class="any">@{rev.split('/').pop()}</b><span class="muted">Сканирайте с телефона си</span></figcaption></figure></section>}
    </Screen>
  );
};

const Ready: FC<Props & { note: string }> = ({ site, order: o, course, now, note }) => {
  const ready = course?.lessons.filter((l) => l.published).length ?? 0;
  return (
    <Screen site={site} title="Достъпът е готов" text="Получихме превода ви. Благодарим ви за доверието." note={note}
      track={<Track steps={[['d', 'Заявката е приета', date(o.createdAt, now)], ['d', 'Преводът е получен', price(o.paidCents ?? o.amountCents)], ['d', 'Курсът е отворен', 'Чака ви в „Моите курсове“']]} />}>
      <div class="cont">{course && <Cover course={course} />}
        <div><h2>{ready === 0 ? 'Курсът ви чака' : ready === 1 ? '1 готов урок ви чака' : `${ready} готови урока ви чакат`}</h2>
          {course?.lessons.some((l) => !l.published) && <p>За всеки нов ще получите имейл.</p>}
          <a class="btn" href="/moite-kursove">Към моите курсове</a></div></div>
    </Screen>
  );
};

export const OrderPage: FC<Props> = (props) => {
  const { site, order: o, course, now } = props, note = `${o.course}. Заявка от ${date(o.createdAt, now).replace(/\.$/, '')}.`;
  const mine = <><p>Имате достъп до него и нищо не се променя.</p><a class="btn" href="/moite-kursove">Към моите курсове</a></>;
  if (o.state === 'waiting') return <Waiting {...props} note={note} />;
  if (o.state === 'ready') return <Ready {...props} note={note} />;
  if (o.state === 'cancelled') {
    const expired = o.cancelledAt === null || o.cancelledAt >= o.expiresAt;
    return (
      <Screen site={site} title="Заявката е отменена" text={expired ? 'Минаха 14 дни, без да получим превод.' : 'По нея вече не чакаме превод.'} note={note}>
        <div class="opts">
          {o.hasRight ? <div><h2>Курсът е отворен за вас</h2>{mine}</div>
            : course?.salesOpen ? <div><h2>Още искате курса?</h2><p>Подайте нова заявка. Ще получите нов код.</p><a class="btn" href={`${courseUrl(course)}/zayavka`}>Нова заявка</a></div>
            : <div><h2>Още искате курса?</h2><p>В момента не приемаме нови заявки. Новините са в <OurChannel env={site.env} />.</p></div>}
          <div><h2>Вече сте превели?</h2><p>Парите ви не са изгубени. <WriteUs>Пишете ни</WriteUs> и посочете кода {o.code}.</p></div>
        </div>
      </Screen>
    );
  }
  if (o.state === 'refunded') return (
    <Screen site={site} title="Сумата е върната" text={`Върнахме ${price(o.refundedCents ?? o.amountCents)} по сметката, от която платихте.`} note={note}>
      <div class="opts">
        {o.hasRight ? <div><h2>Курсът остава отворен за вас</h2>{mine}</div>
          : <div><h2>Какво се промени</h2><p>Достъпът до този курс е спрян. Акаунтът ви остава, а безплатният урок е отворен за вас.</p></div>}
        <div><h2>Не виждате парите?</h2><p>Банката може да ги покаже след един-два работни дни. Ако се забавят повече, <WriteUs>пишете ни</WriteUs>.</p></div>
      </div>
    </Screen>
  );
  return (
    <Screen site={site} title="Достъпът е спрян" text="Уроците от този курс в момента не са отворени за вас." note={note}>
      <h2>Мислите, че е грешка?</h2><p class="gap1">Пишете ни и посочете кода {o.code}. Ще проверим и ще ви отговорим.</p>
      <p class="gap2"><a class="btn" href="/pomosht#pishete-ni">Пишете ни</a></p>
    </Screen>
  );
};
