import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { AppError } from './errors.ts';

// Process bounds protect the pool before admission reaches PostgreSQL. Shared quotas live in PostgreSQL.
export function boundHttpWork(app: FastifyInstance, select: (url: string) => boolean, perIp = 120) {
  let active = 0; let window = 0; let requests = 0;
  const addresses = new Map<string, number>();
  const admitted = new WeakSet<object>();
  app.addHook('onRequest', async (request, reply) => {
    if (!select(request.url)) return;
    const minute = Math.floor(Date.now() / 60000);
    if (minute !== window) { window = minute; requests = 0; addresses.clear(); }
    const key = createHash('sha256').update(request.ip).digest('hex');
    const used = addresses.get(key) ?? 0;
    if (active >= 24 || requests >= 1200 || used >= perIp || (!addresses.has(key) && addresses.size >= 1024)) {
      reply.header('retry-after', '60'); throw new AppError('shopping_rate_limited', 429);
    }
    requests++; addresses.set(key, used + 1); active++; admitted.add(request);
  });
  const release = (request: object) => { if (admitted.delete(request)) active--; };
  app.addHook('onResponse', async request => release(request));
  app.addHook('onRequestAbort', async request => release(request));
  app.addHook('onTimeout', async request => release(request));
}
