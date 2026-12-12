---
sources:
  - api/src/modules/leaderboard/**
  - api/src/modules/collection/**
  - api/src/modules/customers/phone-capture.service.ts
  - client/src/pages/pos/LeaderboardPage.tsx
  - client/src/components/pos/PhoneNumbersTab.tsx
  - client/src/components/pos/CollectionSettingsModal.tsx
  - client/src/components/pos/PeriodOutcomeModal.tsx
  - client/src/components/pos/PhoneCreditsModal.tsx
  - client/src/components/pos/QuickAddCustomerModal.tsx
  - client/src/components/pos/CustomerPhoneCapture.tsx
---

# Leaderboard and phone-number collection

Status: live, POS businesses. Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## What it does

**Leaderboard** (in the menu) ranks the floor staff. It has two kinds of tab:

- **Sales tabs** (revenue, average check): who sold the most in a period.
- **Phone Numbers**: during a **collection drive**, who saved the most new customer phone numbers, with a
  target, a reward and a deduction for payroll.

## Who can do what

| Action | Who |
|---|---|
| See the Leaderboard | Waiter, Cashier, Supervisor and up |
| See other people's actual amounts | Manager and up (or everyone, if the business switches that on) |
| Leaderboard settings, collection periods and targets | Admin and Super Admin |
| Save a customer's number (and earn the credit) | Waiter and up |
| **Quick add customer**, and "Collected by" for numbers from paper or QR forms | Supervisor and up |
| See captured numbers and **revoke** a credit; period outcome and payroll CSV | Manager and up |

## Sales leaderboard

- Counts **fully paid** orders closed in the period, without comps. An order counts for its **waiter**, or
  for whoever rang it up when it has no waiter. Online orders without a waiter count for nobody.
- **Leaderboard settings**:
  - **Rank by**: revenue and/or average check
  - **Who competes**: Waiters and/or Cashiers
  - **Places shown**: default 5
  - **Min. orders (avg check)**: default 5. Average check only ranks staff with at least this many orders, so
    one big table can't top it.
  - **Show everyone's amounts to all staff**: off by default. When off, staff see everyone's rank and a bar,
    but real figures only for themselves.

## Phone-number collection

### Setting up a period (Admin)

**Phone collection** settings:

- **Name**, **Starts**, **Ends**. Periods can't overlap.
- **Who takes part**: Waiters, Cashiers, Supervisors and/or Managers.
- **Minimum numbers each**: below it at the end is **Red** (deduction).
- **Reward threshold each**: at or above it is **Green** (incentive). It must be at least the minimum.
- **Incentive (₦)** and **Deduction (%)**.
- **Coverage goal (%)**: the share of customers that should have a phone number.
- **Opening counts and personal targets** per person.

### Earning credits

- A staff member earns **one credit per customer**, the first time that customer gets a valid number, from
  the order, the Pay screen, the customer form or Quick add.
- A number already on another customer gives no credit: "That number is already saved — no credit is given
  for it."
- Made-up or invalid numbers are refused (see `customers-wallet-credit.md`).
- Supervisors and up can credit someone else with **Collected by**, for numbers from paper or QR forms.

### The Phone Numbers tab

It shows each person's count and **zone** against the pace for how far into the period it is:

- **Green**: on pace for the reward threshold, or already past it.
- **Normal**: on pace for the minimum.
- **Red**: behind the minimum pace ("(n) behind pace").

It also shows the team total, and **Customers with a phone number** (coverage).

### End of the period

- **Period outcome** (Manager and up) shows each person's count, zone and payroll result. It's
  **Provisional** until the period is locked.
- The period **locks automatically** from the day after its end date (checked hourly), or an Admin can lock
  it. Once locked it's **Final**, the payroll CSV is ready, and credits can no longer be revoked.
- Green gets the incentive, Red gets the deduction, Normal gets nothing. **Tarione only reports this.
  Payroll applies the money.**

### Revoking a credit (Manager and up)

From **Captured numbers**, revoke a credit that shouldn't count (a fake number, for example). Not possible
once the period is locked.

## Troubleshooting

**A waiter isn't on the leaderboard**
Their role isn't in **Who competes** (or **Who takes part** for Phone Numbers), or they have no paid orders
in the period. Orders still open don't count.

**A waiter didn't get credit for a number**
The customer already had a number, the number was on another customer, it was refused as invalid, or
someone else was set as "Collected by". Only one credit per customer, ever.

**Staff can't see amounts**
Intended: only Manager and up see others' figures, unless the business switches it on.

**"(period) is locked, so its credits can no longer be revoked"**
Intended: the period's counts are final.

**"These dates overlap the existing period (name)"**
Choose dates that don't overlap.

## Internal notes (not for customers)

- `api/src/modules/leaderboard/` (settings defaults, ranking builder), `api/src/modules/collection/` (zones:
  pace = target × days elapsed ÷ days total, rounded up; hourly lock; payroll CSV).
- One credit per customer: unique `customerId` on `PhoneCredit` (`phone-capture.service.ts`).
- Coverage is an approximate SQL pattern over all active customers.
