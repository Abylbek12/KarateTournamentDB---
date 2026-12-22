// Checks of the Google sign-in on the real server in a throwaway data folder; Google itself is replaced by a stub.
// Run: npm run test:google
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

let failures = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ' — ' + JSON.stringify(detail)}`);
  if (!ok) failures++;
};
const PORT = 4100 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'google-test-'));
const ADMIN = { email: 'admin@test.localhost', password: 'test-admin-password-1' };
const CONSENTS = { terms: true, personalData: true, version: 'test' };

// The stub answers the token request with the claims that the test puts into the "code"
const stub = `const real = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url) !== 'https://oauth2.googleapis.com/token') return real(url, init);
  const p = new URLSearchParams(init.body);
  if (p.get('client_secret') !== 'gsecret' || p.get('redirect_uri') !== '${BASE}/auth/callback') return Response.json({ error: 'invalid_client' }, { status: 401 });
  return Response.json({ id_token: 'h.' + p.get('code') + '.s' });
};`;
const server = spawn(
  process.execPath,
  ['--import', `data:text/javascript,${encodeURIComponent(stub)}`, '--import', 'tsx', 'server.ts', '--production'],
  {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, DATABASE_URL: '', POSTGRES_URL: '', VERCEL: '', ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password, GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret' },
    stdio: 'ignore'
  }
);

const client = () => {
  const jar = new Map<string, string>();
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await fetch(BASE + url, {
      method,
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    for (const c of r.headers.getSetCookie()) {
      const [k, v] = c.split(';')[0].split(/=(.*)/s);
      if (v && !/Expires=Thu, 01 Jan 1970/.test(c)) jar.set(k, v);
      else jar.delete(k);
    }
    const text = await r.text();
    let data: any = null;
    try { data = JSON.parse(text); } catch { /* page */ }
    return { status: r.status, data, location: r.headers.get('location') || '' };
  };
  /** Goes to Google and back; "claims" are what Google would confirm. */
  const google = async (claims: Record<string, unknown> = {}, opts: { query?: string; state?: string; error?: string } = {}) => {
    const start = await call('GET', `/api/auth/google/start${opts.query || ''}`);
    const q = new URL(start.location).searchParams;
    const full = { iss: 'https://accounts.google.com', aud: 'gid', exp: Date.now() / 1000 + 600, nonce: q.get('nonce'), email_verified: true, name: 'Асан Асанов', ...claims };
    const back = new URLSearchParams({ state: opts.state ?? q.get('state')! });
    if (opts.error) back.set('error', opts.error);
    else back.set('code', Buffer.from(JSON.stringify(full)).toString('base64url'));
    return { ...(await call('GET', `/auth/callback?${back}`)), q };
  };
  const me = async () => (await call('GET', '/api/auth/me')).data;
  return { call, google, me };
};

async function run() {
  for (let i = 0; ; i++) {
    try { await fetch(`${BASE}/api/health`); break; } catch { if (i > 100) throw new Error('server did not start'); await new Promise((r) => setTimeout(r, 200)); }
  }
  const c = client();
  check('health: Google is on', (await c.call('GET', '/api/health')).data.googleSignIn === true);
  check('Facebook is gone', (await c.call('GET', '/api/auth/facebook/url')).data?.url === undefined);

  let r = await c.google({ email: 'New.Person@gmail.com' });
  check('goes to Google with the right return address', r.q.get('redirect_uri') === `${BASE}/auth/callback` && r.q.get('client_id') === 'gid');
  check('new person → sign-up form', r.location === '/?google=new', r.location);
  check('no account and no sign-in before consent', !(await c.me()).authenticated);
  check('form gets the confirmed e-mail', (await c.call('GET', '/api/auth/google/pending')).data.pending?.email === 'new.person@gmail.com');
  const form = { google: true, fullName: 'Асан Асанов', role: 'admin', email: 'other@evil.test' };
  check('consents are required', (await c.call('POST', '/api/auth/register', form)).status === 400);
  const reg = await c.call('POST', '/api/auth/register', { ...form, consents: CONSENTS });
  check('account: e-mail from Google, role cannot be raised', reg.data.user?.email === 'new.person@gmail.com' && reg.data.user?.role === 'athlete' && reg.data.user?.provider === 'google', reg);
  check('signed in after sign-up', (await c.me()).authenticated === true);
  check('sign-up answer cannot be used twice', (await c.call('POST', '/api/auth/register', { ...form, consents: CONSENTS })).status === 400);
  check('without Google the flag does nothing', (await client().call('POST', '/api/auth/register', { ...form, consents: CONSENTS })).status === 400);

  const c2 = client();
  r = await c2.google({ email: 'new.person@gmail.com' });
  check('second time → signed in at once', r.location === '/?google=ok' && (await c2.me()).user?.email === 'new.person@gmail.com', r.location);
  check('Google account has no password sign-in', (await client().call('POST', '/api/auth/login', { email: 'new.person@gmail.com', password: 'whatever1' })).status === 401);

  const old = client();
  await old.call('POST', '/api/auth/register', { fullName: 'Тренер', email: 'coach@gmail.com', password: 'coach-pass-1', role: 'club_coach', consents: CONSENTS });
  const owner = client();
  r = await owner.google({ email: 'coach@gmail.com' });
  const me = await owner.me();
  check('existing account: same account, role kept', r.location === '/?google=ok' && me.user?.role === 'club_coach', me);
  check('old password and old sign-ins stop working', !(await old.me()).authenticated && (await client().call('POST', '/api/auth/login', { email: 'coach@gmail.com', password: 'coach-pass-1' })).status === 401);

  const adm = client();
  await adm.google({ email: ADMIN.email });
  check('administrator signs in with Google', (await adm.me()).user?.role === 'admin');
  check('administrator keeps the password', (await client().call('POST', '/api/auth/login', ADMIN)).status === 200);

  const bad = async (name: string, claims: Record<string, unknown>, opts = {}, want = 'failed') => {
    const x = client();
    const res = await x.google({ email: 'new.person@gmail.com', ...claims }, opts);
    check(`refused: ${name}`, res.location === `/?google=${want}` && !(await x.me()).authenticated, res.location);
  };
  await bad('e-mail not verified', { email_verified: false });
  await bad('token for another site', { aud: 'someone-else' });
  await bad('other issuer', { iss: 'https://evil.test' });
  await bad('expired token', { exp: 1 });
  await bad('foreign nonce', { nonce: 'x' });
  await bad('foreign state', {}, { state: 'щ'.repeat(32) }, 'expired');
  await bad('cancelled by the person', {}, { error: 'access_denied' }, 'cancelled');
  check('callback without a start', (await client().call('GET', '/auth/callback?code=x&state=y')).location === '/?google=expired');

  const invite = (await adm.call('POST', '/api/admin/invites', { role: 'tatami_referee' })).data.token;
  const ref = client();
  r = await ref.google({ email: 'referee@gmail.com' }, { query: `?invite=${invite}` });
  check('invitation survives the trip to Google', r.location === `/?google=new&invite=${invite}`, r.location);
  const refReg = await ref.call('POST', '/api/auth/register', { google: true, fullName: 'Судья', inviteToken: invite, consents: CONSENTS });
  check('invited referee gets the role', refReg.data.user?.role === 'tatami_referee', refReg.data);
}

run()
  .catch((e) => { console.error(e); failures++; })
  .finally(() => {
    server.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); }
    console.log('\ngoogle sign-in: all checks passed');
    process.exit(0);
  });
