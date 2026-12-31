import { initializeApp } from 'firebase/app';
import { inMemoryPersistence, initializeAuth, signOut, type Auth, type PopupRedirectResolver, type User } from 'firebase/auth';

/** Токените на Firebase живеят само в паметта на страницата. Входът се пази от нашата бисквитка. */
export function connect(data: DOMStringMap, popup?: PopupRedirectResolver): Auth {
  const name = popup ? 'google' : 'parola';
  // Без това Firebase записва в браузъра кога е ползван („heartbeat“). Не ни трябва, а обещаваме да не пазим излишно.
  Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
  const auth = initializeAuth(
    initializeApp({ apiKey: data.key!, authDomain: `${data.project}.firebaseapp.com`, projectId: data.project! }, name),
    { persistence: inMemoryPersistence, popupRedirectResolver: popup },
  );
  auth.languageCode = 'bg';
  return auth;
}

export class ServerRefused extends Error { constructor(readonly code: string) { super(code); } }

/** Разменя входа във Firebase за нашата сесия. При непотвърден имейл човекът остава във Firebase, за да може да поиска ново писмо. */
export async function openSession(auth: Auth, user: User, remember: boolean): Promise<void> {
  const id_token = await user.getIdToken();
  const res = await fetch('/api/sesiya', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id_token, remember }),
  }).catch(() => { throw new ServerRefused('auth/network-request-failed'); });
  if (res.ok) return signOut(auth);
  const { error } = await res.json().catch(() => ({ error: '' })) as { error: string };
  if (error !== 'unverified') await signOut(auth);
  throw new ServerRefused(error);
}

const TEXT: Record<string, string> = {
  'auth/invalid-credential': 'Имейлът или паролата не съвпадат.',
  'auth/wrong-password': 'Имейлът или паролата не съвпадат.',
  'auth/user-not-found': 'Имейлът или паролата не съвпадат.',
  'auth/user-disabled': 'Този акаунт е спрян. Пишете ни от страницата „Помощ“.',
  'auth/invalid-email': 'Имейлът не е изписан правилно.',
  'auth/invalid-new-email': 'Новият имейл не е изписан правилно.',
  'auth/weak-password': 'Паролата трябва да е поне 10 знака.',
  'auth/password-does-not-meet-requirements': 'Паролата трябва да е поне 10 знака.',
  'auth/email-already-in-use': 'Този адрес вече е зает от друг акаунт.',
  'auth/popup-blocked': 'Браузърът спря прозореца на Google. Натиснете бутона още веднъж.',
  'auth/too-many-requests': 'Твърде много опити. Изчакайте малко и опитайте пак.',
  'auth/network-request-failed': 'Няма връзка. Проверете интернета и опитайте пак.',
  'auth/expired-action-code': 'Линкът е изтекъл.',
  'auth/invalid-action-code': 'Линкът вече е използван или е изтекъл.',
  'auth/admin-restricted-operation': 'Регистрацията още не е отворена.',
  'auth/operation-not-allowed': 'Регистрацията още не е отворена.',
  closed: 'Регистрацията още не е отворена.',
  google: 'Този Google профил не е с имейла на акаунта ви. Влезте с имейл и парола. Ако нямате парола, създайте си я от „Забравена парола“.',
  stale: 'Входът изтече. Влезте отново.',
  conflict: 'Имейлът е свързан с друг акаунт. Пишете ни от страницата „Помощ“.',
  unavailable: 'Временен проблем. Опитайте след малко.',
};
export const codeOf = (e: unknown) => String((e as { code?: unknown } | null)?.code ?? '');
export const explain = (e: unknown) => TEXT[codeOf(e)] ?? 'Нещо се обърка. Опитайте пак.';
