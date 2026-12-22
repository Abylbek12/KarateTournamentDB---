// Sign-in with Google (OAuth 2.0 / OpenID Connect, server-side code exchange).
// Both handlers run before the database middleware: while Google answers, other requests are not blocked.
import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { parseCookies, isSecureRequest } from './store';

const FLOW_COOKIE = 'kt_oauth';
const FLOW_TTL_MS = 10 * 60 * 1000;
const env = (name: string) => (process.env[name] || '').trim();

export const isGoogleConfigured = () => !!env('GOOGLE_CLIENT_ID') && !!env('GOOGLE_CLIENT_SECRET');

export type GoogleErrorCode = 'cancelled' | 'expired' | 'failed' | 'unavailable';
export interface GoogleResult {
  profile?: { email: string; name: string };
  error?: GoogleErrorCode;
  /** Invitation link the person came with (?invite=… or ?join=…), carried through Google. */
  invite?: string;
  join?: string;
}

const redirectUri = (req: Request) => `${isSecureRequest(req) ? 'https' : 'http'}://${req.get('host') || 'localhost:3000'}/auth/callback`;
const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const cookieOptions = (req: Request) => ({ httpOnly: true, sameSite: 'lax' as const, secure: isSecureRequest(req), path: '/' });

/** GET /api/auth/google/start — sends the browser to Google. */
export function startGoogleSignIn(req: Request, res: Response) {
  if (!isGoogleConfigured()) {
    res.redirect('/?google=unavailable');
    return;
  }
  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  const invite = /^[\w-]{1,100}$/.test(String(req.query.invite || '')) ? String(req.query.invite) : undefined;
  const join = req.query.join === 'coach' || req.query.join === 'athlete' ? req.query.join : undefined;
  const flow = Buffer.from(JSON.stringify({ state, nonce, invite, join })).toString('base64url');
  res.cookie(FLOW_COOKIE, flow, { ...cookieOptions(req), maxAge: FLOW_TTL_MS });
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: env('GOOGLE_CLIENT_ID'),
      redirect_uri: redirectUri(req),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      prompt: 'select_account'
    })}`
  );
}

/** Exchanges the code; the id_token comes straight from Google over TLS, so checking its fields is enough (OIDC Core 3.1.3.7). */
async function fetchProfile(code: string, redirect: string, nonce: string) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirect,
      client_id: env('GOOGLE_CLIENT_ID'),
      client_secret: env('GOOGLE_CLIENT_SECRET')
    }),
    signal: AbortSignal.timeout(10_000)
  });
  const tokens = (await r.json()) as { id_token?: string; error?: string };
  if (!r.ok || !tokens.id_token) throw new Error(`token endpoint: ${r.status} ${tokens.error || 'no id_token'}`);
  const claims = JSON.parse(Buffer.from(tokens.id_token.split('.')[1] || '', 'base64url').toString());
  if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') throw new Error('id_token: wrong issuer');
  if (claims.aud !== env('GOOGLE_CLIENT_ID')) throw new Error('id_token: wrong audience');
  if (!(Number(claims.exp) * 1000 > Date.now())) throw new Error('id_token: expired');
  if (claims.nonce !== nonce) throw new Error('id_token: wrong nonce');
  if (typeof claims.email !== 'string' || claims.email_verified !== true) throw new Error('id_token: e-mail is not verified');
  return { email: claims.email.trim().toLowerCase(), name: String(claims.name || '').trim().slice(0, 120) };
}

/** GET /auth/callback, first half: checks Google's answer and leaves the result in res.locals.google. */
export async function verifyGoogleCallback(req: Request, res: Response, next: NextFunction) {
  const result: GoogleResult = {};
  res.locals.google = result;
  res.setHeader('Cache-Control', 'no-store');
  let flow: { state?: string; nonce?: string; invite?: string; join?: string } = {};
  try {
    flow = JSON.parse(Buffer.from(parseCookies(req)[FLOW_COOKIE] || '', 'base64url').toString());
  } catch {
    /* no cookie or a broken one → handled below as an expired sign-in */
  }
  res.clearCookie(FLOW_COOKIE, cookieOptions(req));
  result.invite = flow.invite;
  result.join = flow.join;

  const { state, code, error } = req.query;
  if (!isGoogleConfigured()) result.error = 'unavailable';
  else if (!flow.state || !flow.nonce || typeof state !== 'string' || !same(state, flow.state)) result.error = 'expired';
  else if (error) result.error = error === 'access_denied' ? 'cancelled' : 'failed';
  else if (typeof code !== 'string' || !code) result.error = 'failed';
  else {
    try {
      result.profile = await fetchProfile(code, redirectUri(req), flow.nonce);
    } catch (err) {
      console.error('[auth] Google sign-in failed:', err instanceof Error ? err.message : err);
      result.error = 'failed';
    }
  }
  next();
}
