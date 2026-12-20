import { redactText, redactValue } from './redact';

describe('redactText', () => {
  it('masks Nigerian phone numbers in common formats', () => {
    expect(redactText('call 08031234567 now')).toBe('call [phone] now');
    expect(redactText('call +234 803 123 4567 now')).toBe('call [phone] now');
    expect(redactText('call 0803-123-4567')).toBe('call [phone]');
  });

  it('masks emails and money amounts', () => {
    expect(redactText('mail ada@example.com')).toBe('mail [email]');
    expect(redactText('paid ₦12,500 and NGN 3000 and 5,000 naira')).toBe('paid [amount] and [amount] and [amount]');
  });

  it('leaves ordinary words and short numbers alone', () => {
    expect(redactText('the jollof on table 4 is not printing')).toBe('the jollof on table 4 is not printing');
  });

  it('masks inside nested values', () => {
    expect(redactValue({ item: 'jollof', note: ['call 08031234567'] })).toEqual({ item: 'jollof', note: ['call [phone]'] });
  });
});
