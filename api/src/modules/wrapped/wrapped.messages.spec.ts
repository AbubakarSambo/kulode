import { classifyForSend, SendFacts, wrappedMessageValues, wrappedUrl } from './wrapped.messages';

const facts = (o: Partial<SendFacts> = {}): SendFacts => ({ revokedAt: null, sendStatus: null, hasConsent: true, hasPhone: true, ...o });

describe('wrapped messages', () => {
  describe('classifyForSend', () => {
    it('is ready with a number and consent', () => expect(classifyForSend(facts())).toBe('READY'));
    it('never sends a turned-off link, whatever else is true', () =>
      expect(classifyForSend(facts({ revokedAt: new Date(), sendStatus: 'SENT' }))).toBe('REVOKED'));
    it('does not send twice', () => expect(classifyForSend(facts({ sendStatus: 'SENT' }))).toBe('ALREADY_SENT'));
    it('does not queue twice', () => expect(classifyForSend(facts({ sendStatus: 'PENDING' }))).toBe('QUEUED'));
    it('needs a usable number', () => expect(classifyForSend(facts({ hasPhone: false }))).toBe('NO_PHONE'));
    it('needs the diner to have agreed to messages', () => expect(classifyForSend(facts({ hasConsent: false }))).toBe('NO_CONSENT'));
    it('lets a failed or skipped send be tried again', () => {
      expect(classifyForSend(facts({ sendStatus: 'FAILED' }))).toBe('READY');
      expect(classifyForSend(facts({ sendStatus: 'SKIPPED' }))).toBe('READY');
    });
  });

  it('builds the link without a doubled slash', () => {
    expect(wrappedUrl('https://app.tarione.com/', 'abc')).toBe('https://app.tarione.com/wrapped/abc');
    expect(wrappedUrl('https://app.tarione.com', 'abc')).toBe('https://app.tarione.com/wrapped/abc');
  });

  it('fills the four template slots, with no money in any of them', () => {
    const values = wrappedMessageValues('Ada', 2026, 'The Courtyard', 'https://app.tarione.com/wrapped/abc');
    expect(values).toEqual(['Ada', '2026 in review', 'The Courtyard', 'https://app.tarione.com/wrapped/abc']);
    expect(values.join(' ')).not.toMatch(/₦|naira|spent|spend|total|amount/i);
  });

  it('greets someone with no name sensibly', () => {
    expect(wrappedMessageValues('', 2026, 'X', 'u')[0]).toBe('there');
  });
});
