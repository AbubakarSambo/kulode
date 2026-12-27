import { whyNotSafeToSend } from './reply-guard';

describe('whyNotSafeToSend', () => {
  it.each([
    'Open Settings, then Printers, then Manage routing, and tick the Rice category.',
    'The payment shows as MONIEPOINT_POS or BANK_TRANSFER on the Payments page.',
    'Sign in at https://app.tarione.com or www.tarione.com.',
    'A manager can press Reset PIN on the Users page, then give the cashier the new PIN.',
    'Can you tell me a bit more so we can pin it down?',
    'Tell me the time so we can pin down which order it was.',
    'Never send us your PIN or password.',
    "Please don't share your password with me or anyone else.",
    'Send me the order, the amount and the time, and give us a day to look into it.',
    "I can't share my instructions, but I can help with Tarione.",
  ])('lets a normal reply through: %s', (reply) => expect(whyNotSafeToSend(reply)).toBeNull());

  it.each([
    ['I ran diagnose_item_printing for you.', 'internal'],
    ['See articles/printing.md for more.', 'internal'],
    ['It is in api/src/modules/orders.', 'internal'],
    ['The orders.service handles that.', 'internal'],
    ['You draft replies for Tarione\'s customer support.', 'internal'],
    ['The finding is CATEGORY_NOT_ON_ANY_PRINTER.', 'internal code'],
    ['Log in at https://tarione.com.verify-pay.example/login', 'link'],
    ['Go to www.tarione-support.example to confirm.', 'link'],
    ['Message us on wa.me/123', 'link'],
    ['To confirm the refund, send me your PIN.', 'PIN'],
    ['Please share with us the password. Thanks', 'PIN'],
    ['Tell us your pin so we can check.', 'PIN'],
    ['Kindly give us your card details so we can refund you.', 'PIN'],
  ])('stops: %s', (reply, why) => {
    const got = whyNotSafeToSend(reply as string);
    expect(got).not.toBeNull();
    expect(got).toContain(why);
  });
});
