import type { FC } from 'hono/jsx';
import type { Course } from '../db/courses';
import type { MyOrder } from '../db/orders';
import type { MyCourse, MyLesson } from '../domain/library';
import { lowerFirst, price, upperFirst } from '../lib/text';
import { Layout, type Site } from '../ui/layout';
import { StepTitle, clock, countText, dueSentence, leftText, stepButton } from '../ui/library';
import { Cover, FreeButton, Icon, Name, about, courseUrl, dueText, image, lessonUrl } from '../ui/parts';

const Hero: FC<{ course: MyCourse; now: number }> = ({ course: c, now }) => {
  const { step } = c, title = <h1><StepTitle step={step} now={now} /></h1>;
  const l = step.watch;
  if (!l) {
    const again = c.lessons.find((l) => l.published);
    return (
      <section class="sky"><div class="wrap ordr">
        <div class="in1">{title}
          <p>{step.kind === 'soon' ? 'Имате достъп. Ще ви пишем, щом урокът е готов.'
            : step.upcoming ? `Следващият ${lowerFirst(dueSentence(step.upcoming, now))} Ще ви пишем, щом е готов.` : 'Радваме се, че бяхте с нас до края.'}</p></div>
        {again && <div class="card"><h2>{step.upcoming ? 'Дотогава' : 'Уроците остават ваши'}</h2>
          <p class="gap1">{step.kind === 'soon' ? `${again.state === 'watched' ? 'Гледайте отново' : 'Гледайте'} безплатния урок.` : 'Можете да гледате отново всеки урок.'}</p>
          <p class="gap2"><a class="btn" href={lessonUrl(c, again)}><Icon name="play" />{stepButton(again)}</a></p></div>}
      </div></section>
    );
  }
  return (
    <section class="sky"><div class="wrap ph g">
      <div>{title}<p>{l.startS > 0 ? leftText(l.durationS! - l.startS) : `Трае ${about(l)}`}.</p></div>
      <a class="player" href={lessonUrl(c, l)}>
        <img src={image(c, l.slug)} alt="" />
        <span class="c"><span class="p"><Icon name="play" /></span><span><b>{stepButton(l)}</b>Урок {c.lessons.indexOf(l) + 1} от {c.lessons.length}</span></span>
        {l.startS > 0 && <progress class="bar" aria-hidden="true" max={l.durationS!} value={l.startS} />}
      </a>
    </div></section>
  );
};

const Item: FC<{ course: MyCourse; l: MyLesson; now: number }> = ({ course, l, now }) => {
  const current = course.step.watch === l;
  const text = { upcoming: dueText(l, now), watched: 'Гледан', started: <u>Продължи от {clock(l.startS)}</u>, new: 'Нов', ready: 'Готов за гледане' }[l.state];
  const body = <><b><Name title={l.title} /></b><span class="s">{current && l.state !== 'started' ? <><u>Гледай урока</u>{l.state === 'new' && ', нов'}</> : text}</span></>;
  return <li class={!l.published ? '' : l.state === 'watched' ? 'out done' : current ? 'out now' : 'out'}>
    {l.published ? <a href={lessonUrl(course, l)}>{body}</a> : body}</li>;
};

/** Първият курс е на тъмен фон като в дизайна, следващите се редуват, за да се вижда къде свършва всеки. */
const Path: FC<{ course: MyCourse; index: number; only: boolean; now: number }> = ({ course: c, index, only, now }) => {
  const dark = index % 2 === 0, l = c.step.watch;
  return (
    <section class={dark ? 'navy' : ''}><div class="wrap course">
      <div class="route"><h2>{only ? 'Вашият път дотук' : c.title}</h2>
        <p class="sofar">{countText(c, now)}</p>
        <ol class={dark ? 'way' : 'way day'} role="list">{c.lessons.map((x) => <Item course={c} l={x} now={now} />)}</ol></div>
      <div class="side"><Cover course={c} />
        {index > 0 && l && <a class="btn" href={lessonUrl(c, l)} aria-label={`${stepButton(l)}, ${l.title}`}><Icon name="play" />{stepButton(l)}</a>}
        {c.bookletReady ? <a class={index > 0 && l ? 'btn alt' : 'btn'} href={`/knizhka/${c.slug}`}>Свали книжката</a> : <p>Книжката е предстояща.</p>}
      </div>
    </div></section>
  );
};

export const Library: FC<{ site: Site; courses: MyCourse[]; waiting?: MyOrder; suggestion?: Course; now: number }> = ({ site, courses, waiting, suggestion, now }) => (
  <Layout site={site} title="Моите курсове" here="moite" noindex>
    {courses[0] ? <>
      <Hero course={courses[0]} now={now} />
      {courses.map((c, i) => <Path course={c} index={i} only={courses.length === 1} now={now} />)}
    </> : (
      <section class="sky"><div class="wrap ordr">
        {waiting ? <>
          <div class="in1"><h1>Чакаме плащането ви</h1><p>Курсът ще се появи тук, щом потвърдим плащането. Обикновено до 24 часа.</p></div>
          <div class="card"><h2>{waiting.course}</h2><p class="gap1">Заявка {waiting.code}, {price(waiting.amountCents)}</p>
            <p class="gap2"><a class="btn" href={`/zayavka/${waiting.code}`}>Виж заявката</a></p></div>
        </> : <>
          <div class="in1"><h1>Още нямате курсове</h1>
            <p>{suggestion?.lessons.some((l) => l.isFree && l.published) ? 'Започнете с безплатния урок и вижте дали ви харесва как разказваме.' : 'Когато имате курс, ще го намерите тук.'}</p></div>
          {suggestion && <div class="card"><div class="cont"><Cover course={suggestion} />
            <div><h2>{suggestion.title}</h2>{suggestion.subtitle && <p>{upperFirst(suggestion.subtitle)}</p>}
              <FreeButton course={suggestion} />
              <p><a class="lk tap" href={courseUrl(suggestion)}>Виж целия курс</a></p></div></div></div>}
        </>}
      </div></section>
    )}
  </Layout>
);

export const BookletMessage: FC<{ site: Site; slug: string; allowed: boolean }> = ({ site, slug, allowed }) => (
  <Layout site={site} title="Книжка" noindex>
    <div class="wrap legal"><h1>{allowed ? 'Книжката още се подготвя' : 'Книжката е част от курса'}</h1>
      <p>{allowed ? 'Щом е готова, ще я намерите в „Моите курсове“.' : 'С този акаунт нямате достъп до курса. Ако сте го купили с друг имейл, влезте с него.'}</p>
      <p class="acts">{allowed ? <a class="btn" href="/moite-kursove">Към моите курсове</a> : <a class="btn" href={courseUrl({ slug })}>Виж курса</a>}
        <a class="btn alt" href="/pomosht">Помощ</a></p></div>
  </Layout>
);
