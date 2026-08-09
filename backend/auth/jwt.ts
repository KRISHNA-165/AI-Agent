import crypto from 'crypto';

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is required. Set it in .env or your deployment environment.');
}


function base64UrlEncode(str: string | Buffer): string {
  return (typeof str === 'string' ? Buffer.from(str) : str)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str: string): string {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  return Buffer.from(base64, 'base64').toString('utf8');
}

// Strict JWT Token generation scoped strictly to user's assigned role from org_members
export function generateHasuraJWT(userId: string, defaultRole: 'owner' | 'editor' | 'viewer', name: string) {
  const header = {
    alg: 'HS256',
    typ: 'JWT'
  };

  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: userId,
    name,
    'https://hasura.io/jwt/claims': {
      'x-hasura-default-role': defaultRole,
      'x-hasura-allowed-roles': [defaultRole], // STRICT SINGLE ROLE SCOPING
      'x-hasura-user-id': userId
    },
    iat: now,
    exp: now + (30 * 24 * 60 * 60) // 30 Days Expiration
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const tokenData = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(tokenData)
    .digest();

  const encodedSignature = base64UrlEncode(signature);
  return `${tokenData}.${encodedSignature}`;
}

export function verifyAndDecodeJWT(tokenStr?: string): { userId: string; role: string } | null {
  if (!tokenStr) return null;
  const token = tokenStr.replace(/^Bearer\s+/i, '').trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [header, payload, signature] = parts;
  const tokenData = `${header}.${payload}`;

  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', JWT_SECRET).update(tokenData).digest()
  );

  if (signature !== expectedSig) {
    return null;
  }

  try {
    const parsedPayload = JSON.parse(base64UrlDecode(payload));
    const now = Math.floor(Date.now() / 1000);

    // STRICT EXPIRATION SECURITY FIX: Tokens without an exp or expired tokens are strictly rejected
    if (!parsedPayload.exp || parsedPayload.exp <= now) {
      console.warn('JWT Verification failed: Missing or expired exp timestamp');
      return null;
    }

    const claims = parsedPayload['https://hasura.io/jwt/claims'] || {};
    const userId = claims['x-hasura-user-id'] || parsedPayload.sub;
    const role = claims['x-hasura-default-role'] || 'viewer';

    if (!userId) return null;

    return { userId, role };
  } catch {
    return null;
  }
}

export const AUTH_TOKENS = {
  alice: generateHasuraJWT('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'owner', 'Alice (Org A Owner)'),
  bob: generateHasuraJWT('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'viewer', 'Bob (Org A Viewer)'),
  charlie: generateHasuraJWT('cccccccc-cccc-cccc-cccc-cccccccccccc', 'owner', 'Charlie (Org B Owner)')
};
