/** Имейлите ги праща администраторът от своята поща. Адресите са само в скрито копие: списъкът може да издаде вероизповедание. */
export interface Letter { subject: string; body: string; emails: string[] }

export const BCC_LIMIT = 25;

export function groups(emails: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < emails.length; i += BCC_LIMIT) out.push(emails.slice(i, i + BCC_LIMIT));
  return out;
}

export function mailto({ subject, body }: Letter, bcc: string[]): string {
  const enc = (s: string) => encodeURIComponent(s.replaceAll('\n', '\r\n'));
  return `mailto:?subject=${enc(subject)}&body=${enc(body)}&bcc=${bcc.map((e) => enc(e).replace('%40', '@')).join(',')}`;
}

export const newLessonLetter = (course: string, lesson: string, url: string) => ({
  subject: `Нов урок: ${lesson}`,
  body: `Здравейте!\nИзлезе нов урок в „${course}“: „${lesson}“. Гледайте го тук: ${url}`,
});

export const delayLetter = (lesson: string, due: string) => ({
  subject: `Нов срок за урока „${lesson}“`,
  body: `Здравейте!\nУрокът „${lesson}“ ще излезе до [нова дата] вместо до ${due}. Причината е: [причина].\nАко не искате да чакате, отговорете на този имейл и ще ви върнем парите.`,
});
