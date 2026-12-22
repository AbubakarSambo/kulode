import { parseStatement } from './statement-parser';

const HEADER =
  'Date,Account Name,Transaction Type,Transaction Status,,,Terminal ID,RRN,Transaction Ref,,Reversal Status,Transaction Amount (NGN),,Settlement Debit (NGN),Settlement Credit (NGN),Balance Before (NGN),Balance After (NGN),Charge (NGN),Beneficiary,Beneficiary Institution,Source,Source Institution,Narration,';
const row = (date: string, status: string, ref: string) =>
  `${date},SHOP,PURCHASE,${status},,,TERM1,000001,${ref},,N/A,"1,000.00",,0.00,995.00,0.00,995.00,5.00,111,MONIEPOINT,x,Bank,"PURCHASE, card",`;
const file = [
  'Account Statement,',
  'Account Number:,,1234567890',
  'Account Name:,,SHOP LTD',
  'Address:,,"7 Some Street\nAbuja"',
  HEADER,
  row('03/12/2026 0:19:27', 'COMPLETED', 'PUR|1_BUSINESS_CREDIT_0'),
  row('03/12/2026 0:20:00', 'FAILED', 'PUR|2_BUSINESS_CREDIT_0'),
].join('\n');

describe('parseStatement', () => {
  it('reads the account and the completed lines, day first, in the business timezone', () => {
    const parsed = parseStatement(file, 'Africa/Lagos');
    expect(parsed.accountNumber).toBe('1234567890');
    expect(parsed.accountName).toBe('SHOP LTD');
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]).toMatchObject({ amount: 1000, credit: 995, charge: 5, terminalId: 'TERM1', narration: 'PURCHASE, card' });
    expect(parsed.lines[0].at.toISOString()).toBe('2026-12-02T23:19:27.000Z');
  });

  it('refuses a file that is not the export', () => {
    expect(() => parseStatement('name,amount\nrice,5', 'Africa/Lagos')).toThrow(/doesn't look like/);
  });
});
