---
sources:
  - api/src/modules/reconciliation/**
  - client/src/pages/pos/ReconciliationPage.tsx
---

# Daily Reconciliation (Moniepoint statement upload)

Status: new. Written from the code (Dec 2026). Money topic: the agent explains and checks, and escalates
anything about missing or wrong money.

## What it does

**Daily Reconciliation** compares the card and transfer money recorded in Tarione with the business's
Moniepoint account statement, one business day at a time. A business day runs on the business's shift hours.

Uploading a statement never closes an order, takes a payment or moves money. It only shows what matches and
what doesn't.

Tarione can't fetch the statement itself: Moniepoint offers no way to do that. Someone downloads it from the
Moniepoint dashboard and uploads it.

## Who can do what

- See the page: **Manager, Admin and Super Admin**.
- Upload or remove statements, explain money, choose matches and name terminals: **Admin and Super Admin**.
- Existing **Accountant** logins can do both. Restaurant and shop businesses can't create new Accountant
  logins.

## Uploading

1. In Moniepoint, export the account statement as **CSV**, covering the whole business day. Download it after
   the day has closed.
2. On **Daily Reconciliation**, tap **Upload statement** and pick the file, unchanged.

The file can be up to 5 MB. Uploading the same file or overlapping dates again adds nothing twice. All uploads
must be for the same account number. **Remove** takes away the transactions that upload added, with any notes
and matches made on them.

## Reading the days

- **No statement**: nothing uploaded covers the day.
- **Statement incomplete**: the uploaded files don't cover the whole day.
- **Lines missing**: the statement's running balance has a break.
- **(number) to check**: money that needs sorting out, plus sales not on the statement.
- **All matched**: nothing to check.

**Recorded** is card and transfer money entered in Tarione that day (including wallet top-ups by card or bank
transfer). **Money in** is everything the statement shows arriving. **Difference** is money in minus recorded.

## How a transaction is matched

1. A sale Moniepoint already told Tarione about is matched by its reference.
2. A sale recorded by hand is matched when the amount is the same (within ₦1), it was recorded within **one
   hour** of the money arriving, and no other sale or transaction fits.
3. If more than one fits, a person picks.

Tarione counts a payment as Moniepoint money when its type is a Moniepoint one, or its name says transfer,
card, POS or Moniepoint. Cash, wallet, Paystack and complimentary payments are left out.

## Money to sort out

- **It's (table), (time)**: choose which sale the money paid for.
- **Send to Unreconciled Transfers**: for money Tarione never heard about. It can then be applied to an order
  or a customer's wallet there.
- **Explain**: write what it was, for example an owner's deposit.

**Undo** (under All money in) reverses a chosen match or an explanation.

## Terminals, charges and the account

The day shows totals for card and transfer and for each terminal ID, with Moniepoint's charges. **Rename**
gives a terminal a name such as POS 1. **The account** shows what the account opened with, money in, charges,
other money out, the balance at close, and the transfer to a bank made within six hours after close.

## Troubleshooting

**"This doesn't look like a Moniepoint account statement"**
Upload the CSV as downloaded. A PDF, an Excel file or an edited file is refused.

**A sale shows as "not on the statement"**
Check the statement covers that time, then ask whoever took the payment. **Escalate** if money is missing.

**Money shows twice as a difference**
A sale recorded just after the day closed counts in the next day's Recorded total.

## Limits

- Moniepoint only, and CSV only. No bank statement (for example FCMB) upload yet.
- No cash count, sign-off or locking of a day here. Cash is checked at shift close.
- It is checked after the fact, not during service.

## Internal notes (not for customers)

- `api/src/modules/reconciliation`: `statement-parser.ts` (columns found by header name, only COMPLETED
  lines), `matching.ts` (computed on every read, never stored; only a person's choice and notes are saved),
  `reconciliation.service.ts`. Permissions `RECONCILIATION_VIEW` / `RECONCILIATION_MANAGE`.
- The day list shows 14 days. A match window of 60 minutes is `MATCH_WINDOW_MS`.
- Charges are recognised from the Charge column and from narrations such as stamp duty and VAT.
- Send to Unreconciled Transfers takes the same reference claim as a webhook, so a late webhook for the same
  transaction is ignored as already processed.
