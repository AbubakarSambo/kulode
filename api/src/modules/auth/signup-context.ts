import type { Request } from 'express';

/** Where a signup request came from. Logged so an unexpected account can be traced afterwards. */
export interface SignupContext {
  ip?: string;
  origin?: string;
  userAgent?: string;
}

const clip = (value: string | undefined, max: number) => (value ? value.slice(0, max) : undefined);

export function signupContext(req: Request): SignupContext {
  // Behind Railway's proxy the real client is the first x-forwarded-for entry.
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return {
    ip: clip(first || req.ip, 64),
    origin: clip((req.headers.origin as string | undefined) ?? (req.headers.referer as string | undefined), 200),
    userAgent: clip(req.headers['user-agent'], 200),
  };
}

/** The domain only: enough to spot a throwaway mailbox without putting a person's address in the logs. */
export function emailDomain(email: string): string {
  return email.split('@')[1]?.toLowerCase() ?? 'unknown';
}
