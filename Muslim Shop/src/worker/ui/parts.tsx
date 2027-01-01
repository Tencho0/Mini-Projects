import type { FC } from 'hono/jsx';
import type { Course, Lesson, Source } from '../db/courses';
import { freeLesson } from '../db/courses';
import { date, minutes, splitName } from '../lib/text';
import { paths } from './icon-paths';

export const Icon: FC<{ name: keyof typeof paths }> = ({ name }) => (
  <svg class="i" aria-hidden="true" viewBox="0 0 256 256" fill="currentColor"><path d={paths[name]} /></svg>
);

/** „Адем (мир на него)“: почитта е по-дребна и не се пренася, и когато е в средата. */
export const Name: FC<{ title: string }> = ({ title }) => {
  const { honour } = splitName(title);
  if (!honour) return <>{title}</>;
  const [before, after] = title.split(honour);
  return <>{before}<i class="hon">{honour}</i>{after}</>;
};

export const courseUrl = (c: { slug: string }) => `/kursove/${c.slug}`;
export const lessonUrl = (c: { slug: string }, l: { slug: string }) => `/kursove/${c.slug}/${l.slug}`;
export const image = (c: { slug: string }, name: string) => `/img/${c.slug}/${name}.webp`;

/** „Излиза до 15 март“. Минал срок не се показва като обещание. */
export const dueText = (l: Lesson, now: number) =>
  l.dueAt !== null && l.dueAt + 12 * 3600 > now ? `Излиза до ${date(l.dueAt, now)}` : 'Още се подготвя';

export const FreeButton: FC<{ course: Course | undefined }> = ({ course }) => {
  const free = course && freeLesson(course);
  return free ? <a class="btn" href={lessonUrl(course, free)}><Icon name="play" />Гледай безплатния урок</a> : null;
};

export const Cover: FC<{ course: Course }> = ({ course }) => (
  <div class="cover">
    <img src={image(course, 'cover')} width="720" height="900" alt="" loading="lazy" />
    <div class="t"><b>{course.title}</b>{course.subtitle && <span>{course.subtitle}</span>}</div>
  </div>
);

export const Sources: FC<{ list: Source[] }> = ({ list }) => (
  <dl class="refs">{list.map((s) => <div><dt>{s.ref}</dt>{s.note && <dd>{s.note}</dd>}</div>)}</dl>
);

export const Share: FC<{ id: string }> = ({ id }) => (
  <div class="share" hidden>
    <button class="copy" type="button">Копирай линка</button>
    <div hidden>
      <label for={id}>Копирането не стана. Маркирайте адреса и го копирайте:</label>
      <input id={id} readonly />
    </div>
    <span class="skip" role="status"></span>
  </div>
);

/** Показва се от player.js, когато видеото спре. */
export const Stuck: FC = () => (
  <div class="stuck" id="stuck" hidden>
    <p><b>Пак ли не тръгва?</b> Копирайте линка и го отворете в Chrome или Safari. Браузърът в TikTok понякога спира видеото.</p>
    <Share id="adr-video" />
  </div>
);

export const CountNote: FC = () => (
  <div class="wrap cnt" id="cnt" hidden>
    <span role="status">Броим отварянията и докъде стигате, без имена и без бисквитки.</span>{' '}
    <button class="lk" type="button">Не ме брой този път</button>
  </div>
);

/** Без JavaScript остава обикновеният плейър на браузъра. player.js добавя големия бутон. resumeS има само при право: тогава мястото се пази. */
export const Player: FC<{ course: Course; lesson: Lesson; label: string; note: string; resumeS?: number }> = ({ course, lesson, label, note, resumeS }) => (
  <div class="player live" id="player" data-lesson={String(lesson.id)} data-free={lesson.isFree ? '1' : undefined}
    data-save={resumeS === undefined ? undefined : `/api/progress/${course.slug}/${lesson.slug}`} data-start={resumeS ? String(resumeS) : undefined}>
    <video controls controlslist="nodownload" playsinline preload="none" poster={image(course, lesson.slug)} src={`/video/${course.slug}/${lesson.slug}`}
      aria-label={splitName(lesson.title).name}></video>
    <button class="c" type="button" id="play" hidden>
      <span class="p"><Icon name="play" /></span><span><b>{label}</b>{note}</span>
      {resumeS ? <progress class="bar" aria-hidden="true" max={lesson.durationS!} value={resumeS} /> : null}
    </button>
    <div class="c broke" id="broke" role="alert" hidden>
      <div><b>Връзката прекъсна</b><span>Ще продължите от същото място.</span>
        <button class="btn" type="button" id="retry">Опитай пак</button></div>
    </div>
  </div>
);

export const about = (l: Lesson) => minutes(l.durationS ?? 600);
