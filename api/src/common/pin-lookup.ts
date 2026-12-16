import { createHash, createHmac } from 'crypto';

// A keyed fingerprint of a sign-in PIN, stored beside its bcrypt hash so pinLogin can go straight
// to its owner instead of running bcrypt against every PIN holder in the business. It only picks
// who to check: bcrypt still decides whether the PIN is right. The key comes from JWT_SECRET, which
// isn't in the database, so the 10,000 possible PINs can't be worked back from a copy of it.

function lookupKey() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set');
  const key = createHmac('sha256', secret).update('pin-lookup').digest();
  return { key, keyId: createHash('sha256').update(key).digest('hex').slice(0, 8) };
}

/** Values starting with this were made with the current key; any others are out of date. */
export function pinLookupPrefix(): string {
  return `${lookupKey().keyId}:`;
}

export function pinLookupFor(organizationId: string, pin: string): string {
  const { key, keyId } = lookupKey();
  return `${keyId}:${createHmac('sha256', key).update(`${organizationId}:${pin}`).digest('hex')}`;
}
