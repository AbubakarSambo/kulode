import { deliveries, deliveryOf, readEvent, redact } from './missed-notifications';

const ref = 'AP_TRSF|1|2';

describe('readEvent', () => {
  it('reads a reference and status from a payload sent as JSON text', () => {
    const event = { status: 'FAILED', payload: JSON.stringify({ data: { transactionReference: ref, transactionStatus: 'APPROVED' } }) };
    expect(readEvent(event)).toEqual({ reference: ref, delivery: 'FAILED' });
  });

  it('finds a statement-shaped reference under an unexpected name and strips its suffix', () => {
    expect(readEvent({ deliveryStatus: 'SUCCESS', ref: `${ref}_BUSINESS_CREDIT_0` })).toEqual({ reference: ref, delivery: 'SUCCESS' });
  });
});

describe('deliveryOf', () => {
  it('counts one success over earlier failures', () => {
    const log = deliveries([
      { status: 'FAILED', transactionReference: ref },
      { status: 'SUCCESS', transactionReference: ref },
    ]);
    expect(deliveryOf(ref, log, false)).toBe('SUCCESS');
  });

  it('says there is no event only when the log was readable and complete', () => {
    const log = deliveries([{ status: 'SUCCESS', transactionReference: 'other' }]);
    expect(deliveryOf(ref, log, false)).toBe('NO_EVENT');
    expect(deliveryOf(ref, log, true)).toBe('UNKNOWN');
    expect(deliveryOf(ref, deliveries([{ something: 'else' }]), false)).toBe('UNKNOWN');
    expect(deliveryOf(ref, deliveries([]), false)).toBe('UNKNOWN');
  });
});

describe('redact', () => {
  it('hides secrets at any depth', () => {
    expect(redact({ a: [{ 'x-signature': 'abc', amount: 1 }] })).toEqual({ a: [{ 'x-signature': '<hidden>', amount: 1 }] });
  });
});
