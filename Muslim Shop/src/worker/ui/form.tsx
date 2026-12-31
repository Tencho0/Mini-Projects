import type { FC, PropsWithChildren } from 'hono/jsx';
import { Icon } from './parts';

interface FieldProps {
  id: string; label: string; type: 'email' | 'password' | 'text'; autocomplete: string; error?: string;
  hint?: string; min?: number; max?: number; value?: string; bad?: boolean; focus?: boolean;
}
/** Поле с етикет над него и грешка под него. При входа и профила грешките показва client/forms.ts, при другите сървърът (bad). */
export const Field: FC<PropsWithChildren<FieldProps>> = ({ id, label, type, autocomplete, error, hint, min, max, value, bad, focus, children }) => (
  <div class="f">
    <div class="top2"><label for={id}>{label}</label>{children}</div>
    {hint && <span class="hint" id={`${id}-h`}>{hint}</span>}
    <input id={id} name={id} type={type} required autocomplete={autocomplete} minlength={min} maxlength={max} value={value} autofocus={focus || undefined}
      aria-invalid={bad ? 'true' : undefined} aria-describedby={[hint && `${id}-h`, bad && `${id}-e`].filter(Boolean).join(' ') || undefined} />
    <span class="er" id={`${id}-e`} hidden={!bad}><Icon name="warning-circle" /><span>{error}</span></span>
  </div>
);

/** Отметка с грешка от сървъра. */
export const Check: FC<PropsWithChildren<{ id: string; checked: boolean; error?: string; focus?: boolean }>> = ({ id, checked, error, focus, children }) => (
  <div class="ch">
    <input type="checkbox" id={id} name={id} value="1" required checked={checked} autofocus={focus || undefined}
      aria-invalid={error ? 'true' : 'false'} aria-describedby={error ? `${id}-e` : undefined} />
    <label for={id}>{children}</label>
    {error && <span class="er" id={`${id}-e`}><Icon name="warning-circle" /><span>{error}</span></span>}
  </div>
);
/** Първото сгрешено поле по реда на страницата: там отива фокусът, и без JavaScript. */
export const firstBad = (errors: Record<string, string>, order: string[]) => order.find((id) => errors[id]);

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
export const Fold: FC<PropsWithChildren<{ title: string; note: string; open: string; /** Отворен след отказ, за да се вижда какво да се поправи. */ shown?: boolean }>> = ({ title, note, open, shown, children }) => (
  <li><details open={shown}>
    <summary><span><b>{title}</b><span class="muted">{note}</span></span><span class="act"><span class="o">{open}</span><span class="c">Затвори</span></span></summary>
    {children}
  </details></li>
);
