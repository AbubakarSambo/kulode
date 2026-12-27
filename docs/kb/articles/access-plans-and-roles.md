---
sources:
  - api/src/common/permissions.ts
  - api/src/common/plan-limits.ts
  - api/src/common/guards/**
  - api/src/common/decorators/**
  - client/src/lib/permissions.ts
  - client/src/App.tsx
  - client/src/components/layout/**
---

# Why can't I see or do X? Modules, mode, plan, subscription and roles

Status: live. Verified against code; not yet clicked through in the app.

Check this page first whenever a customer says a menu item, page or button is missing, or an action is
refused. Five things decide what someone sees, and the bot should check them in this order.

## 1. Subscription: expired means read-only for everything

When the subscription has **expired**, or a **trial has ended** without paying, the whole business goes
**read-only**. Staff can look at everything but can't save anything: **no new orders, no payments, no
shift close, no menu changes**. The message is:

"Your subscription has expired. The system is in read-only mode. Please renew your subscription to perform
this action."

- Fix: an admin renews under **Billing & Plans**. Payment and sign-in still work while read-only,
  and so does the support chat (the **Help** button) where it's switched on.
- After renewing, it can take up to 30 seconds before saving works again.
- A **cancelled** subscription, or one whose renewal payment failed, keeps working until the paid period
  ends. Then it expires and the business goes read-only, like an ended trial. A bank debit that is still
  settling gets a short grace period first.
- Some businesses are exempt from expiry ("grandfathered").

## 2. Modules: POS, Invoicing or both

Each business has POS, Invoicing or both, set when it's created.

- **POS only**: the Sell, Orders, Tables, Kitchen, Shift, Menu and POS Reports pages. No Invoices, Clients
  or Payments (invoicing).
- **Invoicing only**: Invoices, Clients, Payments, Expenses, Vendors, Tax, Reports. No POS pages.
- **Both**: everything.

A customer can't change this themselves; it's set up by Tarione.

## 3. POS mode: Restaurant or Retail

- **Restaurant**: menu, tables, kitchen and drinks boards, order types, leaderboard.
- **Retail**: barcode checkout and held sales. **Tables, Kitchen, Drinks, Menu, Categories, Order Types and
  Leaderboard are hidden.** Products are managed under Inventory (labelled for retail).

## 4. Plan

Pro is the only plan sold now. Starter and Business still exist for businesses that already have them.

| | Free | Starter | Pro | Business |
|---|---|---|---|---|
| Users | 1 | 1 | No limit | No limit |
| Invoices a month | 5 | 30 | No limit | No limit |
| Overview, Expenses, Vendors, Tax, Reports, Insights, Inventory, AI Chat | No | No | Yes | Yes |

Retail businesses manage their products under Inventory, so a retail business below Pro can't reach its
product list from the menu.

- Pro has no user limit, and neither does an active **trial**.
- Opening a Pro page on a lower plan shows "Upgrade to PRO … View Plans & Upgrade".
- On Free or Starter, adding a user past the limit says "Your (plan) plan allows up to (n) user(s). Please upgrade to add more."
- Pro prices: ₦49,000 a month, ₦139,500 for 3 months, ₦264,500 for 6 months, ₦490,000 a year.

## 5. Role

Floor roles go up a ladder; each can do everything the one below can:

**Waiter → Cashier → Supervisor → Manager → Admin → Super Admin**

Outside the ladder:

- **Pass, Runner, Kitchen**: the kitchen track (kitchen boards, retry a failed print).
- **Storekeeper**: stock only (counts, restocks, products), never sells.
- **Staff, Accountant**: invoicing roles.

What each level adds (POS):

| Role | Adds |
|---|---|
| Waiter | Take orders, split to a new bill, move items, mark ready for payment, see their own item sales, leaderboard, save customer phone numbers, enrol loyalty members |
| Cashier | Take payments, merge orders, void and discount (with a supervisor's PIN), take goods back on a retail sale (with a supervisor's PIN), open and close shifts, wallet top-ups, unreconciled transfers, POS payments list, all staff's item sales, add menu items and categories, handle online orders (including declining ones not yet accepted) |
| Supervisor | Approve voids and discounts with their own PIN, POS dashboard, reassign payments, key in phone numbers for others, link a customer added from a transfer to an existing one |
| Manager | Menu, table, order type and payment type setup; sales report; open a shift after the fact; wallet adjustments and customer credit limits; move items of a paid wallet order to another customer; Daily Reconciliation (upload statements and resolve); stock restocks; add and manage floor staff; see everyone's leaderboard amounts; mark online order refunds |
| Admin | Settings (printers, Moniepoint, loyalty, online ordering, delivery areas, year in review), billing, AI Chat, the support chat (**Help** button, where it's switched on), leaderboard and phone-collection setup, product setup, manage all staff except admins; void a paid order entered twice |
| Super Admin | Everything, including managing admins |

Sign-in:

- Waiter, Cashier, Supervisor, Pass, Runner, Kitchen and Storekeeper can sign in with a **PIN** on a shared
  device.
- Manager and up sign in with **email and password** only. Supervisors and up can also hold an
  **approval PIN** for approving voids and discounts; for Managers and Admins, that PIN can't be used to
  sign in.

## Other switches that hide things

- **Loyalty** menu appears only when loyalty is switched on.
- **Today's takings strip** shows to floor staff only if the business turned it on.
- **Waiters keep to their own tables** locks other waiters' tables for waiter-only accounts.
- **Online orders** page appears only for Cashier and up.

## Internal notes (not for customers)

- Read-only guard: `api/src/common/guards/subscription-read-only.guard.ts` (blocks every non-GET request
  except auth, subscription, paystack and billing routes; 30 s cache).
- Plans: `api/src/common/plan-limits.ts`; effective plan in `subscription.service.ts`.
- `restrictedPages` in `PLAN_LIMITS` lists clients, invoices and payments for Free, but nothing in the
  client reads it (`canAccessPage` is never called). Pro gating is done by `PlanGatedRoute` in the client
  and by the plan guard on the API only for vendors, expenses, tax, reports and AI. Inventory is Pro in the
  client only.
- Roles: `client/src/lib/permissions.ts` mirrors `api/src/common/permissions.ts`.
- Menus: `client/src/components/layout/Sidebar.tsx` and `AppLayout.tsx`; routes in `client/src/App.tsx`.
