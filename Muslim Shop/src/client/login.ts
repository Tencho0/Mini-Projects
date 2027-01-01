import {
  GoogleAuthProvider, applyActionCode, browserPopupRedirectResolver, confirmPasswordReset, createUserWithEmailAndPassword, sendEmailVerification,
  sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, verifyPasswordResetCode, type User,
} from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import { codeOf, connect, explain, openSession } from './auth';
import { fail, link, wire } from './forms';

const root = document.getElementById('login')!;
const { next, start, link: kind } = root.dataset;
const auth = connect(root.dataset);
const googleButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-google]')];
// Отделна връзка: на телефони тя първо зарежда страница на Google и входът с парола не бива да я чака.
const googleAuth = googleButtons.length ? connect(root.dataset, browserPopupRedirectResolver) : null;
const code = new URLSearchParams(location.search).get('oobCode') ?? '';
const settings = () => ({ url: `${location.origin}/vhod?next=${encodeURIComponent(next!)}` });
const sections = [...root.querySelectorAll<HTMLElement>('[data-s]')];
const form = (name: string) => root.querySelector<HTMLFormElement>(`form[data-form="${name}"]`)!;
const field = (id: string) => document.getElementById(id) as HTMLInputElement;

/** Екраните се сменят с #, за да работи „Назад“. Тези по-долу имат смисъл само след стъпката преди тях. */
let waiting: User | null = null; // чака да потвърди имейла си
let reached = '';
const NEEDS = new Set(['pismo', 'link', 'potvarden', 'varnat', 'potvardi', 'nova-parola', 'nevaliden']);

function show(name: string, focus: boolean): void {
  const target = sections.find((s) => s.dataset.s === name) ?? sections.find((s) => s.dataset.s === start)!;
  for (const s of sections) s.hidden = s !== target;
  const heading = target.querySelector('h1')!;
  document.title = `${heading.textContent} | Мюсюлмански магазин`;
  if (focus) { scrollTo(0, 0); heading.focus(); }
}
function go(name: string): void {
  reached = name;
  if (location.hash === `#${name}`) show(name, true); else location.hash = name;
}
function fromHash(focus: boolean): void {
  const name = location.hash.slice(1);
  if (focus && name && !sections.some((s) => s.dataset.s === name)) return; // „Към съдържанието“ не сменя екрана
  show(!name || (NEEDS.has(name) && name !== reached && name !== start) ? start! : name, focus);
}
addEventListener('hashchange', () => fromHash(true));

const resend = document.getElementById('pak') as HTMLButtonElement, said = document.getElementById('prat')!;
let timer: ReturnType<typeof setInterval> | undefined;
/** Една минута между писмата: Firebase спира адрес, който иска твърде често. */
function pause(): void {
  let left = 60;
  clearInterval(timer);
  const tick = () => {
    resend.textContent = left ? `Прати пак след ${left} сек.` : 'Прати пак';
    resend.setAttribute('aria-disabled', String(left > 0));
    if (!left--) clearInterval(timer);
  };
  tick(); timer = setInterval(tick, 1000);
}
const showMail = (email: string) => { for (const m of root.querySelectorAll('[data-mail]')) m.textContent = email; };
async function sendLetter(user: User): Promise<void> {
  waiting = user;
  showMail(user.email ?? '');
  const sent = await sendEmailVerification(user, settings()).then(() => true, () => false);
  document.getElementById('prashta')!.textContent = sent ? 'Изпратихме писмо до' : 'Акаунтът е създаден, но писмото не тръгна. Натиснете „Прати пак“ за';
  said.textContent = '';
  if (sent) pause(); else { clearInterval(timer); resend.textContent = 'Прати пак'; resend.setAttribute('aria-disabled', 'false'); }
  go('pismo');
}
resend.addEventListener('click', async () => {
  if (resend.getAttribute('aria-disabled') === 'true') return;
  if (!waiting) return go('vhod');
  pause();
  try { await sendEmailVerification(waiting, settings()); said.textContent = 'Изпратихме ново писмо.'; } catch (e) { said.textContent = explain(e); }
});

const enter = async (user: User, remember: boolean, from: Auth = auth) => {
  await openSession(from, user, remember);
  location.replace(next!);
  await new Promise(() => {}); // бутонът остава „Момент…“, докато се отвори следващата страница
};
function loginFailed(f: HTMLFormElement) {
  return (e: unknown) => {
    if (codeOf(e) !== 'unverified') return fail(f, explain(e));
    const user = auth.currentUser!;
    const again = Object.assign(document.createElement('button'), { type: 'button', className: 'lk', textContent: 'Прати писмото пак' });
    again.onclick = () => { again.disabled = true; void sendLetter(user); };
    fail(f, 'Първо потвърдете имейла си от писмото, което сте получили. ', again);
  };
}

wire(form('vhod'), async (v) => enter((await signInWithEmailAndPassword(auth, v('im'), v('pa'))).user, field('zap').checked), loginFailed(form('vhod')));

wire(form('registratsia'), async (v) => {
  const { user } = await createUserWithEmailAndPassword(auth, v('rim'), v('rpa'));
  await sendLetter(user);
}, (e) => {
  if (codeOf(e) !== 'auth/email-already-in-use') return fail(form('registratsia'), explain(e));
  field('im').value = field('fim').value = field('rim').value.trim();
  fail(form('registratsia'), 'Този имейл вече има акаунт. ', link('Влезте', '#vhod'), ' или ', link('сменете паролата си', '#parola'), '.');
});

wire(form('parola'), async (v) => {
  // Отговорът е еднакъв, със или без акаунт.
  await sendPasswordResetEmail(auth, v('fim'), settings()).catch((e) => { if (codeOf(e) !== 'auth/user-not-found') throw e; });
  showMail(v('fim'));
  go('link');
}, (e) => fail(form('parola'), explain(e)));

const badLink = (e: unknown) => ['auth/expired-action-code', 'auth/invalid-action-code', 'auth/user-not-found'].includes(codeOf(e));

// Иска натискане: програма, която само отваря линка от писмото, не бива да потвърждава имейл.
wire(form('potvardi'), async () => {
  await applyActionCode(auth, code);
  go(kind === 'recoverEmail' ? 'varnat' : 'potvarden');
}, (e) => (badLink(e) ? go('nevaliden') : fail(form('potvardi'), explain(e))));

wire(form('nova-parola'), async (v) => {
  const email = await verifyPasswordResetCode(auth, code);
  await confirmPasswordReset(auth, code, v('npa'));
  // Входът веднага след смяната спира старите сесии на сървъра.
  try {
    await enter((await signInWithEmailAndPassword(auth, email, v('npa'))).user, false);
  } catch {
    field('im').value = email;
    fail(form('vhod'), 'Паролата е сменена. Влезте с нея, за да излязат другите устройства.');
    go('vhod');
  }
}, (e) => (badLink(e) ? go('nevaliden') : fail(form('nova-parola'), explain(e))));

for (const button of googleButtons) {
  const f = button.closest('section')!.querySelector('form')!;
  button.addEventListener('click', () => { // без await преди прозореца, иначе браузърът го спира
    const remember = field('zap').checked;
    fail(f);
    const google = new GoogleAuthProvider().setCustomParameters({ prompt: 'select_account' }); // иначе Google сам избира вече влезлия акаунт
    signInWithPopup(googleAuth!, google).then((r) => enter(r.user, remember, googleAuth!)).catch((e: unknown) => {
      const c = codeOf(e);
      if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return;
      const known = ['auth/network-request-failed', 'auth/admin-restricted-operation', 'auth/popup-blocked', 'auth/user-disabled'];
      fail(f, c.startsWith('auth/') && !known.includes(c)
        ? 'Входът с Google не се получи. Влезте с имейл и парола.' : explain(e));
    });
  });
  button.disabled = false;
}

if (start === 'nova-parola') verifyPasswordResetCode(auth, code).catch((e) => { if (badLink(e)) go('nevaliden'); });
fromHash(false);
