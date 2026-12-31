import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider, applyActionCode, browserPopupRedirectResolver, confirmPasswordReset, createUserWithEmailAndPassword,
  inMemoryPersistence, initializeAuth, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword,
  signInWithPopup, signOut, verifyBeforeUpdateEmail, verifyPasswordResetCode, type User,
} from 'firebase/auth';

const root = document.getElementById('login')!;
const msg = document.getElementById('msg')!;
const { project, key, embedded } = root.dataset as Record<string, string>;
const next = () => root.dataset.next!;
const auth = initializeAuth(
  initializeApp({ apiKey: key, authDomain: `${project}.firebaseapp.com`, projectId: project }),
  { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver },
);
auth.languageCode = 'bg';

type Mode = 'vhod' | 'registratsia' | 'parola' | 'imeil' | 'nova-parola';
const params = new URLSearchParams(location.search);
const back = () => ({ url: `${location.origin}/vhod?next=${encodeURIComponent(next())}` });
const say = (text: string) => { msg.textContent = text; };

const TEXT: Record<string, string> = {
  'auth/invalid-credential': 'Имейлът или паролата не съвпадат.',
  'auth/email-already-in-use': 'Този имейл вече има акаунт. Влезте или сменете паролата си.',
  'auth/weak-password': 'Паролата трябва да е поне 10 знака.',
  'auth/password-does-not-meet-requirements': 'Паролата трябва да е поне 10 знака.',
  'auth/too-many-requests': 'Твърде много опити. Изчакайте малко и опитайте пак.',
  'auth/network-request-failed': 'Няма връзка. Опитайте пак.',
  'auth/expired-action-code': 'Линкът е изтекъл. Поискайте нов.',
  'auth/invalid-action-code': 'Линкът вече е използван или е изтекъл. Поискайте нов.',
  'auth/admin-restricted-operation': 'Регистрацията още не е отворена.',
  'auth/operation-not-allowed': 'Регистрацията още не е отворена.',
  stale: 'Влезте отново.', closed: 'Регистрацията още не е отворена.',
  conflict: 'Имейлът е свързан с друг акаунт. Пишете ни.', unavailable: 'Временен проблем. Опитайте след малко.',
};
const explain = (e: unknown, google = false) => {
  const code = (e as { code?: string }).code ?? '';
  say(TEXT[code] ?? (google ? 'Входът с Google не стана. Влезте с имейл и парола.' : 'Нещо се обърка. Опитайте пак.'));
};

async function openSession(user: User, remember: boolean): Promise<void> {
  const res = await fetch('/api/sesiya', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id_token: await user.getIdToken(), remember }),
  });
  if (res.ok) { await signOut(auth); location.replace(next()); return; }
  const { error } = await res.json().catch(() => ({ error: '' })) as { error: string };
  if (error === 'unverified') return offerResend(user);
  await signOut(auth);
  throw { code: error };
}

function offerResend(user: User, sent = false): void {
  say(sent
    ? `Изпратихме писмо до ${user.email}. Отворете линка в него и после влезте отново. Проверете и папка Спам.`
    : `Първо потвърдете имейла си ${user.email} от писмото, което сте получили. Няма ли го, натиснете „Прати пак“.`);
  root.querySelector('#resend')?.remove();
  const b = document.createElement('button');
  b.id = 'resend'; b.type = 'button'; b.textContent = 'Прати пак';
  b.onclick = async () => {
    b.disabled = true;
    try { await sendEmailVerification(user, back()); say('Изпратихме ново писмо.'); } catch (e) { explain(e); }
    setTimeout(() => { b.disabled = false; }, 60_000);
  };
  root.appendChild(b);
}

function show(mode: Mode): void {
  const field = (name: string, label: string, type: string, autocomplete: string, extra = '') =>
    `<label>${label}<input name="${name}" type="${type}" autocomplete="${autocomplete}" required ${extra}></label>`;
  const email = field('email', 'Имейл', 'email', 'email');
  const old = field('password', 'Парола', 'password', 'current-password');
  const fresh = field('password', 'Нова парола (поне 10 знака)', 'password', 'new-password', 'minlength="10"');
  const remember = '<label class="row"><input type="checkbox" name="remember"> Запомни ме на това устройство за 30 дни</label>';
  const forms: Record<Mode, [string, string]> = {
    vhod: [email + old + remember, 'Влез'],
    registratsia: [email + fresh, 'Създай акаунт'],
    parola: [email, 'Прати линк за нова парола'],
    imeil: [email + old + field('new_email', 'Нов имейл', 'email', 'off'), 'Прати писмо до новия имейл'],
    'nova-parola': [fresh, 'Запази паролата'],
  };
  const [fields, label] = forms[mode];
  root.innerHTML = `<form><fieldset>${fields}<button>${label}</button></fieldset></form>`
    + (mode === 'vhod' && !embedded ? '<button type="button" id="google">Вход с Google</button>' : '')
    + (mode === 'vhod' && embedded ? '<p>За вход с Google отворете страницата в Chrome или Safari.</p>' : '')
    + '<nav><button type="button" data-go="vhod">Вход</button> <button type="button" data-go="registratsia">Регистрация</button> <button type="button" data-go="parola">Забравена парола</button></nav>';

  const form = root.querySelector('form')!;
  const set = root.querySelector('fieldset')!;
  root.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => { b.onclick = () => { say(''); show(b.dataset.go as Mode); }; });
  const google = root.querySelector<HTMLButtonElement>('#google');
  if (google) google.onclick = () => { // без await преди popup, иначе браузърът го блокира
    const keep = form.querySelector<HTMLInputElement>('[name=remember]')!.checked;
    signInWithPopup(auth, new GoogleAuthProvider()).then((r) => openSession(r.user, keep)).catch((e) => explain(e, true));
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(form);
    const val = (n: string) => String(f.get(n) ?? '');
    set.disabled = true; say('Момент…');
    try { await submit(mode, val, f.has('remember')); } catch (e) { explain(e); } finally { set.disabled = false; }
  };
}

async function submit(mode: Mode, val: (n: string) => string, remember: boolean): Promise<void> {
  const mail = val('email').trim();
  if (mode === 'vhod') {
    await openSession((await signInWithEmailAndPassword(auth, mail, val('password'))).user, remember);
  } else if (mode === 'registratsia') {
    const { user } = await createUserWithEmailAndPassword(auth, mail, val('password'));
    const sent = await sendEmailVerification(user, back()).then(() => true, () => false);
    offerResend(user, sent);
  } else if (mode === 'parola') {
    await sendPasswordResetEmail(auth, mail, back()).catch((e) => { if (e.code !== 'auth/user-not-found') throw e; });
    say('Ако има акаунт с този имейл, изпратихме линк за нова парола.');
  } else if (mode === 'imeil') {
    const { user } = await signInWithEmailAndPassword(auth, mail, val('password'));
    await verifyBeforeUpdateEmail(user, val('new_email').trim(), back());
    await signOut(auth);
    say('Изпратихме писмо до новия адрес. Имейлът се сменя, когато отворите линка в него.');
  } else {
    const code = params.get('oobCode')!;
    const account = await verifyPasswordResetCode(auth, code);
    await confirmPasswordReset(auth, code, val('password'));
    // Входът веднага след смяната анулира старите сесии (validSince).
    try {
      await openSession((await signInWithEmailAndPassword(auth, account, val('password'))).user, false);
    } catch {
      show('vhod');
      say('Паролата е сменена. Влезте с нея, за да излязат другите устройства.');
    }
  }
}

async function handleEmailLink(): Promise<void> {
  const action = params.get('mode');
  const code = params.get('oobCode') ?? '';
  if (action === 'resetPassword') return show('nova-parola');
  if (action !== 'verifyEmail' && action !== 'verifyAndChangeEmail' && action !== 'recoverEmail') return show('vhod');
  // Изисква натискане: програма, която само отваря линка, не потвърждава имейла.
  root.innerHTML = '<button id="ok">Потвърждавам</button>';
  say(action === 'recoverEmail'
    ? 'Връщане на стария имейл. Ако не сте искали смяна, след това сменете и паролата си.'
    : 'Потвърдете, че този имейл е ваш и че вие поискахте това. Ако не сте вие, затворете страницата.');
  root.querySelector<HTMLButtonElement>('#ok')!.onclick = async (ev) => {
    (ev.currentTarget as HTMLButtonElement).disabled = true;
    try {
      await applyActionCode(auth, code);
      show(action === 'recoverEmail' ? 'parola' : 'vhod');
      say(action === 'recoverEmail' ? 'Старият имейл е върнат. Сега си изберете нова парола.' : 'Готово. Сега влезте.');
    } catch (e) { show('vhod'); explain(e); }
  };
}

if (location.pathname === '/akaunt') {
  // Firebase носи адреса за връщане в continueUrl.
  try {
    const n = new URL(params.get('continueUrl') ?? '', location.origin);
    const target = n.origin === location.origin ? new URL(n.searchParams.get('next') ?? '/moite-kursove', location.origin) : null;
    if (target?.origin === location.origin) { root.dataset.next = target.href; }
  } catch { /* остава подразбирането */ }
  void handleEmailLink();
} else {
  const m = root.dataset.mode;
  show(m === 'parola' || m === 'imeil' || m === 'registratsia' ? m : 'vhod');
}
