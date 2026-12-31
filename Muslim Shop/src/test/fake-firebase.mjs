// Изкуствен Firebase за пробите в браузър: акаунти в паметта, писмата се събират в списък. Нищо не излиза от компютъра.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { SignJWT, decodeJwt, exportJWK, generateKeyPair } from 'jose';

export const PROJECT = 'e2e-project';
export async function fakeFirebase() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwks = { keys: [{ ...(await exportJWK(publicKey)), kid: 'e2e', alg: 'RS256' }] };
  const users = new Map(), letters = [];
  const now = () => Math.floor(Date.now() / 1000);
  const byEmail = (email) => [...users.values()].find((u) => u.email === email?.toLowerCase());
  const add = (email, password, verified = true, googleId) => {
    const u = { uid: randomUUID(), email, password, verified, googleId, validSince: 0 };
    users.set(u.uid, u);
    return u;
  };
  const token = (u) => new SignJWT({
    user_id: u.uid, email: u.email, email_verified: u.verified, auth_time: now(),
    firebase: { sign_in_provider: u.googleId ? 'google.com' : 'password', identities: u.googleId ? { 'google.com': [u.googleId] } : {} },
  }).setProtectedHeader({ alg: 'RS256', kid: 'e2e' }).setSubject(u.uid).setIssuer(`https://securetoken.google.com/${PROJECT}`)
    .setAudience(PROJECT).setIssuedAt().setExpirationTime('1h').sign(privateKey);
  const signedIn = async (u) => ({ idToken: await token(u), refreshToken: 'r', expiresIn: '3600', localId: u.uid, email: u.email });
  const refuse = (message) => { throw Object.assign(new Error(message), { refuse: true }); };
  const letter = (kind, u, email, continueUrl) => { letters.push({ kind, uid: u.uid, email, continueUrl, code: randomUUID(), used: false }); };
  const spend = (code, use) => {
    const l = letters.find((x) => x.code === code && !x.used);
    if (!l) refuse('INVALID_OOB_CODE');
    if (use) l.used = true;
    return l;
  };

  const actions = {
    async 'accounts:signUp'(b) { if (byEmail(b.email)) refuse('EMAIL_EXISTS'); return signedIn(add(b.email.toLowerCase(), b.password, false)); },
    async 'accounts:signInWithPassword'(b) { const u = byEmail(b.email); if (!u || u.password !== b.password) refuse('INVALID_LOGIN_CREDENTIALS'); return signedIn(u); },
    async 'accounts:lookup'(b) {
      const u = users.get(decodeJwt(b.idToken).sub);
      return { users: [{ localId: u.uid, email: u.email, emailVerified: u.verified, validSince: String(u.validSince), providerUserInfo: [{ providerId: 'password', email: u.email }] }] };
    },
    async 'accounts:sendOobCode'(b) {
      const u = b.idToken ? users.get(decodeJwt(b.idToken).sub) : byEmail(b.email);
      if (u) letter(b.requestType, u, b.newEmail ?? u.email, b.continueUrl);
      return { email: b.email };
    },
    async 'accounts:resetPassword'(b) {
      const l = spend(b.oobCode, !!b.newPassword), u = users.get(l.uid);
      if (b.newPassword) Object.assign(u, { password: b.newPassword, verified: true, validSince: now() });
      return { email: u.email, requestType: 'PASSWORD_RESET' };
    },
    async 'accounts:update'(b) {
      if (b.oobCode) {
        const l = spend(b.oobCode, true), u = users.get(l.uid);
        Object.assign(u, { verified: true, email: l.email, ...(l.kind === 'VERIFY_AND_CHANGE_EMAIL' ? { validSince: now() } : {}) });
        return { email: u.email };
      }
      const u = users.get(decodeJwt(b.idToken).sub);
      Object.assign(u, { password: b.password, validSince: now() });
      return signedIn(u);
    },
  };
  const calls = [];
  /** Отговаря в браузъра вместо identitytoolkit.googleapis.com. */
  async function answer(route) {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    const name = new URL(route.request().url()).pathname.split('/').pop();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    calls.push(name);
    try {
      if (!actions[name]) refuse('NOT_FOUND');
      return await route.fulfill({ status: 200, headers, json: await actions[name](route.request().postDataJSON()) });
    } catch (e) {
      if (!e.refuse) console.error(name, e);
      return route.fulfill({ status: 400, headers, json: { error: { code: 400, message: e.message } } });
    }
  }
  // Това пита сървърът на сайта, вместо accounts:lookup.
  const server = createServer(async (req, res) => {
    let body = ''; for await (const part of req) body += part;
    const u = users.get(decodeJwt(body).sub);
    res.end(JSON.stringify({ validSince: u.validSince, disabled: false, email: u.email, emailVerified: u.verified, googleEmail: u.googleId ? u.email : null }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { jwks, url: `http://127.0.0.1:${server.address().port}`, users, letters, calls, add, token, answer, close: () => server.close() };
}
