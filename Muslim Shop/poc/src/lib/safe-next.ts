/** Приема само адрес в същия сайт. Връща пълен href, никога само pathname. */
export function safeNext(next: string | null | undefined, origin: string): string {
  const fallback = `${origin}/moite-kursove`;
  if (!next) return fallback;
  try {
    const u = new URL(next, origin);
    return u.origin === origin && !u.username && !u.password ? u.href : fallback;
  } catch {
    return fallback;
  }
}
