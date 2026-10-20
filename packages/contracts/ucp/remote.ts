import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { ucpValidator } from './validate.ts';

const blockedIpv4 = new BlockList();
for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blockedIpv4.addSubnet(address, prefix, 'ipv4');
const blockedIpv6 = new BlockList();
for (const [address, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10],
  ['ff00::', 8], ['2001:db8::', 32], ['64:ff9b:1::', 48]] as const) blockedIpv6.addSubnet(address, prefix, 'ipv6');

// The IPv4 address an IPv6 address carries, when it is one a stack or gateway may deliver to that IPv4 host: IPv4-mapped
// ::ffff:0:0/96, SIIT ::ffff:0:0:0/96, IPv4-compatible ::/96, NAT64 64:ff9b::/96 and 6to4 2002::/16. Undefined when malformed.
function embeddedIpv4(address: string): string | undefined {
  let text = address.toLowerCase().replace(/%.*$/, '');
  const dotted = /(?:^|:)(\d+\.\d+\.\d+\.\d+)$/.exec(text)?.[1];
  if (dotted) {
    if (isIP(dotted) !== 4) return undefined;
    const [a, b, c, d] = dotted.split('.').map(Number) as [number, number, number, number];
    text = `${text.slice(0, -dotted.length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail, extra] = text.split('::');
  if (extra !== undefined) return undefined;
  const left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
  const words = [...left, ...Array(tail === undefined ? 0 : 8 - left.length - right.length).fill('0'), ...right].map(word => /^[0-9a-f]{1,4}$/.test(word) ? parseInt(word, 16) : NaN);
  if (words.length !== 8 || words.some(Number.isNaN)) return undefined;
  const ipv4 = (high: number, low: number) => [high >> 8, high & 255, low >> 8, low & 255].join('.');
  const zero = (from: number, to: number) => words.slice(from, to).every(word => word === 0);
  if (words[0] === 0x2002) return ipv4(words[1]!, words[2]!);
  if ((zero(0, 5) && words[5] === 0xffff) || (zero(0, 4) && words[4] === 0xffff && words[5] === 0) || zero(0, 6) ||
    (words[0] === 0x64 && words[1] === 0xff9b && zero(2, 6))) return ipv4(words[6]!, words[7]!);
  return '';
}
// Fails closed: anything that is not a literal IP address, or whose embedded IPv4 is blocked, counts as blocked. The family
// argument is kept for callers but the address's own syntax decides which rules apply.
export function isBlockedAddress(address: string, _family: 4 | 6) {
  const kind = isIP(address.replace(/%.*$/, ''));
  if (kind === 4) return blockedIpv4.check(address, 'ipv4');
  if (kind !== 6) return true;
  const ipv4 = embeddedIpv4(address);
  if (ipv4 === undefined) return true;
  return blockedIpv6.check(address.replace(/%.*$/, ''), 'ipv6') || (ipv4 !== '' && blockedIpv4.check(ipv4, 'ipv4'));
}

export class UcpProfileError extends Error {
  constructor(readonly category: 'http_error' | 'invalid_response' | 'request_failed', readonly httpStatus?: number) { super(); }
}
export class UcpHttpError extends Error {
  constructor(readonly httpStatus: number) { super(); }
}

async function safeTarget(address: string) {
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.username || url.password || isIP(url.hostname.replace(/^\[(.*)\]$/, '$1'))) throw new Error('invalid_ucp_profile_url');
  const records = await lookup(url.hostname, { all: true });
  if (!records.length || records.some(record => isBlockedAddress(record.address, record.family === 4 ? 4 : 6))) throw new Error('unsafe_ucp_profile_address');
  return { url, selected: records.find(record => record.family === 4) ?? records[0]! };
}
async function requestJsonResponse(address: string, method: 'GET' | 'POST' | 'PUT', headers: Record<string, string>, encoded: Buffer | undefined, maxBytes: number) {
  const { url, selected } = await safeTarget(address);
  return new Promise<{ status: number; body: unknown; etag?: string }>((resolve, reject) => {
    const req = request(url, {
      method, timeout: 10000, headers: { accept: 'application/json', ...headers,
        ...(encoded ? { 'content-length': String(encoded.length) } : {}) },
      lookup: (_hostname, options, callback) => options.all
        ? callback(null, [{ address: selected.address, family: selected.family }])
        : callback(null, selected.address, selected.family),
    }, response => {
      const status = response.statusCode ?? 0;
      const contentType = String(response.headers['content-type'] ?? 'missing');
      if ((status >= 300 && status < 400) || !contentType.startsWith('application/json')) {
        response.resume(); reject(new UcpHttpError(status)); return;
      }
      let size = 0; const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) { req.destroy(new Error('ucp_response_too_large')); return; }
        chunks.push(chunk);
      });
      response.on('end', () => {
        try {
          const tag = response.headers.etag;
          const etag = typeof tag === 'string' && /^"[1-9][0-9]{0,15}"$/.test(tag) && Number.isSafeInteger(Number(tag.slice(1,-1))) ? tag : undefined;
          resolve({ status: response.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8')), ...(etag ? { etag } : {}) });
        }
        catch { reject(new Error('invalid_ucp_json')); }
      });
      response.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('ucp_request_timeout')));
    req.on('error', reject);
    req.end(encoded);
  });
}
export async function requestUcpJson(address: string, method: 'GET' | 'POST' | 'PUT', headers: Record<string, string> = {}, body?: unknown, maxBytes = 65536) {
  const encoded = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  return requestJsonResponse(address, method, { ...headers, ...(encoded ? { 'content-type': 'application/json' } : {}) }, encoded, maxBytes);
}
export function encodeFormBody(fields: Record<string, string>) {
  return new URLSearchParams(fields).toString();
}
export async function requestFormJson(address: string, fields: Record<string, string>, maxBytes = 65536) {
  const encoded = Buffer.from(encodeFormBody(fields));
  return requestJsonResponse(address, 'POST', { 'content-type': 'application/x-www-form-urlencoded' }, encoded, maxBytes);
}
export async function fetchUcpProfile(address: string, kind: 'business' | 'platform' = 'platform'): Promise<unknown> {
  const url = new URL(address);
  if (url.pathname !== '/.well-known/ucp' || url.search || url.hash) throw new Error('invalid_ucp_profile_url');
  let result: { status: number; body: unknown };
  try { result = await requestUcpJson(address, 'GET'); }
  catch (error) {
    if (error instanceof UcpHttpError) throw new UcpProfileError('http_error', error.httpStatus);
    if (error instanceof Error && /^(invalid_ucp_profile_url|unsafe_ucp_profile_address)$/.test(error.message)) throw error;
    throw new Error(`ucp_platform_profile_unavailable:${url.origin}:${error instanceof Error ? error.message : 'request_failed'}`, { cause: error });
  }
  if (result.status !== 200) throw new UcpProfileError('http_error', result.status);
  const profile = result.body;
  const validate = (await ucpValidator()).getSchema(`https://ucp.dev/schemas/ucp.json#/$defs/${kind}_schema`)!;
  if (!profile || typeof profile !== 'object' || !('ucp' in profile) || !validate(profile.ucp)) throw new UcpProfileError('invalid_response');
  return profile;
}
