import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { AppError } from '../../packages/contracts/errors.ts';
import { priceLines } from './commerce.ts';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const equal = (left: string, right: string) => {
  const a = Buffer.from(left); const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};
const cookie = (request: FastifyRequest, name: string) => request.headers.cookie?.split(';').map(value => value.trim().split('='))
  .find(([key]) => key === name)?.slice(1).join('=');
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const page = (title: string, body: string) => `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} · ShowMeOut retailer</title><style>body{font:16px system-ui;max-width:40rem;margin:3rem auto;padding:0 1rem;line-height:1.5}label,input,button{font:inherit}input,button{display:block;margin:.4rem 0 1rem;padding:.5rem;width:100%;box-sizing:border-box}</style><h1>${escape(title)}</h1>${body}</html>`;
const secure = (reply: { header(name: string, value: string): unknown }) => {
  reply.header('cache-control', 'no-store'); reply.header('referrer-policy', 'same-origin');
  reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
};

export async function seedBuyer(pool: Pool, subject: string, secret: string) {
  if (!subject || subject.length > 200 || secret.length < 32) throw new AppError('invalid_buyer');
  await pool.query('INSERT INTO buyers(subject,secret_hash) VALUES($1,$2) ON CONFLICT(subject) DO UPDATE SET secret_hash=excluded.secret_hash', [subject, hash(secret)]);
}

async function session(pool: Pool, request: FastifyRequest, checkoutId?: string) {
  const raw = cookie(request, '__Host-smo_session');
  if (!raw) throw new AppError('buyer_session_required', 401);
  const row = (await pool.query(`SELECT s.id AS session_id,s.subject,s.csrf_hash,s.reviewed_revision,c.* FROM checkout_sessions s
    JOIN checkouts c ON c.id=s.checkout_id WHERE s.token_hash=$1 AND s.expires_at>now() AND ($2::uuid IS NULL OR c.id=$2)`,
  [hash(raw), checkoutId ?? null])).rows[0];
  if (!row) throw new AppError('buyer_session_required', 401);
  return row;
}

export function registerHostedCheckout(app: FastifyInstance, pool: Pool) {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => {
    try { done(null, Object.fromEntries(new URLSearchParams(String(body)))); } catch (error) { done(error as Error); }
  });
  app.get('/checkout/continue', async (request, reply) => {
    const reference = z.object({ token: z.string().min(20).max(200) }).strict().parse(request.query).token;
    const csrf = token();
    const result = await pool.query(`UPDATE checkouts SET preauth_hash=$1 WHERE continuation_hash=$2 AND continuation_redeemed_at IS NULL
      AND continuation_expires_at>now() AND status='requires_buyer' RETURNING id`, [hash(csrf), hash(reference)]);
    if (!result.rowCount) throw new AppError('continuation_invalid', 404);
    secure(reply); reply.header('set-cookie', `__Host-smo_pre=${csrf}; Path=/; Secure; HttpOnly; SameSite=Lax`);
    const checkout = (await pool.query('SELECT buyer_subject FROM checkouts WHERE id=$1', [result.rows[0].id])).rows[0];
    const guestForm = checkout.buyer_subject ? '' : `<h2>Thanh toán không cần tài khoản</h2><p>Use synthetic information only. No payment is collected.</p><form method="post" action="/checkout/guest">
      <input type="hidden" name="token" value="${escape(reference)}"><input type="hidden" name="csrf" value="${escape(csrf)}">
      <label for="name">Tên người nhận</label><input id="name" name="name" required maxlength="100" autocomplete="name">
      <label for="phone">Số điện thoại</label><input id="phone" name="phone" required maxlength="20" autocomplete="tel">
      <label for="address">Địa chỉ giao hàng</label><input id="address" name="address" required minlength="5" maxlength="300" autocomplete="street-address">
      <button>Tiếp tục để xem lại đơn hàng</button></form><h2>Hoặc đăng nhập tài khoản nhà bán lẻ</h2>`;
    return reply.type('text/html').send(page('Tiếp tục thanh toán', `${guestForm}<form method="post" action="/checkout/continue">
      <input type="hidden" name="token" value="${escape(reference)}"><input type="hidden" name="csrf" value="${escape(csrf)}">
      <label for="buyer">Tài khoản người mua</label><input id="buyer" name="buyer" required maxlength="200" autocomplete="username">
      <label for="secret">Mật khẩu thử nghiệm</label><input id="secret" name="secret" type="password" required minlength="32" autocomplete="current-password">
      <button type="submit">Tiếp tục thanh toán</button></form>`));
  });
  app.post('/checkout/continue', { bodyLimit: 16384 }, async (request, reply) => {
    const body = z.object({ token: z.string().min(20).max(200), csrf: z.string().min(20).max(200),
      buyer: z.string().min(1).max(200), secret: z.string().min(32).max(500) }).strict().parse(request.body);
    const pre = cookie(request, '__Host-smo_pre');
    if (!pre || !equal(pre, body.csrf)) throw new AppError('csrf_denied', 403);
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const checkout = (await db.query(`SELECT * FROM checkouts WHERE continuation_hash=$1 AND continuation_redeemed_at IS NULL
        AND continuation_expires_at>now() AND status='requires_buyer' FOR UPDATE`, [hash(body.token)])).rows[0];
      const buyer = (await db.query('SELECT secret_hash FROM buyers WHERE subject=$1', [body.buyer])).rows[0];
      if (!checkout || !buyer || (checkout.buyer_subject && checkout.buyer_subject !== body.buyer) || !equal(checkout.preauth_hash ?? '', hash(body.csrf)) || !equal(buyer.secret_hash, hash(body.secret))) {
        throw new AppError('buyer_authorization_denied', 403);
      }
      const sessionToken = token();
      await db.query(`INSERT INTO checkout_sessions(checkout_id,subject,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '30 minutes')`,
      [checkout.id, body.buyer, hash(sessionToken)]);
      await db.query('UPDATE checkouts SET buyer_subject=$2,continuation_redeemed_at=now(),preauth_hash=NULL WHERE id=$1', [checkout.id, body.buyer]);
      await db.query('COMMIT');
      secure(reply); reply.header('set-cookie', `__Host-smo_session=${sessionToken}; Path=/; Secure; HttpOnly; SameSite=Lax`);
      return reply.code(303).header('location', `/checkout/${checkout.id}`).send();
    } catch (error) { await db.query('ROLLBACK'); throw error; }
    finally { db.release(); }
  });
  app.post('/checkout/guest', { bodyLimit: 16384 }, async (request, reply) => {
    const body = z.object({ token: z.string().min(20).max(200), csrf: z.string().min(20).max(200),
      name: z.string().trim().min(2).max(100), phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/),
      address: z.string().trim().min(5).max(300) }).strict().parse(request.body);
    const pre = cookie(request, '__Host-smo_pre');
    if (!pre || !equal(pre, body.csrf)) throw new AppError('csrf_denied', 403);
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const checkout = (await db.query(`SELECT * FROM checkouts WHERE continuation_hash=$1 AND continuation_redeemed_at IS NULL
        AND continuation_expires_at>now() AND status='requires_buyer' AND buyer_subject IS NULL FOR UPDATE`, [hash(body.token)])).rows[0];
      if (!checkout || !equal(checkout.preauth_hash ?? '', hash(body.csrf))) throw new AppError('continuation_invalid', 403);
      const subject = `retailer-guest:${randomUUID()}`; const sessionToken = token();
      // This is a shipping recipient, not a verified account. Credentials and information stay on the retailer.
      await db.query('INSERT INTO buyers(subject,secret_hash,guest_information) VALUES($1,$2,$3)',
        [subject, hash(token()), { name: body.name, phone: body.phone, address: body.address }]);
      await db.query(`INSERT INTO checkout_sessions(checkout_id,subject,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '30 minutes')`,
        [checkout.id, subject, hash(sessionToken)]);
      await db.query('UPDATE checkouts SET buyer_subject=$2,continuation_redeemed_at=now(),preauth_hash=NULL WHERE id=$1', [checkout.id, subject]);
      await db.query('COMMIT');
      secure(reply); reply.header('set-cookie', `__Host-smo_session=${sessionToken}; Path=/; Secure; HttpOnly; SameSite=Lax`);
      return reply.code(303).header('location', `/checkout/${checkout.id}`).send();
    } catch (error) { await db.query('ROLLBACK'); throw error; }
    finally { db.release(); }
  });
  app.get('/checkout/:id', async (request, reply) => {
    const id = z.string().uuid().parse((request.params as { id: string }).id); const checkout = await session(pool, request, id); const csrf = token();
    await pool.query('UPDATE checkout_sessions SET csrf_hash=$1,reviewed_revision=$3 WHERE id=$2', [hash(csrf), checkout.session_id, checkout.revision]);
    secure(reply);
    return reply.type('text/html').send(page('Xác nhận đơn hàng', `<p>Synthetic order placement only. No payment is collected or processed.</p><p>Tổng cộng: ${Number(checkout.total).toLocaleString('vi-VN')} ${escape(checkout.currency)}</p>
      <p>Trạng thái: ${escape(checkout.status)}</p><form method="post" action="/checkout/${id}/confirm"><input type="hidden" name="csrf" value="${csrf}"><button type="submit">Xác nhận đặt hàng</button></form>`));
  });
  app.post('/checkout/:id/confirm', { bodyLimit: 16384 }, async (request, reply) => {
    const id = z.string().uuid().parse((request.params as { id: string }).id);
    const body = z.object({ csrf: z.string().min(20).max(200) }).strict().parse(request.body);
    const active = await session(pool, request, id);
    if (!active.csrf_hash || !equal(active.csrf_hash, hash(body.csrf))) throw new AppError('csrf_denied', 403);
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const checkout = (await db.query('SELECT * FROM checkouts WHERE id=$1 AND buyer_subject=$2 FOR UPDATE', [id, active.subject])).rows[0];
      if (!checkout || !['requires_buyer','completed'].includes(checkout.status)) throw new AppError('checkout_not_active', 409);
      let order = (await db.query('SELECT * FROM orders WHERE checkout_id=$1', [id])).rows[0];
      if (!order) {
        if (new Date(checkout.continuation_expires_at) <= new Date()) throw new AppError('checkout_expired', 409);
        if (active.reviewed_revision !== checkout.revision) throw new AppError('buyer_review_required', 409);
        const cart = (await db.query('SELECT items,subtotal FROM carts WHERE id=$1', [checkout.cart_id])).rows[0];
        const priced = await priceLines(db, cart.items);
        if ('error' in priced) throw new AppError(priced.error, 409);
        if (priced.subtotal !== Number(cart.subtotal)) throw new AppError('price_changed', 409);
        order = (await db.query(`INSERT INTO orders(checkout_id,owner_key,status,currency,total)
          VALUES($1,$2,'placed',$3,$4) RETURNING *`, [id, checkout.owner_key, checkout.currency, checkout.total])).rows[0];
        await db.query("UPDATE checkouts SET status='completed',revision=revision+1,updated_at=now() WHERE id=$1", [id]);
      }
      await db.query('COMMIT'); secure(reply);
      return reply.code(303).header('location', `/orders/${order.id}`).send();
    } catch (error) { await db.query('ROLLBACK'); throw error; }
    finally { db.release(); }
  });
  app.get('/orders/:id', async (request, reply) => {
    const id = z.string().uuid().parse((request.params as { id: string }).id); const active = await session(pool, request);
    const order = (await pool.query(`SELECT o.* FROM orders o JOIN checkouts c ON c.id=o.checkout_id
      WHERE o.id=$1 AND c.buyer_subject=$2`, [id, active.subject])).rows[0];
    if (!order) throw new AppError('order_not_found', 404);
    secure(reply); return reply.type('text/html').send(page('Đơn hàng đã được đặt', `<p>Synthetic order placed. No payment was collected or processed.</p><p>Mã đơn: ${escape(order.id)}</p><p>Trạng thái: ${escape(order.status)}</p>`));
  });
  for (const name of ['privacy', 'terms']) app.get(`/policies/${name}`, async (_request, reply) => {
    secure(reply); return reply.type('text/html').send(page(name === 'privacy' ? 'Synthetic demo privacy' : 'Synthetic demo terms',
      '<p>This demonstration stores synthetic carts and orders. No payment is collected. Use test credentials only.</p>'));
  });
}
