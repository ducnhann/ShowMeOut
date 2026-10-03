import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { AppError } from '../../packages/contracts/errors.ts';

export type AuthConfig = { issuer: string; audience: string; clients: string[] };
export type Principal = { subject: string; client: string; scopes: string[] };
export function authenticator(config: AuthConfig, key?: JWTVerifyGetKey) {
  const issuer = new URL(config.issuer);
  if (issuer.protocol !== 'https:' || issuer.username || issuer.password || issuer.search || !config.clients.length) throw new Error('Managed auth configuration incomplete');
  const getKey = key ?? createRemoteJWKSet(new URL('.well-known/jwks.json', issuer));
  return async (authorization: string | undefined, scope: string): Promise<Principal> => {
    if (!authorization?.startsWith('Bearer ') || authorization.length > 8192) throw new AppError('unauthorized', 401);
    let claims;
    try {
      claims = (await jwtVerify(authorization.slice(7), getKey, {
        issuer: config.issuer, audience: config.audience, algorithms: ['RS256'], requiredClaims: ['exp', 'iat', 'sub'], clockTolerance: 5,
      })).payload;
    } catch { throw new AppError('unauthorized', 401); }
    const clientCandidates = [claims.azp, claims.client_id].filter((value): value is string => typeof value === 'string');
    const client = clientCandidates.find(value => config.clients.includes(value));
    if (!client || !claims.sub || claims.gty === 'client-credentials') throw new AppError('unauthorized', 401);
    const scopes = typeof claims.scope === 'string' ? claims.scope.split(/\s+/).filter(Boolean) : [];
    // The client grant permits a requested scope; Auth0 RBAC permissions bind it to this user.
    const permissions = Array.isArray(claims.permissions) ? claims.permissions : [];
    if (!scopes.includes(scope) || !permissions.includes(scope)) throw new AppError('insufficient_scope', 403);
    return { subject: claims.sub, client, scopes };
  };
}
