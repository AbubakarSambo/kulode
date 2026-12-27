---
sources:
  - api/src/modules/subscription/**
  - api/src/common/plan-limits.ts
  - client/src/pages/settings/BillingPage.tsx
  - client/src/pages/settings/DirectDebitChargeForm.tsx
---

# Paying for Tarione: trial, subscription and renewals

Status: live. Plans, prices and what read-only means are in `access-plans-and-roles.md`. This page covers
paying. Verified against code; screens checked on the demo businesses
(12 Dec 2026). Money topic: escalate any charge the
customer disputes.

## Who can do it

Under Settings → **Billing & Plans**:

| Action | Who |
|---|---|
| Pay for a plan (subscribe or renew by hand) | Supervisor and up |
| Bank account for renewals, Automatic Renewals on/off | Admin and Super Admin |
| **Cancel Subscription** | Super Admin only |

Paying and signing in still work while the business is read-only. Tarione staff helping with set-up can
never change billing or payment settings ("Only the business owner can change payment, bank or billing
settings.").

## The trial

A new business gets a **30-day Pro trial**, with no card needed ("No credit card required for trial").
There's no limit on users, during the trial or on Pro after it. When the trial ends without payment, the business becomes **read-only**
until it subscribes.

## Subscribing

1. **Choose how long to pay for**: 1, 3, 6 or 12 months. Pro is the only plan sold; longer terms cost less a
   month (see `access-plans-and-roles.md`).
2. **Pay with**:
   - **Card**, through Paystack. The card is saved for automatic renewals.
   - **Bank account**: approve the payment from the bank on Paystack, and use that account for renewals.
     **Only for 1 month**: "Terms longer than a month are paid by card. Choose 1 month to pay from a bank
     account." **See supported banks** lists the banks.
3. The plan starts once Paystack confirms. A bank payment "can take a few hours"; the page shows **Waiting
   for your bank to confirm**, and the business keeps working in the meantime.

Upgrading in the middle of a paid period doesn't cut short time already paid for.

## Renewals

- **Automatic Renewals** can be switched on or off.
- About a day before the end date, Tarione charges the **Renewal payment method**: the linked bank account if
  active, otherwise the saved card. If the bank debit fails, it tries the card.
- If renewal fails, or there's no card or bank account on file, the admin gets an email, and **at the end
  date the business becomes read-only** (Expired) until someone pays on Billing & Plans.
- A bank debit that's still settling gets a grace period before the business is treated as lapsed.

**Use a bank account for renewals** links a bank account (after subscribing). Only one can be linked: "A bank
account is already linked. Remove it before linking another." If the bank revokes it: "Your bank account was
revoked".

## Cancelling

**Cancel Subscription** stops renewal. The business **keeps working until the end of the period already
paid**, then becomes read-only.

## Receipts

**Payment Receipts** lists each payment with the date, amount charged and Paystack reference.

## Troubleshooting

**"The system is in read-only mode"**
The subscription or trial ended. Renew on Billing & Plans. See `access-plans-and-roles.md`.

**Paid but still read-only**
1. Bank payments can take a few hours.
2. Refresh Billing & Plans.
3. Still read-only: **escalate** with the Paystack reference.

**"Paying from a bank account is not available right now. Please pay by card."**
Paystack's bank payment isn't available at the moment. Pay by card.

**Renewal didn't go through**
The card expired or was declined, or the bank account was revoked. Pay again on Billing & Plans and check
the renewal method.

**Charged twice, or a charge they don't recognise**
**Escalate** (money).

## Internal notes (not for customers)

- `api/src/modules/subscription/subscription.service.ts`: `subscribe`, `renewSubscription` (bank first, card
  fallback, failure email), daily job at midnight UTC (renew ACTIVE ending within 24 h, then expire
  ACTIVE/CANCELLED past end date), `cancelSubscription` sets CANCELLED.
- Trial: 30 days on Pro (`auth.service.ts`, `org-setup.service.ts`).
- Bank checkout is gated by `BANK_CHECKOUT_ENABLED` (unset = on in prod); direct debit at checkout is a pilot
  for orgs in `DIRECT_DEBIT_CHECKOUT_ORG_IDS`.
- Test accounts pay ₦100 for any plan (`TEST_ACCOUNT_PRICE`).
- Manual payments (bank transfer outside Paystack) are recorded by the platform owner.
- `@OwnerOnly` blocks a platform manager's temporary setup access (`viaSetupAccess`), not other roles.
