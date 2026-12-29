/* Verifikasi JWT Neon Auth (Managed Better Auth) dengan JWKS.
   Token EdDSA (Ed25519); iss dan aud berupa origin dari NEON_AUTH_BASE_URL. */
'use strict';

const { createRemoteJWKSet, jwtVerify } = require('jose');

let cache = null;

function getVerifier() {
  const base = process.env.NEON_AUTH_BASE_URL;
  const jwksUrl = process.env.NEON_AUTH_JWKS_URL || (base && `${base}/.well-known/jwks.json`);
  if (!base || !jwksUrl) throw new Error('NEON_AUTH_BASE_URL belum diatur. Aktifkan Neon Auth lalu jalankan `neon deploy`.');
  if (!cache || cache.base !== base) {
    cache = { base, origin: new URL(base).origin, jwks: createRemoteJWKSet(new URL(jwksUrl)) };
  }
  return cache;
}

/* Mengembalikan payload JWT jika valid, atau null jika tidak valid. */
async function verifyBearer(authorization) {
  const match = /^Bearer\s+([A-Za-z0-9._-]+)$/.exec(authorization || '');
  if (!match) return null;
  const { origin, jwks } = getVerifier();
  try {
    const { payload } = await jwtVerify(match[1], jwks, {
      algorithms: ['EdDSA'],
      issuer: origin,
      audience: origin
    });
    return payload;
  } catch {
    return null;
  }
}

module.exports = { verifyBearer };
