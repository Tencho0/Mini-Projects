/** Имейлите ги праща администраторът от своята поща. Адресите са само в скрито копие: списъкът може да издаде вероизповедание. */
export interface Letter { subject: string; body: string; emails: string[] }

export const BCC_LIMIT = 25;

export function groups(emails: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < emails.length; i += BCC_LIMIT) out.push(emails.slice(i, i + BCC_LIMIT));
  return out;
}

const enc = (s: string) => encodeURIComponent(s.replaceAll('\n', '\r\n'));
const address = (e: string) => enc(e).replace('%40', '@');

export function mailto({ subject, body }: Letter, bcc: string[]): string {
  return `mailto:?subject=${enc(subject)}&body=${enc(body)}&bcc=${bcc.map(address).join(',')}`;
}

export const newLessonLetter = (course: string, lesson: string, url: string) => ({
  subject: `Нов урок: ${lesson}`,
  body: `Здравейте!\nИзлезе нов урок в „${course}“: „${lesson}“. Гледайте го тук: ${url}`,
});

export const delayLetter = (lesson: string, due: string) => ({
  subject: `Нов срок за урока „${lesson}“`,
  body: `Здравейте!\nУрокът „${lesson}“ ще излезе до [нова дата] вместо до ${due}. Причината е: [причина].\nАко не искате да чакате, отговорете на този имейл и ще ви върнем парите.`,
});

/** Писмо до един човек, по неговата заявка. */
export interface Note { subject: string; body: string }
export const mailtoOne = (to: string, { subject, body }: Note) => `mailto:${address(to)}?subject=${enc(subject)}&body=${enc(body)}`;

/** Името го няма, след като мине срокът за пазенето му. */
const hello = (name: string | null) => { const first = name?.trim().split(/\s+/)[0]; return first ? `Здравейте, ${first}!` : 'Здравейте!'; };

export const accessLetter = (name: string | null, course: string): Note => ({
  subject: 'Достъпът ви е готов',
  body: `${hello(name)}\nПолучихме превода ви. Курсът „${course}“ ви чака в „Моите курсове“. Влезте с този имейл.\nПриятно гледане!`,
});

export const mistakeLetter = (name: string | null, course: string, code: string, waits: boolean, keepsAccess: boolean): Note => ({
  subject: 'Поправка по вашата заявка',
  body: `${hello(name)}\nПо грешка отбелязахме, че сме получили превода по заявка ${code} за „${course}“. ${keepsAccess ? 'Достъпът ви до курса остава.' : 'Още не сме, затова курсът засега е затворен.'} Извинете ни.\n${waits ? 'Заявката ви важи. Данните за превода са в „Профил“.' : 'Срокът на заявката е минал. Ако още искате курса, подайте нова.'} Ако вече сте превели, отговорете на този имейл.`,
});

export const refundLetter = (name: string | null, course: string, sum: string, keepsAccess: boolean): Note => ({
  subject: 'Върнахме ви сумата',
  body: `${hello(name)}\nВърнахме ви ${sum} с банков превод. Може да минат няколко дни, докато пристигнат.\nДостъпът ви до „${course}“ ${keepsAccess ? 'остава' : 'е спрян. Акаунтът ви остава'}.`,
});

export const withdrawalLetter = (name: string | null, when: string, refund: boolean): Note => ({
  subject: 'Получихме отказа ви',
  body: `${hello(name)}\nПолучихме отказа ви от договора на ${when}. ${refund ? 'Ще ви пишем, когато върнем сумата.' : 'Ще го проверим и ще ви пишем.'}`,
});

export const reminderLetter = (name: string | null, course: string, code: string, sum: string): Note => ({
  subject: 'Вашата заявка ви чака',
  body: `${hello(name)}\nЗаявката ви за „${course}“ още ни чака. Кодът е ${code}, а сумата е ${sum}. Ако сте се отказали, не е нужно да правите нищо.`,
});
