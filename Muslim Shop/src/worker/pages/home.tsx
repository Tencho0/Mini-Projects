import type { FC } from 'hono/jsx';
import type { Course, Lesson } from '../db/courses';
import { freeLesson } from '../db/courses';
import { date, lessonsText, minutes, price } from '../lib/text';
import { BRAND, Layout, type Site } from '../ui/layout';
import { CountNote, Cover, FreeButton, Icon, Name, courseUrl, dueText, lessonUrl } from '../ui/parts';

/** Път с уроците: първите няколко, пропуск и последният. */
const Way: FC<{ course: Course; first: number; now: number }> = ({ course, first, now }) => {
  const all = course.lessons;
  const short = all.length > first + 2;
  const shown = short ? all.slice(0, first) : all;
  const last = all.at(-1)!;
  const item = (l: Lesson) => (
    <li class={l.published ? 'out' : ''}>
      {l.published && l.isFree
        ? <a href={lessonUrl(course, l)}><b><Name title={l.title} /></b><span class="s"><u>Гледай сега</u>, безплатен</span></a>
        : <><b><Name title={l.title} /></b><span class="s">{l.published ? 'Готов, част от курса' : dueText(l, now)}</span></>}
    </li>
  );
  return (
    <ol class="way" role="list">
      {shown.map(item)}
      {short && <><li class="gap"><span>Още {lessonsText(all.length - first - 1)}</span></li>{item(last)}</>}
    </ol>
  );
};

export const Home: FC<{ site: Site; courses: Course[]; now: number; viewId: string; source: string | null }> = ({ site, courses, now, viewId, source }) => {
  const withFree = courses.find(freeLesson);
  const free = withFree && freeLesson(withFree);
  const main = courses[0];
  return (
    <Layout site={site} title={`${BRAND}: ислямът, разказан на разбираем език`}
      description="Кратки анимирани уроци за исляма на лесен български, за вас и за децата ви. Първият урок е безплатен, а източниците стоят под всеки."
      scripts={['/count.js']} count={{ viewId, courseId: null, source }}
      jsonLd={[{ '@type': 'Organization', name: BRAND, url: `${site.origin}/` }]}>
      <section class="hero">
        <img src="/img/hero-1500.webp" srcset="/img/hero-900.webp 900w, /img/hero-1500.webp 1500w, /img/hero-2000.webp 2000w"
          sizes="(max-width: 900px) 134vw, 100vw" width="1500" height="1126" alt="Ръце държат Коран пред светла решетка" fetchpriority="high" />
        <div class="wrap">
          <h1>Ислямът, разказан на{'\u00a0'}разбираем език</h1>
          <p>Кратки анимирани уроци на български за вас и за децата ви. Не е нужно да знаете нищо предварително.</p>
          <div class="acts"><FreeButton course={withFree} />{main && <a class={free ? 'btn alt' : 'btn'} href={courseUrl(main)}>Виж курса</a>}</div>
        </div>
      </section>
      <section aria-label="Накратко">
        <ul class="wrap facts" role="list">
          <li><Icon name="clock" /><p><b>Около 10 минути</b><span class="muted">Един урок се побира в почивката или преди сън.</span></p></li>
          <li><Icon name="book-open-text" /><p><b>С посочени източници</b><span class="muted">Под всеки урок пише откъде идва разказът.</span></p></li>
          <li><Icon name="device-mobile" /><p><b>На телефон и компютър</b><span class="muted">Гледате там, където ви е удобно.</span></p></li>
        </ul>
      </section>
      <div id="kursove">
        {!main && <section class="navy"><div class="wrap pad"><h2>Първият курс излиза скоро</h2></div></section>}
        {courses.map((c, i) => (
          <section class="navy">
            <div class="wrap course">
              <div class="route">
                <h2>{i === 0 ? `Един път, ${lessonsText(c.lessons.length)}` : c.title}</h2>
                {c.lessons.length > 0 && <Way course={c} first={i === 0 ? 5 : 2} now={now} />}
              </div>
              <div class="side">
                <Cover course={c} />
                <p class="price"><b>{price(c.priceCents)}</b> еднократно за {lessonsText(c.lessons.length)} и книжка</p>
                <a class="btn" href={courseUrl(c)}>Виж целия курс</a>
              </div>
            </div>
          </section>
        ))}
      </div>
      <section>
        <div class="wrap two">
          <img src="/img/family.webp" alt="Баща и дъщеря четат заедно" loading="lazy" width="1100" height="767" />
          <div>
            <h2>Знаете откъде идва всяка история</h2>
            <p class="muted">Искаме повече хора да разберат исляма. Затова говорим просто, разказваме с уважение и показваме източниците си.</p>
            <ul class="ck" role="list">
              <li><Icon name="check" />Източниците стоят под всеки урок</li>
              <li><Icon name="check" />Не изобразяваме пророци, ангели и сподвижници</li>
              <li><Icon name="check" />Плащате веднъж, без абонамент</li>
            </ul>
            <a class="more" href="/za-nas">Защо го правим</a>
          </div>
        </div>
      </section>
      {free && (
        <section class="wrap">
          <div class="panel">
            <div><h2>Започнете с <Name title={free.title} /></h2>
              <p class="muted">{minutes(free.durationS!).replace('около', 'Около')}, безплатно и без регистрация.</p></div>
            <FreeButton course={withFree} />
          </div>
        </section>
      )}
      <CountNote />
    </Layout>
  );
};
