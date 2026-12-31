/** Приема само адрес в същия сайт. Връща пълен href, никога само pathname: „/.//evil.com“ би излязъл навън. */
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

/** Линковете от писмата носят нашия /vhod?next=… в continueUrl. */
export function nextFromContinue(continueUrl: string | null | undefined, origin: string): string {
  try {
    const u = new URL(continueUrl ?? '', origin);
    return safeNext(u.origin === origin ? u.searchParams.get('next') : null, origin);
  } catch {
    return safeNext(null, origin);
  }
}
