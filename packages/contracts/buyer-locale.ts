import { AsyncLocalStorage } from 'node:async_hooks';
import type { FastifyInstance } from 'fastify';

const locale = new AsyncLocalStorage<'vi' | 'en'>();
export const buyerLanguage = () => locale.getStore() ?? 'en';
export const tr = (en: string, vi: string) => buyerLanguage() === 'vi' ? vi : en;
// The language the shopper last wrote to the chat in (set by the web client). It wins over the browser's preference.
export const languageCookie = '__Host-smo_lang';
export function buyerLocale(app: FastifyInstance) {
  app.addHook('onRequest', (request, reply, done) => {
    const preferred = (request.headers['accept-language'] ?? '').split(',').map(part => {
      const [tag, weight] = part.trim().toLowerCase().split(/;\s*q=/);
      return { language: tag?.split('-')[0], weight: Number(weight ?? 1) };
    }).filter(row => row.weight > 0 && ['vi','en'].includes(row.language ?? ''))
      .sort((a,b) => b.weight - a.weight)[0];
    const written = (request.headers.cookie ?? '').split(';').map(part => part.trim().split('='))
      .find(([name, value]) => name === languageCookie && (value === 'vi' || value === 'en'))?.[1];
    reply.header('Vary', 'Accept-Language, Cookie');
    locale.run((written ?? preferred?.language) === 'vi' ? 'vi' : 'en', done);
  });
}

export function formatMoney(amount: number, currency: string, language: string) {
  if (language === 'vi' && currency === 'VND')
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency }).format(amount);
  return amount.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US') + ' ' + currency;
}
