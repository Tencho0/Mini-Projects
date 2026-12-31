/** Обединява изгледани части [от, до] в секунди и връща общата им дължина. Повторно гледане не се брои два пъти. */
export function watchedSeconds(parts) {
  let total = 0, end = -Infinity;
  for (const [a, b] of [...parts].sort((x, y) => x[0] - y[0])) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total;
}
