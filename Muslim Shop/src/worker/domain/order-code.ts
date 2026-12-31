/** Код на заявка: 5 случайни цифри и контролна по Luhn. Сгрешена цифра или две разменени съседни се познават, без да търсим в базата. */
function check(five: string): number {
  // Отдясно наляво, като се удвоява първата: тя стои точно преди контролната.
  const sum = [...five].reverse().reduce((s, ch, i) => { const d = Number(ch) * (i % 2 === 0 ? 2 : 1); return s + (d > 9 ? d - 9 : d); }, 0);
  return (10 - (sum % 10)) % 10;
}
export const isCode = (s: string) => /^\d{6}$/.test(s) && check(s.slice(0, 5)) === Number(s[5]);

export function newCode(): string {
  let n: number;
  do { n = crypto.getRandomValues(new Uint32Array(1))[0]!; } while (n >= 4_294_900_000); // без това малките числа биха се падали по-често
  const five = String(n % 100_000).padStart(5, '0');
  return five + check(five);
}

/** „482919“, „482-919“ и „код 482 919“ → „482919“. null, ако не е точно един верен код. */
export function readCode(text: string): string | null {
  const digits = text.replace(/\D/g, '');
  return isCode(digits) ? digits : null;
}
