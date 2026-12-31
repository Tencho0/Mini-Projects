const ZONE = 'Europe/Sofia';
const year = new Intl.DateTimeFormat('en', { timeZone: ZONE, year: 'numeric' });
const dayMonth = new Intl.DateTimeFormat('bg-BG', { timeZone: ZONE, day: 'numeric', month: 'long' });

/** „15 март“ за тази година, „15 март 2027 г.“ за друга. */
export function date(unix: number, now: number): string {
  const d = new Date(unix * 1000), y = year.format(d);
  return dayMonth.format(d) + (y === year.format(new Date(now * 1000)) ? '' : ` ${y}\u00a0г.`);
}

/** 1990 → „19,90 €“, с твърд интервал. */
export const price = (cents: number) => `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}\u00a0€`;

const WORDS = ['нула', 'един', 'два', 'три', 'четири', 'пет', 'шест', 'седем', 'осем', 'девет', 'десет'];
/** „един урок“, „десет урока“, „12 урока“ */
export const lessonsText = (n: number) => `${WORDS[n] ?? n} ${n === 1 ? 'урок' : 'урока'}`;

export const minutes = (seconds: number) => {
  const m = Math.max(1, Math.round(seconds / 60));
  return `около ${m} ${m === 1 ? 'минута' : 'минути'}`;
};

export const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
export const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** „Ибрахим (мир на него): огънят“ → име „Ибрахим: огънят“ и почит, която се показва по-дребно на мястото си. */
export function splitName(title: string): { name: string; honour: string } {
  const m = /^(.+?) (\(мир на [^()]+\))(.*)$/.exec(title);
  return m ? { name: m[1]! + m[3]!, honour: m[2]! } : { name: title, honour: '' };
}
