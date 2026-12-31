import type { FC, PropsWithChildren } from 'hono/jsx';
import { Icon } from './parts';

interface FieldProps {
  id: string; label: string; type: 'email' | 'password'; autocomplete: string; error: string;
  hint?: string; min?: number; value?: string;
}
/** Поле с етикет над него и грешка под него. Показва и скрива грешките client/forms.ts. */
export const Field: FC<PropsWithChildren<FieldProps>> = ({ id, label, type, autocomplete, error, hint, min, value, children }) => (
  <div class="f">
    <div class="top2"><label for={id}>{label}</label>{children}</div>
    {hint && <span class="hint" id={`${id}-h`}>{hint}</span>}
    <input id={id} name={id} type={type} required autocomplete={autocomplete} minlength={min} value={value} aria-describedby={hint ? `${id}-h` : undefined} />
    <span class="er" id={`${id}-e`} hidden><Icon name="warning-circle" /><span>{error}</span></span>
  </div>
);

export const EMAIL_ERROR = 'Напишете целия имейл, например ime@example.com.';
export const PASSWORD_HINT = 'Поне 10 знака. Може да е кратко изречение.';
export const PASSWORD_ERROR = 'Паролата трябва да е поне 10 знака.';
export const MIN_PASSWORD = 10;

/**
 * Бутонът е изключен, докато се зареди скриптът: иначе браузърът би изпратил паролата до нашия сървър.
 * Паролата отива само при Firebase.
 */
export const Submit: FC<PropsWithChildren> = ({ children }) => <button class="btn" data-send disabled>{children}</button>;

export const NoScript: FC = () => (
  <noscript><p class="note">За вход е нужен JavaScript. Включете го в настройките на браузъра и презаредете страницата.</p></noscript>
);

/** Ред, който се отваря: действие с обяснение. */
export const Fold: FC<PropsWithChildren<{ title: string; note: string; open: string }>> = ({ title, note, open, children }) => (
  <li><details>
    <summary><span><b>{title}</b><span class="muted">{note}</span></span><span class="act"><span class="o">{open}</span><span class="c">Затвори</span></span></summary>
    {children}
  </details></li>
);
