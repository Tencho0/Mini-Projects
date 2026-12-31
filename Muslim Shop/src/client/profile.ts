import type { Auth } from 'firebase/auth';
import { fail, link, wire } from './forms';

const root = document.getElementById('account')!;
const { email, remember } = root.dataset;

// Firebase се зарежда едва когато някой отвори смяна на имейл или парола.
let loading: Promise<{ sdk: typeof import('firebase/auth'); own: typeof import('./auth'); auth: Auth }> | undefined;
const load = () => (loading ??= Promise.all([import('./firebase'), import('./auth')])
  .then(([sdk, own]) => ({ sdk: sdk as unknown as typeof import('firebase/auth'), own, auth: own.connect(root.dataset) }))
  .catch((e) => { loading = undefined; throw e; }));

function setup(name: string, run: (v: (id: string) => string) => Promise<void>): void {
  const form = root.querySelector<HTMLFormElement>(`form[data-form="${name}"]`)!;
  form.closest('details')!.addEventListener('toggle', () => { load().catch(() => {}); }, { once: true });
  wire(form, async (v) => {
    await run(v);
    const done = form.parentElement!.querySelector<HTMLElement>('[data-done]')!;
    form.hidden = true; done.hidden = false; done.focus();
  }, async (e) => {
    const m = await load().catch(() => null);
    if (!m) return fail(form, 'Няма връзка. Проверете интернета и опитайте пак.');
    if (e instanceof Message) return fail(form, e.message);
    if (/invalid-credential|wrong-password|user-not-found/.test(m.own.codeOf(e))) {
      return fail(form, 'Сегашната парола не е вярна. Ако влизате с Google, първо ', link('си създайте парола', '/vhod?rezhim=parola'), '.');
    }
    fail(form, m.own.explain(e));
  });
}
class Message extends Error {}

setup('imeil', async (v) => {
  const to = v('ne');
  if (to.toLowerCase() === email) throw new Message('Това е сегашният ви имейл.');
  const { sdk, auth } = await load();
  const { user } = await sdk.signInWithEmailAndPassword(auth, email!, v('sp2'));
  await sdk.verifyBeforeUpdateEmail(user, to, { url: `${location.origin}/vhod` });
  await sdk.signOut(auth);
});

setup('parola', async (v) => {
  const { sdk, own, auth } = await load();
  const { user } = await sdk.signInWithEmailAndPassword(auth, email!, v('sp'));
  await sdk.updatePassword(user, v('np'));
  // Нов вход с новата парола: сървърът спира всички сесии отпреди смяната и дава нова на това устройство.
  try {
    await own.openSession(auth, (await sdk.signInWithEmailAndPassword(auth, email!, v('np'))).user, remember === '1');
  } catch {
    throw new Message('Паролата е сменена, но другите устройства още не са излезли. Натиснете „Изход отвсякъде“ по-долу и влезте с новата.');
  }
});
