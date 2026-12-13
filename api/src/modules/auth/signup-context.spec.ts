import { emailDomain, signupContext } from './signup-context';

const req = (headers: Record<string, string | string[]>, ip?: string) => ({ headers, ip }) as any;

describe('signupContext', () => {
  it('takes the client address from the first x-forwarded-for entry', () => {
    const ctx = signupContext(req({ 'x-forwarded-for': '41.1.1.1, 10.0.0.2', 'user-agent': 'Mozilla', origin: 'https://app.tarione.com' }, '10.0.0.2'));
    expect(ctx).toEqual({ ip: '41.1.1.1', origin: 'https://app.tarione.com', userAgent: 'Mozilla' });
  });

  it('falls back to the socket address and the referer', () => {
    const ctx = signupContext(req({ referer: 'https://www.tarione.com/' }, '9.9.9.9'));
    expect(ctx.ip).toBe('9.9.9.9');
    expect(ctx.origin).toBe('https://www.tarione.com/');
  });

  it('clips very long headers so a caller cannot flood the logs', () => {
    expect(signupContext(req({ 'user-agent': 'x'.repeat(500) })).userAgent).toHaveLength(200);
  });
});

describe('emailDomain', () => {
  it('returns only the domain, lower-cased', () => {
    expect(emailDomain('Someone@LIFO.ai')).toBe('lifo.ai');
  });
});
