import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { CommerceJournal } from './journal.ts';
import type { ClientSession } from './auth.ts';
import { boundHttpWork } from '../../packages/contracts/admission.ts';
import { guestIdleMs } from '../../packages/contracts/guest-session.ts';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const rawCookie = (request: FastifyRequest) => request.headers.cookie?.split(';').map(part => part.trim().split('='))
  .find(([key]) => key === '__Host-smo_guest')?.[1];
export function guestClientSession(journal: CommerceJournal, request: FastifyRequest): ClientSession | undefined {
  const raw = rawCookie(request);
  if (!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw)) return;
  const row = journal.db.prepare('SELECT * FROM guests WHERE id=? AND expires>?').get(hash(raw), Date.now());
  if (!row) return;
  // Guests are idle-timed: every request slides the deadline (GUEST_IDLE_MINUTES); an idle guest's chats and cart go away.
  journal.db.prepare('UPDATE guests SET expires=? WHERE id=?').run(Date.now() + guestIdleMs(), String(row.id));
  return { id: String(row.id), owner: String(row.id), accessToken: `Guest ${raw}`, csrf: String(row.csrf), account: 'Guest shopper' };
}
export function requireGuestClientSession(journal: CommerceJournal, request: FastifyRequest, csrf?: string) {
  const session = guestClientSession(journal, request);
  if (!session) throw new Error('shopping_session_required');
  if (request.method === 'POST' && (request.headers.origin !== `https://${request.headers.host}` || csrf !== session.csrf)) throw new Error('csrf_denied');
  return session;
}
// The API ended this guest's shopping session (idle too long): forget the guest so the next page load starts a new one.
export function endGuest(journal: CommerceJournal, owner: string) {
  journal.db.prepare('DELETE FROM guests WHERE id=?').run(owner);
}
export function registerGuestClient(app: FastifyInstance, journal: CommerceJournal) {
  boundHttpWork(app, url => !url.startsWith('/.well-known/') && !url.startsWith('/assets/'));
  app.addHook('onRequest', async (request, reply) => {
    if (request.method !== 'GET' || request.url.startsWith('/.well-known/') || request.url.startsWith('/assets/') || guestClientSession(journal, request)) return;
    journal.db.prepare('DELETE FROM chat_messages WHERE owner NOT IN (SELECT id FROM guests WHERE expires>?)').run(Date.now());
    journal.db.prepare('DELETE FROM conversations WHERE owner NOT IN (SELECT id FROM guests WHERE expires>?)').run(Date.now());
    journal.db.prepare('DELETE FROM shopping_state WHERE owner NOT IN (SELECT id FROM guests WHERE expires>?)').run(Date.now());
    journal.db.prepare('DELETE FROM guests WHERE expires<?').run(Date.now());
    if (Number(journal.db.prepare('SELECT count(*) AS n FROM guests').get()!.n) >= 1000) return reply.code(503).send('shopping_capacity_reached');
    const raw = random(); const id = hash(raw);
    journal.db.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)').run(id, random(), Date.now() + guestIdleMs());
    // The secret lives only in the HttpOnly browser cookie; SQLite retains a hash and CSRF metadata.
    request.headers.cookie = [...(request.headers.cookie ?? '').split(';').map(part => part.trim()).filter(part => part && !part.startsWith('__Host-smo_guest=')), `__Host-smo_guest=${raw}`].join('; ');
    // A browser-session cookie (no Max-Age/Expires): closing the browser ends the guest; the server idle deadline ends it otherwise.
    reply.header('set-cookie', `__Host-smo_guest=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`);
  });
}
