import type { FC } from 'hono/jsx';
import type { Course, Lesson } from '../db/courses';
import { freeLesson } from '../db/courses';
import type { MyCourse } from '../domain/library';
import { lowerFirst, splitName, upperFirst } from '../lib/text';
import { Layout, loginUrl, type Site } from '../ui/layout';
import { clock, dueSentence } from '../ui/library';
import { CountNote, Name, Player, Share, Sources, Stuck, about, courseUrl, dueText, image, lessonUrl } from '../ui/parts';

const Next: FC<{ heading: string; course: Course; l: Lesson; note: string; href: string; button: string; quiet?: boolean }> = ({ heading, course, l, note, href, button, quiet }) => (
  <aside>
    <h2>{heading}</h2>
    <img src={image(course, l.slug)} alt="" width="1100" height="619" loading="lazy" />
    <div><h3><Name title={l.title} /></h3><p class="muted">{note}</p></div>
    <a class={quiet ? 'btn alt' : 'btn'} href={href}>{button}</a>
  </aside>
);

/** За човек с право: следващият урок, а ако още го няма, кога излиза. */
const MyNext: FC<{ course: MyCourse; position: number; now: number }> = ({ course, position, now }) => {
  const l = course.lessons.find((x) => x.position > position);
  if (!l) return <aside><h2>Това е последният урок</h2><p class="muted">Можете да гледате отново всеки урок от курса.</p><a class="btn alt" href="/moite-kursove">Към моите курсове</a></aside>;
  if (!l.published) return <Next heading="Следващият урок" course={course} l={l} note={`${dueSentence(l, now)} Ще получите имейл.`} href="/moite-kursove" button="Към моите курсове" quiet />;
  const note = { watched: 'Гледан', started: `Стигнали сте до ${clock(l.startS)}`, new: `Нов, ${about(l)}`, ready: upperFirst(about(l)), upcoming: '' }[l.state];
  return <Next heading="Следващият урок" course={course} l={l} note={note} href={lessonUrl(course, l)} button={l.startS > 0 ? 'Продължи урока' : 'Гледай урока'} />;
};

/** Празен ред = нов абзац. */
const Text: FC<{ of: string }> = ({ of }) => <>{of && of.split(/\n\s*\n/).map((p) => <p>{p}</p>)}</>;

export const LessonPage: FC<{
  site: Site; course: Course; lesson: Lesson; watch: boolean; mine?: MyCourse; now: number; viewId: string; source: string | null;
}> = ({ site, course, lesson: l, watch, mine, now, viewId, source }) => {
  const free = freeLesson(course);
  const next = course.lessons.find((x) => x.position > l.position);
  const { name } = splitName(l.title);
  const counted = watch && l.isFree;
  const my = mine?.lessons.find((x) => x.id === l.id);
  const previous = mine?.lessons.filter((x) => x.position < l.position && x.published).pop();
  const place = my && `Урок ${mine!.lessons.indexOf(my) + 1} от ${mine!.lessons.length}`;
  const crumb = course.subtitle || course.title;
  const url = (path: string) => site.origin + path;
  return (
    <Layout site={site} title={l.subtitle ? `${name}: ${lowerFirst(l.subtitle)}` : name} description={l.description || undefined} here="kursove"
      noindex={!counted && !l.about} scripts={watch ? ['/count.js', '/player.js', '/copy.js'] : []}
      count={counted ? { viewId, courseId: course.id, source } : undefined}
      jsonLd={counted ? [
        { '@type': 'VideoObject', name: l.subtitle ? `${name}: ${lowerFirst(l.subtitle)}` : name, description: l.description || course.description,
          thumbnailUrl: url(image(course, l.slug)), uploadDate: new Date(l.publishedAt! * 1000).toISOString(),
          duration: `PT${l.durationS}S`, contentUrl: url(`/video/${course.slug}/${l.slug}`) },
        { '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: course.title, item: url(courseUrl(course)) },
          { '@type': 'ListItem', position: 2, name, item: url(lessonUrl(course, l)) },
        ] },
      ] : []}>
      <section class="sky">
        <div class="wrap ph">
          <nav class="crumb" aria-label="Път">
            <a href="/#kursove">Курсове</a><span aria-hidden="true">›</span><a href={courseUrl(course)}>{crumb}</a><span aria-hidden="true">›</span><span aria-current="page">{name}</span>
          </nav>
          {watch
            ? <><Player course={course} lesson={l} resumeS={my?.startS}
                label={my?.startS ? `Продължи от ${clock(my.startS)}` : my?.state === 'watched' ? 'Гледай пак' : 'Пусни урока'}
                note={place ? (my!.startS ? place : `${place}, ${about(l)}`) : l.isFree ? `${upperFirst(about(l))}, без регистрация` : upperFirst(about(l))} /><Stuck /></>
            : <div class="player shut"><img src={image(course, l.slug)} alt="" /><div class="c"><div>
                {l.published
                  ? <><b>Този урок е част от курса</b><a class="btn" href={courseUrl(course)}>Виж курса</a>
                    {!site.user && site.env.REGISTRATION_OPEN === '1' && <span>Вече сте го купили? <a href={loginUrl(site)}><u>Влезте</u></a></span>}</>
                  : <><b>{dueText(l, now)}</b><span>Урокът още се подготвя.</span></>}
              </div></div></div>}
        </div>
      </section>
      <section>
        <div class="wrap les">
          <div>
            <h1><Name title={l.title} />{watch && l.subtitle && `, ${lowerFirst(l.subtitle)}`}</h1>
            {l.published ? <>
              <Text of={l.about || l.description} />
              {watch && l.transcript && <><h2>Преразказ</h2><Text of={l.transcript} /></>}
              <h2 id="iztochnici">Източници</h2><Sources list={l.sources} />
              {l.sourcesNote && <div class="srcnote"><Text of={l.sourcesNote} /></div>}
            </> : <><Text of={l.about || l.description} /><p>Когато излезе, ще го намерите на същата страница.</p></>}
            {previous && <p class="prev"><a class="lk tap" href={lessonUrl(course, previous)}>Предишен урок: {splitName(previous.title).name}</a></p>}
            {watch && (l.isFree || !mine) && <Share id="adr" />}
          </div>
          {mine ? <MyNext course={mine} position={l.position} now={now} /> : watch
            ? next && <Next heading="Следващият урок" course={course} l={next} note={next.published ? 'Готов, част от курса' : dueText(next, now)}
                href={courseUrl(course)} button="Виж целия курс" />
            : free && <Next heading="Гледайте сега" course={course} l={free} note="Безплатен, без регистрация" href={lessonUrl(course, free)} button="Гледай безплатния урок" />}
        </div>
      </section>
      {counted && <CountNote />}
    </Layout>
  );
};
