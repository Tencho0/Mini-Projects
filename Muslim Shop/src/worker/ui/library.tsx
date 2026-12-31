import type { FC } from 'hono/jsx';
import type { MyCourse, MyLesson, Step } from '../domain/library';
import { lowerFirst, splitName } from '../lib/text';
import { Name, dueText } from './parts';

/** 252 → „04:12“ */
export const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/** „Остават 5 минути и 48 секунди“ */
export function leftText(seconds: number): string {
  const m = Math.floor(seconds / 60), s = seconds % 60;
  const parts = [m && `${m} ${m === 1 ? 'минута' : 'минути'}`, s && `${s} ${s === 1 ? 'секунда' : 'секунди'}`].filter(Boolean);
  return `${parts.length === 1 && m + s === 1 ? 'Остава' : 'Остават'} ${parts.join(' и ')}`;
}

/** Срокът като край на изречение: „15 март.“, но „15 март 2028 г.“ вече има точка. */
export const dueSentence = (l: MyLesson, now: number) => dueText(l, now).replace(/\.?$/, '.');

/** „Продължете с Нух“, но „със Салих“. */
const withWord = (l: MyLesson) => (/^[сз]/i.test(splitName(l.title).name) ? 'със' : 'с');

export const StepTitle: FC<{ step: Step; now: number }> = ({ step, now }) => {
  const { kind, watch: l, upcoming } = step;
  if (kind === 'soon') return <>Първият урок за вас {lowerFirst(dueText(upcoming!, now))}</>;
  if (!l) return <>{upcoming ? 'Гледали сте всички готови уроци' : 'Гледали сте целия курс'}</>;
  if (kind === 'next') return <>Следва <Name title={l.title} /></>;
  return <>{kind === 'continue' ? 'Продължете' : 'Започнете'} {withWord(l)} <Name title={l.title} /></>;
};

export const stepButton = (l: MyLesson) => (l.startS > 0 ? `Продължи от ${clock(l.startS)}` : l.state === 'watched' ? 'Гледай пак' : 'Гледай урока');

/** „Гледали сте 2 от 3 готови урока. Следващият излиза до 15 март.“ */
export function countText(c: MyCourse, now: number): string {
  const ready = c.lessons.filter((l) => l.published).length, watched = c.lessons.filter((l) => l.state === 'watched').length;
  const next = c.lessons.find((l) => !l.published);
  return `${ready ? `Гледали сте ${watched} от ${ready} ${ready === 1 ? 'готов урок' : 'готови урока'}.` : 'Още няма готов урок.'}${next ? ` Следващият ${lowerFirst(dueSentence(next, now))}` : ''}`;
}
