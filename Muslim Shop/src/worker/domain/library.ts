import type { Course, Lesson } from '../db/courses';
import type { Progress } from '../db/library';

const NEW_S = 14 * 86400;
const WATCHED_SHARE = 0.9;

export type LessonState = 'upcoming' | 'watched' | 'started' | 'new' | 'ready';
export interface MyLesson extends Lesson { state: LessonState; /** Откъде започва видеото. Урок, догледан до края, започва отначало. */ startS: number }
/** Какво да предложим: продължаване, първи урок, следващ урок, чакане на първия платен урок, всичко готово е изгледано. */
export interface Step {
  kind: 'continue' | 'start' | 'next' | 'soon' | 'done';
  /** Урокът за гледане; няма го при „soon“ и „done“. */
  watch?: MyLesson;
  upcoming?: MyLesson;
}
export interface MyCourse extends Course { lessons: MyLesson[]; step: Step; activeAt: number }

export function lessonState(l: Lesson, p: Progress | undefined, now: number): LessonState {
  if (!l.published) return 'upcoming';
  if (p && p.furthestS >= WATCHED_SHARE * (l.durationS ?? Infinity)) return 'watched';
  if (p && p.positionS > 0) return 'started';
  return !p && l.publishedAt !== null && now - l.publishedAt <= NEW_S ? 'new' : 'ready';
}

export function withProgress(course: Course, progress: Map<number, Progress>, now: number): MyCourse {
  const lessons = course.lessons.map((l) => {
    const p = progress.get(l.id), state = lessonState(l, p, now);
    const unfinished = p !== undefined && p.positionS < WATCHED_SHARE * (l.durationS ?? Infinity);
    // И „Гледан“ помни мястото: иначе едно превъртане до края би изключило продължаването завинаги.
    return { ...l, state, startS: l.published && unfinished ? p.positionS : 0 };
  });
  const at = (l: Lesson) => progress.get(l.id)?.updatedAt ?? 0;
  return { ...course, lessons, step: stepOf(lessons, at), activeAt: Math.max(0, ...lessons.map(at)) };
}

function stepOf(lessons: MyLesson[], at: (l: Lesson) => number): Step {
  // „Продължете“ е за последно гледания. Отдавна изоставен урок не бива да измества следващия.
  const [last] = lessons.filter((l) => l.published && at(l) > 0).sort((a, b) => at(b) - at(a));
  if (last?.state === 'started') return { kind: 'continue', watch: last };
  const upcoming = lessons.find((l) => l.state === 'upcoming');
  if (upcoming && !lessons.some((l) => l.published && !l.isFree)) return { kind: 'soon', upcoming };
  const next = lessons.find((l) => l.state === 'new' || l.state === 'ready');
  const left = lessons.find((l) => l.state === 'started');
  if (!next && left) return { kind: 'continue', watch: left };
  if (!next) return { kind: 'done', upcoming };
  return { kind: lessons.some((l) => l.state === 'watched') ? 'next' : 'start', watch: next };
}

/** Първо курсът, в който има какво да се продължи, после с урок за гледане. При равни: последно гледаният, иначе последно даденият. */
export function myCourses(courses: Course[], rights: number[], progress: Map<number, Progress>, now: number): MyCourse[] {
  const rank = (c: MyCourse) => (c.step.kind === 'continue' ? 0 : c.step.watch ? 1 : 2);
  return rights.flatMap((id) => courses.filter((c) => c.id === id)).map((c) => withProgress(c, progress, now))
    .sort((a, b) => rank(a) - rank(b) || b.activeAt - a.activeAt);
}
