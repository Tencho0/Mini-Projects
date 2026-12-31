import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export const googleKeys = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

export interface FirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  authTime: number;
  provider: 'password' | 'google.com';
  /** Номерът на Google профила, само ако човекът влиза с Google в момента. */
  googleId: string | null;
}

/** Хвърля грешка при всеки невалиден токен. */
export async function verifyFirebaseToken(
  token: string, projectId: string, keys: JWTVerifyGetKey, now: number,
): Promise<FirebaseIdentity> {
  const { payload } = await jwtVerify(token, keys, {
    algorithms: ['RS256'],
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    maxTokenAge: '1h',
    clockTolerance: 5,
    requiredClaims: ['exp', 'iat', 'sub', 'auth_time'],
    currentDate: new Date(now * 1000),
  });
  const { sub, email, email_verified, auth_time } = payload;
  if (!sub) throw new Error('empty sub');
  if (typeof auth_time !== 'number' || auth_time > now + 5) throw new Error('bad auth_time');
  if (typeof email !== 'string' || !email) throw new Error('no email');

  const fb = payload.firebase as { sign_in_provider?: string; identities?: Record<string, unknown> } | undefined;
  const provider = fb?.sign_in_provider;
  if (provider !== 'password' && provider !== 'google.com') throw new Error('bad provider');
  const google = fb?.identities?.['google.com'];
  const googleId = provider === 'google.com' && Array.isArray(google) && google.length === 1
    ? String(google[0]) : null;

  return { uid: sub, email: email.trim().toLowerCase(), emailVerified: email_verified === true, authTime: auth_time, provider, googleId };
}

export interface AccountState { validSince: number; disabled: boolean; email: string; emailVerified: boolean;
  /** Имейлът на свързания Google профил. Може да е чужд: който знае паролата, може да свърже свой. */
  googleEmail: string | null }
export type AccountLookup = (idToken: string, apiKey: string) => Promise<AccountState>;

export type UnlinkGoogle = (idToken: string, apiKey: string) => Promise<void>;
/** Маха свързания Google профил от акаунта. */
export const unlinkGoogle: UnlinkGoogle = async (idToken, apiKey) => {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:update?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken, deleteProvider: ['google.com'] }),
  });
  if (!res.ok) throw new Error(`accounts:update ${res.status}`);
};

/** Състоянието на акаунта във Firebase. validSince се мести напред при смяна на парола. */
export const lookupAccount: AccountLookup = async (idToken, apiKey) => {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
  });
  if (!res.ok) throw new Error(`accounts:lookup ${res.status}`);
  const user = (await res.json<{ users?: { validSince?: string; disabled?: boolean; email?: string; emailVerified?: boolean; providerUserInfo?: { providerId?: string; email?: string }[] }[] }>()).users?.[0];
  if (!user) throw new Error('accounts:lookup empty');
  return { validSince: Number(user.validSince ?? 0), disabled: user.disabled === true,
    email: (user.email ?? '').trim().toLowerCase(), emailVerified: user.emailVerified === true,
    googleEmail: user.providerUserInfo?.find((p) => p.providerId === 'google.com')?.email?.trim().toLowerCase() ?? null };
};
