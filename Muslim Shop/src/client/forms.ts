/** Проверка на полетата и съобщения под тях. Без нея браузърът показва свои текстове на своя език. */
const byId = (id: string) => document.getElementById(id);

export function mark(input: HTMLInputElement, bad: boolean): void {
  const hint = byId(`${input.id}-h`), error = byId(`${input.id}-e`)!;
  input.setAttribute('aria-invalid', String(bad));
  const ids = [hint?.id, bad && error.id].filter(Boolean).join(' ');
  if (ids) input.setAttribute('aria-describedby', ids); else input.removeAttribute('aria-describedby');
  error.hidden = !bad;
}

type Part = string | HTMLElement;

/** Грешка над полетата. Частите са текст или готови връзки, никога HTML. */
export function fail(form: HTMLFormElement, ...parts: Part[]): void {
  const box = form.querySelector<HTMLElement>('.srv')!;
  box.replaceChildren(...parts);
  box.hidden = parts.length === 0;
}
export const link = (text: string, href: string) => Object.assign(document.createElement('a'), { className: 'lk', href, textContent: text });

/** Включва формуляра. run се вика само с верни полета и никога два пъти едновременно. */
export function wire(form: HTMLFormElement, run: (value: (id: string) => string) => Promise<void>, onError: (e: unknown) => void): void {
  form.noValidate = true;
  const inputs = [...form.querySelectorAll<HTMLInputElement>('input[required]')];
  const button = form.querySelector<HTMLButtonElement>('[data-send]')!;
  const label = button.textContent!;
  let busy = false;
  for (const i of inputs) i.addEventListener('input', () => { if (i.getAttribute('aria-invalid') === 'true') mark(i, !i.checkValidity()); });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (busy) return;
    const bad = inputs.filter((i) => { const b = !i.checkValidity(); mark(i, b); return b; });
    if (bad[0]) return bad[0].focus();
    busy = true; fail(form);
    button.setAttribute('aria-disabled', 'true'); button.textContent = 'Момент…';
    // Паролата не се подрязва: интервалът в края ѝ е част от нея.
    try { await run((id) => { const i = byId(id) as HTMLInputElement; return i.type === 'email' ? i.value.trim() : i.value; }); } catch (e) { onError(e); }
    busy = false; button.removeAttribute('aria-disabled'); button.textContent = label;
  });
  button.disabled = false;
}
