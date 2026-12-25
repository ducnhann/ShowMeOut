import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requestFormJson } from '../../packages/contracts/ucp/remote.ts';
import { CommerceJournal } from './journal.ts';

export type LoginConfig = { issuer: string; clientId: string; clientSecret: string; audience: string; origin: string;
  scopes?: ('catalog:read' | 'catalog:write' | 'commerce:write')[]; returnPath?: '/shopping' | '/catalog'; namespace?: 'operator' };
export type ClientSession = { id: string; owner: string; accessToken: string; csrf: string; account: string; created?: number };
// A place to come back to after signing in: a path on this origin with an optional anchor, never another host. Anything else is ignored.
export function safeNext(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= 120 && /^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*(?:\?(?:order|case)=[0-9a-f-]{36})?)?(?:#[A-Za-z0-9_-]{1,40})?$/.test(value) ? value : undefined;
}
const random = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export function auth0TokenExchangeFailure(status: number, body: unknown) {
  if (status === 200) return 'invalid_token_response';
  const error = body && typeof body === 'object' ? (body as { error?: unknown }).error : undefined;
  return typeof error === 'string' && /^[a-z0-9_]{1,64}$/i.test(error) ? error.toLowerCase() : `http_${status}`;
}
const cookie = (request: FastifyRequest, name: string) => request.headers.cookie?.split(';').map(part => part.trim().split('='))
  .find(([key]) => key === name)?.[1];

export function clientSession(journal: CommerceJournal, request: FastifyRequest, namespace?: 'operator'): ClientSession | undefined {
  const raw = cookie(request, namespace ? '__Host-smo_operator' : '__Host-smo_ucp');
  if (!raw || !/^[\w-]{43}$/.test(raw)) return;
  const row = journal.db.prepare('SELECT * FROM sessions WHERE id=? AND expires>?').get(digest(raw), Date.now());
  if (!row) return;
  return { id: String(row.id), owner: String(row.owner), accessToken: String(row.access_token), csrf: String(row.csrf), account: String(row.account), created: Number(row.created ?? 0) };
}
export function requireClientSession(journal: CommerceJournal, request: FastifyRequest, csrf?: string, namespace?: 'operator') {
  const session = clientSession(journal, request, namespace);
  if (!session) throw new Error('sign_in_required');
  if (request.method !== 'GET' && (!csrf || csrf !== session.csrf)) throw new Error('csrf_denied');
  return session;
}
export function registerClientLogin(app: FastifyInstance, journal: CommerceJournal, config: LoginConfig) {
  const sessionCookie = config.namespace ? '__Host-smo_operator' : '__Host-smo_ucp';
  const loginCookie = config.namespace ? '__Host-smo_operator_login' : '__Host-smo_login';
  const scopes = z.array(z.enum(['catalog:read','catalog:write','commerce:write'])).min(1).parse(config.scopes ?? ['catalog:read','commerce:write']);
  const returnPath = z.enum(['/shopping','/catalog']).parse(config.returnPath ?? '/shopping');
  const issuer = new URL(config.issuer);
  if (issuer.protocol !== 'https:' || issuer.username || issuer.password || issuer.search || issuer.hash || issuer.pathname !== '/') throw new Error('invalid_login_issuer');
  const jwks = createRemoteJWKSet(new URL('.well-known/jwks.json', issuer));
  const redirectUri = `${config.origin}/auth/callback`;
  app.get('/login', async (request, reply) => {
    const state = random(); const verifier = random(); const nonce = random();
    const next = safeNext((request.query as { next?: unknown } | undefined)?.next) ?? null;
    journal.db.prepare('DELETE FROM logins WHERE expires<?').run(Date.now());
    journal.db.prepare('INSERT INTO logins(id,verifier,nonce,expires,next) VALUES(?,?,?,?,?)').run(digest(state), verifier, nonce, Date.now() + 600000, next);
    const url = new URL('authorize', issuer);
    url.search = new URLSearchParams({ response_type: 'code', client_id: config.clientId, redirect_uri: redirectUri,
      audience: config.audience, scope: ['openid','profile','email',...scopes].join(' '), prompt: 'login', state, nonce,
      code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') }).toString();
    return reply.header('set-cookie', `${loginCookie}=${state}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600`)
      .redirect(url.href);
  });
  app.get('/auth/callback', async (request, reply) => {
    const query = z.object({ code: z.string().min(1).max(4096), state: z.string().regex(/^[\w-]{43}$/) }).parse(request.query);
    if (cookie(request, loginCookie) !== query.state) throw new Error('login_state_denied');
    const loginRow = journal.db.prepare('DELETE FROM logins WHERE id=? AND expires>? RETURNING verifier,nonce,next').get(digest(query.state), Date.now());
    if (!loginRow) throw new Error('login_expired');
    const login = z.object({ verifier: z.string(), nonce: z.string(), next: z.string().nullable().optional() }).parse(loginRow);
    const result = await requestFormJson(new URL('oauth/token', issuer).href, { grant_type: 'authorization_code',
      client_id: config.clientId, client_secret: config.clientSecret, code: query.code, code_verifier: login.verifier, redirect_uri: redirectUri });
    const tokens = z.object({ access_token: z.string().min(1).max(8192), id_token: z.string().min(1).max(16384),
      token_type: z.literal('Bearer'), expires_in: z.number().int().positive().max(86400) }).safeParse(result.body);
    if (result.status !== 200 || !tokens.success) throw new Error(`login_exchange_failed_${auth0TokenExchangeFailure(result.status, result.body)}_check_auth0_api_access`);
    const claims = (await jwtVerify(tokens.data.id_token, jwks, { issuer: config.issuer, audience: config.clientId,
      algorithms: ['RS256'], requiredClaims: ['sub','exp','iat','nonce'] })).payload;
    if (claims.nonce !== login.nonce || !claims.sub) throw new Error('login_nonce_denied');
    const session = random(); const csrf = random(); const owner = digest(`${config.clientId}\0${claims.sub}`);
    const account = typeof claims.email === 'string' ? claims.email : typeof claims.name === 'string' ? claims.name : claims.sub;
    const expires = Math.min(Date.now() + 30 * 60 * 1000, Date.now() + tokens.data.expires_in * 1000, Number(claims.exp) * 1000);
    const maxAge = Math.max(0, Math.floor((expires - Date.now()) / 1000));
    journal.db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
    journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account,created) VALUES(?,?,?,?,?,?,?)')
      .run(digest(session), owner, tokens.data.access_token, csrf, expires, account, Date.now());
    return reply.header('set-cookie', [`${loginCookie}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`,
      `${sessionCookie}=${session}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`]).redirect(safeNext(login.next) ?? returnPath);
  });
  app.post('/logout', async (request, reply) => {
    const body = z.object({ csrf: z.string() }).strict().parse(request.body);
    const session = requireClientSession(journal, request, body.csrf, config.namespace);
    journal.db.prepare('DELETE FROM sessions WHERE id=?').run(session.id);
    return reply.header('set-cookie', `${sessionCookie}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`).redirect('/');
  });
}
