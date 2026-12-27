<article path="articles/access-plans-and-roles.md">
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

- Fix: an admin renews under **Billing & Plans**. Payment and sign-in still work while read-only.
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
| Admin | Settings (printers, Moniepoint, loyalty, online ordering, delivery areas, year in review), billing, AI Chat, leaderboard and phone-collection setup, product setup, manage all staff except admins; void a paid order entered twice |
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
</article>

<article path="articles/ai-chat.md">
---
sources:
  - api/src/modules/ai/**
  - client/src/pages/ai-chat/**
  - client/src/pages/pos/PosAiChatPage.tsx
---

# AI Chat (ask questions about your business)

Status: live, **Pro plan**. Verified against code; not yet clicked through in the app.

## What it does

Owners type a question in plain words and get an answer built from their own data, often with figures,
charts and tables. Conversations are saved and can be reopened or deleted.

There are two versions:

| Version | For | Who | What it can look at |
|---|---|---|---|
| **AI Chat** in the POS menu ("Ask about your restaurant") | Restaurants and shops | Admin and Super Admin | Sales summary and trend, top menu items, orders and order detail, customers and their history, shifts and shift reports |
| **AI Chat** in Invoicing ("Ask about your business") | Invoicing businesses | Admin and up, Accountant | Financial summary, cash flow, outstanding invoices, top clients, expenses, products and services, clients and their history, invoices, payments, inventory, vendors |

Example questions it suggests: "How were sales today compared to yesterday?", "What are my best-selling menu
items this month?", "Show me my recent orders", "Which clients owe me the most money?", "What were my biggest
expenses last quarter?"

## Good to know

- It **only reads**. It can't change orders, prices, settings or anything else.
- It only sees **this business's** data.
- It remembers the last 10 messages of the conversation.
- Answers come from an AI model and can be wrong. Check important figures against **Reports**.
- Lists it looks at are capped (about 50 rows), so "all orders this year" may be summarised rather than
  complete.

## Troubleshooting

**AI Chat isn't in the menu**
It needs the **Pro** plan. On the POS side it's Admin and Super Admin only.

**"Sorry, something went wrong. Please try again."**
Try again, or ask a shorter, more specific question. **Escalate** if it keeps happening.

**"Sorry, something went wrong formatting the report. Please try asking again."**
The answer couldn't be put together after a few tries. Ask again. **Escalate** if it keeps happening.

**The answer has text but no charts or tables**
Ask again. Not every question gets a chart.

**The answer doesn't match Reports**
Trust Reports. Note the question and **escalate** so it can be checked.

## Internal notes (not for customers)

- `api/src/modules/ai/ai.service.ts`: DeepSeek (`deepseek-chat`) via the OpenAI SDK; two stages (a tool
  calling "data analyst" loop, then a layout/synthesis step). Needs `DEEPSEEK_API_KEY`, otherwise "AI
  features are not configured on this environment".
- The layout step is tried up to three times when the model returns an empty or broken reply
  (`presenter-reply.ts`). If all fail, the summary is shown without charts when it can be recovered, and
  Sentry gets "AI chat: no usable reply from the model".
- POS tools: `pos-ai-data.service.ts` wraps existing org-scoped services.
- Customer data (names, phone numbers, order details) is sent to an outside AI provider when the chat runs.
  Worth knowing before the support bot design copies this pattern.
</article>

<article path="articles/billing.md">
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
</article>

<article path="articles/customers-wallet-credit.md">
---
sources:
  - api/src/modules/customers/**
  - api/src/modules/wallet/**
  - api/src/common/phone.ts
  - client/src/pages/pos/CustomersListPage.tsx
  - client/src/pages/pos/CustomerDetailPage.tsx
  - client/src/components/pos/CreditHistory.tsx
  - client/src/components/pos/MoveItemsToCustomerModal.tsx
---

# Customers, wallet and credit

Status: live, every POS business. Verified against code; screens checked on the demo businesses
(12 Dec 2026). Money topic:
escalate disputes about balances.

## What it does

**Customers** keeps a profile for each guest: name, phone, email, notes, their orders, top dishes and drinks,
and a **wallet**.

The wallet is a running balance:

- **Positive**: the customer has paid in advance (a deposit) and can spend it.
- **Negative**: the customer **owes** the business ("on account"). This is only allowed up to the
  customer's **credit limit**.

Loyalty membership and message consent are covered in `loyalty.md`; collecting phone numbers in
`leaderboard-and-phone-collection.md`.

## Who can do what

| Action | Who |
|---|---|
| Add a customer, attach a customer to an order, pay from the wallet | Everyone who takes orders |
| **Top Up** on the customer's Wallet card (money in) | Cashier and up, Accountant |
| **Adjust** on the Wallet card (a manual change with no money behind it) | Manager and up |
| Set a **credit limit** | Manager and up |
| **Link to existing customer** (a customer tagged Auto from transfer) | Supervisor and up |
| Move a wallet payment to the right customer | Supervisor and up, Accountant |

## Adding customers

- **New Customer** on the Customers page, or from the Sell screen / order.
- **Import Customers** from a spreadsheet.
- A phone number can belong to only one customer ("Customer already exists"). Numbers typed without a
  country code are read as the business's country (Nigeria by default).
- Numbers that look made up are refused: "That number looks made up (repeated digits)" or "(digits in
  sequence)", "That is not a valid phone number", or "That number is not allowed" (the business blocked it).

### Customers tagged "Auto from transfer"

With **Add transfer payers as customers** switched on (see `moniepoint-and-transfers.md`), Tarione
adds some customers itself, under the name on the bank transfer. They show on the Customers page but can't
be picked at the till until a phone number is added. If one is somebody you already have, open it and tap
**Link to existing customer** (see `moniepoint-and-transfers.md`).

## The wallet

### Top up (money in)

**Top Up** (on the customer's page, Wallet card): amount and **Payment Method** (cash, bank transfer, card, other). It shows in the shift
cash-up under that method (cash top-ups are expected in the drawer). A Moniepoint payment that wasn't for an
order can also be put on a wallet from Unreconciled Transfers.

If the customer owes money, a top-up pays off the debt first.

### Paying from the wallet

At **Close & Pay**, choose **Customer Wallet** (the customer must be attached to the order). The screen shows the
current balance and the balance after payment.

- If the payment takes the balance below zero, it's **credit**. It's refused beyond the credit limit:
  "This customer does not have enough wallet balance or approved credit to cover this payment".
- If the business switched on **credit-sale approval**, any wallet payment that puts the customer into
  debt also needs a supervisor's or manager's PIN.

### Adjusting (Manager and up)

**Adjust** (Wallet card) changes the balance by a signed amount (positive adds, negative takes away) and
needs a **Reason**. Use it for corrections, never for money actually received (use Top Up for that).

### Credit limit (Manager and up)

How far below zero this customer may go. 0 means no credit. Every change records who made it and the old
and new limits. **View who's owing** lists customers with a negative balance.

### History

The customer's page lists every top-up, wallet payment, adjustment and refund with the balance after each.

### Statement

When a customer owes money, **Statement** on the Wallet card opens the print window, where it can be printed
or saved as a PDF. It lists the whole wallet history (newest first), the amount owed and, if set, the bank
details for paying by transfer. A long history runs to more than one page.

## Wrong customer on a wallet payment

If a wallet payment was taken from the wrong customer, a Supervisor and up can **Reassign Payment** from the
order: it's refunded to the first customer's wallet and charged to the right one, in one step. If the right
customer doesn't have enough balance or credit, nothing changes. This only works for an order paid entirely
from one wallet; anything mixed needs to be fixed by hand (escalate). A paid order's customer
can only be changed on the **same business day**, with a reason.

The order keeps its one wallet payment, on the day it was first paid; only who paid it changes. Sales and
payment figures count the order once. (Before December 2026 a reassigned order showed a second wallet
payment and was counted twice in wallet sales; those orders have been corrected. A shift that was already
closed keeps the figures it was closed with.)

## One item on the wrong customer's tab

When only some of a paid order belongs to someone else ("that bottle was his, not mine"), a **Manager and
up** opens the order and taps **Move items** (next to Reassign payment). They tick the items, choose how
many if there is more than one (for example 1 of 2 bottles), pick the right customer and give a reason.
The screen shows the amount before anything is moved.

- The items go onto a new paid order for the right customer, with the same table, waiter, date and time
  as the original. The original order keeps the rest.
- The amount includes the items' share of VAT, entertainment tax and service charge, at the rates the order
  was charged. Delivery stays on the original order. The two orders add up to exactly what was paid.
- The first customer's wallet gets that amount back and the second customer's is charged it, in one step.
  If the second customer doesn't have the balance or credit, nothing changes.
- Sales stay on the day of the sale, so no day's, shift's or report's totals change. Nothing is printed and
  stock doesn't change.
- Both orders and both wallet entries carry the reason.

It works only on an order that is **paid**, paid **entirely from one wallet**, has **no discount**, and was
paid within the last **30 days**. Moving everything is what **Reassign payment** is for. Loyalty rewards
on the order can't be moved. With loyalty on, the right customer gets loyalty spend for what was moved; the
first customer's spend for the original order isn't reduced.

There's no undo button: to put items back, move them again from the new order to the first customer.

## Deleting a customer

**Delete** hides the customer; their past orders keep them. (Anyone signed in can currently do this; see
the parked permission findings in `PLAN.md`.)

## Troubleshooting

**"This customer does not have enough wallet balance or approved credit to cover this payment"**
The balance plus credit limit doesn't cover the bill. Top up, raise the credit limit (Manager and up), or
take another payment method for the rest.

**"A supervisor or manager needs to approve this with their PIN" when paying from the wallet**
Credit-sale approval is on, and this payment puts the customer into debt.

**"A customer must be attached to the order to pay from their wallet"**
Attach the customer first.

**"Customer already exists" when adding**
That number is already saved on another customer. Press **Open customer** on the message to go to them.

**The balance looks wrong**
Check the customer's wallet history. **Escalate** if the customer disputes it.

**A wallet top-up isn't in the shift's cash**
It's counted under the method chosen when topping up. A top-up recorded as transfer won't be expected in
the drawer.

## Internal notes (not for customers)

- `api/src/modules/wallet/wallet.service.ts`: top-up (`TOPUP`, methods CASH/BANK_TRANSFER/CARD/OTHER),
  adjust (signed, reason required), charge with credit-limit check and optional approval.
- Credit approval decision: `OrdersService` (around `creditSaleApproval`).
- Reassign (`OrdersService.reassignPayment`): REFUND to the old customer and ORDER_DEBIT to the new one both
  point at the order's original WALLET `Payment`, which gets the reason appended to its notes. Until Dec
  2026 it created a second Payment row, so payment sums doubled the order; migration
  `20261216090000_merge_reassigned_wallet_payments` merged the 26 existing ones (3 businesses, ₦3.89M).
  Stored `ShiftPaymentBreakdown` rows of shifts closed before the fix were not rewritten.
- Move items (`OrdersService.moveItemsToCustomer`, `POST /orders/:id/move-to-customer`, permission
  `ORDER_MOVE_TO_CUSTOMER` = Manager and up; window `MOVE_TO_CUSTOMER_WINDOW_DAYS`). Charges split by
  `splitPaidOrderCharges` in `order-charges.ts`. The new order and its payment copy the original's
  `createdAt`/`closedAt`/payment date; the original Payment's amount shrinks. REFUND to the old customer
  points at the original payment; the new ORDER_DEBIT at the new one. Idempotent on `clientRequestId`.
  Loyalty: `creditOrderSpend` (force) on the new order; the old order's SPEND entry is left as it was
  (ledger allows one per order and customer). Managers approve their own credit sales, so no PIN prompt.
- Credit limit changes are logged in `CustomerCreditChange`. The schema comment on `Customer.creditLimit`
  says Admin only; the permission (`CUSTOMER_CREDIT`) is Manager and up.
- Phone rules: `api/src/common/phone.ts`; duplicates `PHONE_EXISTS` in `phone-capture.service.ts`.
</article>

<article path="articles/daily-reconciliation.md">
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

- See the page, upload or remove statements, explain money, choose matches and name terminals: **Manager, Admin
  and Super Admin**.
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
</article>

<article path="articles/delivery-areas.md">
---
sources:
  - api/src/modules/delivery-areas/**
  - client/src/pages/settings/DeliveryAreasPage.tsx
  - client/src/components/pos/DeliveryTiles.tsx
  - client/src/components/pos/DeliveryRow.tsx
  - client/src/lib/deliveryAreaName.ts
---

# Delivery areas and delivery fees

Status: live. Verified against code (14 Dec 2026). Restaurant screens.

## What it does

A restaurant lists the places it delivers to, each with its own **price**. The one list is used at the till
and on the online ordering link. The fee is kept apart from food: it has its own line on the bill and its
own total in reports.

## Setting up areas (Settings → Delivery areas)

Admin and Super Admin.

- Type the **Area** (for example "Wuse 2") and **Price (₦)**, then **Add**. Names are up to 60 characters and
  must be different from each other (capitals don't count): "You already have an area with that name".
- To change a name or price, edit it and press **Save**. The bin icon removes an area.
- Changing or removing an area doesn't change orders already made: each keeps the area name and fee it had.

**Already selling delivery as menu items?** The same page shows **Selling delivery as a menu item?** Tick the
items, check the area names and press **Move … to delivery areas**. The items are marked unavailable, not
deleted, so past orders and reports stay as they are. Where one name has two prices, choose one; an area that
already exists keeps its price.

## Delivery at the till

**New order:** areas show as buttons under **Delivery** (and under "All"). Tap one to add it, tap it again or
use the remove button on the bill to take it off. An order has one delivery area.

**An existing order:** use **Add delivery** or **Change** in the order's totals, or pick an area while adding
items.

| Change | Who |
|---|---|
| Add delivery, or move to a dearer area | Anyone who can sell |
| Move to a cheaper area, or remove delivery | Supervisor and up, or with a Supervisor's or Manager's PIN |

Adding or changing the area on an existing order prints a delivery docket.

Delivery can't be changed once any payment is recorded on the order ("This order already has a payment
recorded — cannot change its delivery"). While offline, delivery can't be added to an existing order: "Add the
delivery once you are back online".

## Delivery on the online ordering link

With areas set up, the guest **must choose one** and pays its price. The single **Delivery fee (₦)** under
Settings → Online ordering is used only when there are no areas. Delivery also has to be switched on there
(**Offer delivery**). See `online-ordering.md`.

## Money, bills and reports

- **No VAT, entertainment tax or service charge** is added to delivery.
- Discounts don't reduce it. A final total below the fee is refused: "The final total cannot be lower than the
  delivery fee".
- The printed bill and receipt show a **Delivery - (area)** line.
- The **sales report** has a **Delivery fees** section (orders and amount per area) for closed, paid orders.
  It isn't part of item sales, so it shows what is owed to riders.
- The **shift report** shows a **Delivery fees** line.

## Splitting and merging

- When a bill is split, the delivery fee stays on the original order.
- An order with a delivery fee can't be merged into another, or have all its items moved off. Remove the
  delivery first.

## Troubleshooting

**No Delivery button on the till**
No areas are set up. An Admin adds them under Settings → Delivery areas.

**The "Delivery" menu category disappeared from the till**
Once areas exist, an empty category whose name starts with "Deliver" is hidden so there aren't two.

**A cashier can't remove delivery**
It needs a supervisor's or manager's PIN.

## Internal notes (not for customers)

- `api/src/modules/delivery-areas/`: CRUD and `importFromMenu`. The API allows Manager and up
  (`MENU_MANAGE`), but the settings page is Admin only.
- Fee on orders: `OrdersService.setDelivery` and order creation; `deliveryFee` and `deliveryAreaName` are
  copied onto the order.
</article>

<article path="articles/feature-inventory.md">
---
sources:
  - api/src/config/configuration.ts
  - client/src/App.tsx
  - client/src/components/layout/**
---

# Tarione feature inventory (draft for review)

Source: the code at `main` (9e24ba1), read on 2026-12-12. Taken from routes, menus, permissions, the
database schema and API endpoints. Nothing here has been clicked through in the app yet.

How to read each line: **Feature**: what it does. Where it is in the app. Who can use it. What has to be
true for it to show up.

## 1. What decides what a business sees

These explain most "I can't find X" questions, so the bot needs them before anything else.

- **Modules**: each organization has POS, Invoicing, or both. That decides which menu groups appear.
- **POS mode**: Restaurant or Retail. Retail hides Tables, Kitchen, Drinks, Menu, Categories, Order Types
  and Leaderboard, and sells by barcode scan instead.
- **Plan**: Free, Starter, Pro, Business. Pro unlocks Overview dashboard, Expenses, Vendors, Tax, Reports,
  Insights, Inventory and AI Chat.
- **Subscription status**: trialing, active, past due, cancelled, expired. Some screens go read-only when
  the subscription lapses.
- **Roles**: Super Admin, Admin, Manager, Supervisor, Cashier, Waiter (each can do everything the one
  below can), plus Pass, Runner, Kitchen (kitchen track), Storekeeper (stock only), and Staff and
  Accountant (invoicing). Floor roles can sign in with a PIN; Manager and up use email and password.
- **Several businesses on one login**: an admin can belong to more than one organization and switch
  between them. "All businesses" shows a combined view.

## 2. Selling (POS)

- **Sell screen** (`Sell`): build an order, pick table, order type, customer, waiter. Restaurant mode.
- **Retail checkout** (`Sell`, retail mode): scan or search, checkout, per-product VAT (standard, zero-rated,
  exempt).
- **Return items** (retail): on a paid retail sale, take goods back with no time limit. Cashier and up, a
  Cashier needs a supervisor PIN. Items go back on the shelf or are written off; money goes back as cash, the
  original method or store credit. See `orders-and-bills.md`.
- **Hold and recall a sale** (retail): park a cart at one till, pick it up at any till; discard keeps a
  record. Parked carts expire.
- **Orders list and order detail** (`Orders`): everything after the order is opened. Actions on an order:
  - Add items, item note, order notes
  - Change order type, assign waiter, attach or correct customer
  - **Split the bill**: "Bill Split", number of ways, and "Move to Another Order" (moves items)
  - **Merge**: "Merge Another Order In" (Cashier and up), "Merge Bill 2 back in" (undoes a split; Waiter and up)
  - Apply discount, void order (Cashiers need a supervisor PIN for both)
  - Undo an item: the same waiter can remove an item within 20 seconds (configurable) without a PIN
  - Close order and take payment; email receipt; print bill
  - Reassign a payment that landed on the wrong order (Supervisor and up)
  - Move some items of a paid wallet order to another customer's tab, within 30 days (Manager and up)
  - Member discount and loyalty reward redemption (when loyalty is on)
- **Offline mode**: orders and closes made without internet queue up ("Waiting to sync", "Pending Sync")
  and send when the connection returns. Cash/offline close only.
- **Tables / floor** (`Tables`): table layout, status (available, occupied, reserved, needs cleaning),
  bulk-assign an order type to tables. Optional "waiters keep to their own tables".
- **Order types** (`Order Types`): Dine In, Takeaway, or custom ones.
- **Payment types** (`Payment Types`): the tender options at close.
- **Taxes and charges on a bill**: VAT, entertainment/consumption tax and service charge, each switched on
  for the organization and toggled per order.
- **Today's takings strip**: optional live total shown to floor staff.

- **Daily Reconciliation**: upload a Moniepoint account statement and compare it with recorded card and
  transfer money, day by day. Manager and up see it, upload and resolve. See
  `daily-reconciliation.md`.

## 3. Kitchen and printing

- **Kitchen, Drinks and station boards** (`Kitchen`, `Drinks`): item statuses Pending → On it → Pass →
  Served; who made the item can be recorded.
- **Printers** (Settings → Printers, Admins only): add printers (network, USB or Bluetooth), station name,
  paper width, "prints dockets" and "prints bills" switches, test print, assign menu categories.
- **Print agent**: a small Windows program at the restaurant that sends jobs to the printers. Paired with a
  code from the Printers page; shows online/offline; scans the network for printers and follows a printer
  when its IP changes. Failed jobs can be retried (Kitchen track and Cashier up).
- **How a docket picks its printer** (checked in `printing.service.ts`): routing is set **per printer**.
  - A docket printer with **no categories** prints **every** item.
  - A printer with categories prints only items in those categories.
  - An item in two categories prints at every printer that has either one.
  - If every printer has a category list and an item's category is on none of them, the item prints
    **nowhere**, and nothing tells the user.

  Note: the database comment says "a category with no printer goes to every printer". The code does
  something different, which is why I'm checking claims against the code and not the comments.

## 4. Menu and stock

- **Menu** (`Menu`): items, price, description, prep time, several categories per item, change history,
  recipe (ingredients) with plate cost, margin and sales stats. CSV import.
- **Categories** (`Categories`): sort order, active, kind (food, drink, other).
- **Inventory** (`Inventory`, Pro): items, barcodes, restock and adjustments, movement history, label
  printing, CSV import. Recipes deduct stock when orders are placed.
- **Storekeeper role**: counts, receives and edits stock, never sells.

## 5. Shifts, staff and performance

- **Shift** (`Shift`): one till cash-up for the whole business: open with a float, close with a counted
  total, variance and shift report. Selling doesn't need an open shift. Managers can open a shift after
  the fact. (See `shifts.md`.)
- **Users** (`Users`): add staff, roles, PINs, resend invites. Managers manage floor staff only.
- **Approval PIN**: Supervisors and up can hold a PIN that approves a cashier's void or discount.
- **Leaderboard** (`Leaderboard`): staff ranking by revenue or average check; settings decide who sees
  amounts.
- **Phone number collection** (inside Leaderboard): staff earn credit for saving customer numbers;
  periods, targets, outcome and payroll CSV; credits can be revoked.

## 6. Customers, wallet and loyalty

- **Customers** (`Customers`): profiles, stats, phone lookup, quick add, message consent (single and bulk,
  with undo).
- **Wallet and credit**: top-ups, manual adjustments (Manager up), credit limits (Manager up), optional
  approval for sales that put a customer into debt.
- **Loyalty** (Settings → Loyalty, reports under `Loyalty`): enrolment, reward rules, expiry, member
  discounts, welcome messages and a queue for failed ones. Counts spend only from when it was switched on.
- **Customer year in review** (Settings → Year in review): shareable story links for regulars; off until
  switched on.
- **Owner year in review**: the restaurant's own year summary (Admins).

## 7. Payments and reconciliation

- **Moniepoint POS** (Settings → Moniepoint POS): connect the business's Moniepoint account. Card swipes and
  POS transfers close matching open orders by amount.
- **Unreconciled transfers** (`Unreconciled Transfers`): payments that didn't match an order; assign to an
  order, put on a customer's wallet, or ignore. Option to attach a customer after an automatic close.
- **Transfer payers as customers** (switch in Settings → Organization, off by default): someone who pays for an
  order by Moniepoint transfer is added to Customers, tagged **Auto from transfer**, and can be linked to an
  existing customer.
- **Paystack** (Settings → Paystack): settlement account for online payments and invoice payment links.
- **POS payments list** (`Payments`).

## 8. Online ordering

- **Online ordering** (Settings → Online ordering, Delivery areas): public order page per business, pickup
  and delivery, delivery fee and areas, opening hours, accept, ready, decline and refunded. Unaccepted
  orders alert a WhatsApp number. Off unless switched on; your notes say message templates are still
  pending with Meta.

## 9. Reports and dashboards

- **POS dashboard** (`Dashboard`, Supervisor up): summary, today, trend.
- **POS reports** (`POS Reports`): item sales (waiters see only their own) and the sales report
  (departments, dayparts, staff, controls; Manager up). CSV export.
- **Business day**: reports count "today" from the shift start and end times set for the organization.
- **Shift report** for the owner: sent automatically by WhatsApp and email when a shift closes, to the
  numbers and addresses under Settings → Organization. The owner doesn't need a login. (See `shifts.md`.)
- **AI Chat** (Pro, Admins): ask questions about the business's own data. There are separate POS and
  invoicing versions.
- **Insights** (Pro).

## 10. Invoicing side

- **Clients, invoices, payments**: create, send, duplicate, cancel, PDF and image, share links, reminders by
  email and WhatsApp, write-offs with undo, part payments.
- **Automatic reminders** (Settings → Automatic reminders): approve-first or automatic chasing of unpaid
  invoices.
- **Services** (catalog), **Expenses** with categories and bulk recategorize, **Vendors** with payouts.
- **Reports** (income, expenses, outstanding, cash flow, top services and products) and a **Tax filing pack**.
- **Directors** (company directors on the organization profile).

## 11. Account and settings

- **Organization** profile: logo, address, RC number, TIN, currency, timezone, invoice prefix, receipt bank
  details, QR code on receipts.
- **Billing & Plans**: subscribe, card or bank direct debit, auto-renew, cancel, payment history.
- **System Updates**: the in-app changelog.
- **Google Sheets sync**: sends data to a sheet the business shares.

## 12. Platform-only (yours, not customers')

War room, admin activity, organization setups and invites, go-live wipe, trials, impersonation, printer
diagnostics, demo orgs, accounting feed. Useful for the bot's internal layer only.

## Features behind server switches

Production values as of 2026-12-12 (from the Railway variables), with what an unset variable means in code:

| Switch | Production | Effect |
|---|---|---|
| `INVOICE_COLLECTIONS_ENABLED` | true | Automatic invoice reminders run |
| `WHATSAPP_LOYALTY_ENABLED` | true | Loyalty WhatsApp messages send |
| `WHATSAPP_WRAPPED_ENABLED` | true | Year-in-review WhatsApp messages send |
| `BANK_CHECKOUT_ENABLED` | unset | **On** (only `false` turns it off) |
| `PAYSTACK_RECONCILE_ENABLED` | unset | **On** (only `false` turns it off) |
| `SHEET_SYNC_ENABLED` | unset | **Off**: Google Sheets sync is paused and rows queue up unsent |

## Not on main, so left out

Tipping (on its own branch).
</article>

<article path="articles/inventory.md">
---
sources:
  - api/src/modules/inventory/**
  - client/src/pages/inventory/**
---

# Inventory (Catalog for shops)

Status: live. Called **Inventory** for restaurants and **Catalog** for retail businesses. The menu link shows
on the **Pro** plan and up. Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## What it does

Keeps a list of stock items (ingredients, drinks, products) with how many are **on hand**, how many are
**reserved** for unpaid invoices, and how many are **available** (on hand minus reserved). Stock goes down
when things are sold, and up when it's received. Every change is recorded as a **stock movement**.

## Who can do what

| Action | Who |
|---|---|
| See stock and movements | Everyone signed in (the page itself needs Pro and up) |
| **Adjust Stock**: Restock or Write-off | Admin and up, Manager, Storekeeper |
| Add, edit, delete, import items; assign barcodes | Admin and up, Storekeeper |

## Items

Each item has a name, unit (for example UNIT, KG, L), **Unit Price** (cost), **Sell Price** (shops), an
optional barcode, SKU and department, and a **Reorder Level**. **Initial Stock** sets the starting count.

- Names and barcodes must be unique: "An inventory item with this name already exists", "… with this barcode
  already exists".
- An item with stock reserved for an unpaid invoice can't be deleted: "Cannot delete an inventory item with
  active reservations. Cancel the related invoices first."

**Low Stock** (the filter): available quantity is at or below the reorder level.

### Import CSV

Columns: `name` (required), `barcode`, `sellPrice`, `unitPrice`, `department`, `unitOfMeasure`,
`reorderLevel`, `initialStock`, `sku`. Each row is loaded on its own: a bad row (duplicate barcode, missing
name) is reported and the rest still load.

### Barcodes and labels (shops)

Items without a barcode can be given the shop's **next in-store code** in one go (Admin and up, Storekeeper),
then printed with **Print Labels**. This is deliberately manual: import any existing codes first so a new
number doesn't clash with labels already on the shelf.

## Adjusting stock (Adjust Stock)

- **Restock**: adds the quantity (deliveries).
- **Write-off**: removes it (spoilage, breakage, count corrections). It can't take stock below zero: "Cannot
  reduce stock below 0. Current stock: (n)".

A note can be added. Both appear in the item's movement history with who did it.

## How sales take stock off

| What was sold | When stock goes down |
|---|---|
| A **menu item with a recipe** (ingredients) | When the item is marked **Served** on the kitchen board, once per item. Stops at zero rather than going negative. |
| A **retail product**, or an older menu item **linked directly** to one stock item | When the order is **fully paid**. No screen sets a direct link; restaurants use recipes. |
| An **invoice** line | **Reserved** when the invoice is created; taken off when the invoice is paid; released if it's cancelled. |

**Selling is never blocked by stock.** An item can be sold with nothing on hand. With recipes the count stops
at zero; for directly linked items and retail products it can go below zero, which shows a stock count is
needed.

So for restaurants: if dishes are never marked **Served**, recipe stock never goes down.

## Troubleshooting

**Stock isn't going down when dishes are sold** (restaurants). Check in this order; the first one that's true is the cause:
1. Is there anything in **Inventory**? A menu on its own has no stock. Add the stock items with how much is on
   hand.
2. Does the dish have a **recipe**? Without one, selling it takes nothing off. Open the menu item → **Edit
   Recipe** → choose the stock items it uses and how much per portion. Start with the best sellers.
3. Is the dish being marked **Served** on the kitchen board or the order? Recipe stock comes off then, not when
   the bill is paid.
4. Is the stock item already at **zero**? Recipes never take it below zero. Count it and **Restock**.
5. Does the recipe use the right stock item?

**Stock isn't going down when products are sold** (shops)
A product comes off when the sale is **fully paid**. Check the sale was paid in full.

**Stock is negative**
Directly linked items and retail products were sold with nothing on hand. Count the stock and Restock (or
Write-off) to correct it.

**"Available" is lower than "On Hand"**
Stock is reserved for unpaid invoices.

**Inventory isn't in the menu**
It needs the Pro plan. A retail shop sees it as **Catalog**.

**Can't delete an item**
It has stock reserved by an invoice; cancel or pay the invoice first.

## Internal notes (not for customers)

- `api/src/modules/inventory/inventory.service.ts`: `deductRecipeForOrderItem` (on SERVED, clamps at 0),
  `deductForOrder` (on final payment, no clamp), invoice `reserveForInvoice` / `deductOnPayment` /
  `releaseReservation`.
- The Pro requirement is enforced in the client only (route gate), not on the API; see `PLAN.md` parked
  findings.
- `MenuItem.inventoryItemId` (the direct link) is still accepted by the API but no screen sets it.
- The support agent checks the list above with `diagnose_stock_deduction`.
- Low stock is a client-side filter (`availableQuantity <= reorderLevel`); there are no low-stock alerts.
</article>

<article path="articles/invoicing.md">
---
sources:
  - api/src/modules/invoices/**
  - api/src/modules/invoice-collections/**
  - api/src/modules/clients/**
  - api/src/modules/payments/**
  - client/src/pages/invoices/**
  - client/src/pages/invoice/**
  - client/src/pages/clients/**
  - client/src/pages/payments/**
  - client/src/pages/settings/CollectionsPage.tsx
  - client/src/pages/settings/ServiceItemsPage.tsx
---

# Invoicing: clients, invoices, payments and reminders

Status: live, for businesses with the **Invoicing** module. Automatic WhatsApp reminders are switched on in
production (`INVOICE_COLLECTIONS`). Verified against code; not yet clicked through in the app. Money topic:
escalate disputes about payments.

## What it does

Bill clients (companies or people) with numbered invoices, share them by link, WhatsApp, PDF or image, take
payments (recorded by hand, or online with Paystack), chase what's owed with reminders, and write off what
won't be paid.

## Who can do what

| Action | Who |
|---|---|
| Clients and invoices: create, edit drafts, send, duplicate, share, remind | Everyone signed in (see internal notes) |
| **Record Payment**; see payments and receipts | Admin and up, Accountant |
| Delete a payment | Admin and Super Admin |
| Edit a payment | Super Admin only |
| **Cancel** or **Delete** an invoice; **Write off** a balance (and undo it) | Admin and Super Admin |
| Automatic reminders: approve or skip, see what needs attention | Admin and up, Accountant, Staff |
| Change reminder settings | Admin and Super Admin |

## How many invoices a month

| Plan | Invoices per month |
|---|---|
| Free | 5 |
| Starter | 30 |
| Pro | no limit |
| Business | no limit |

Over the limit on Free or Starter: "Your (plan) plan allows up to (n) invoices per month. Please upgrade to create more."

## Creating an invoice (New Invoice)

- Pick the client (**Billed To**), **Issue Date** and **Due Date**.
- Add lines: a saved product or service (**Select Predefined Item**) or a custom description, quantity,
  price, an optional line discount, and a **VAT Rate (%)**.
- **Notes** and **Terms & Conditions**.
- Payment can be split into **installments**, whose percentages must add up to 100%.
- Invoices are numbered automatically per year.
- Stock items on an invoice are **reserved** until it's paid (see `inventory.md`).

## Statuses

| Status | Meaning |
|---|---|
| **Draft** | Not sent yet. The only status that can be edited or deleted. |
| **Sent** | Sent to the client (**Mark as Sent**). |
| **Partially paid** | Some paid, a balance remains. |
| **Paid** | Fully paid, or the rest written off. |
| **Overdue** | Past the due date with a balance. Set automatically. |
| **Cancelled** | Cancelled; no payments allowed. |

## Sharing and getting paid

- **Share**: a public link the client can open without signing in, with PDF and image download. Also
  **Download PDF**, **Download PNG**, **Send via WhatsApp**.
- **Online payment**: with Paystack set up, the client can pay from the link (**Generate Payment Link**).
  Without it the page says **Paystack not set up** with **Go to Paystack Settings**.
- **Record Payment**: amount, date, method (Cash, Bank Transfer, Card, Other) and reference. It can't be more
  than the balance ("Payment amount exceeds remaining balance of (n)"), and can't be added to a draft or
  cancelled invoice.

## Reminders

**One at a time**, on Sent or Overdue invoices:

- **Email**: the client needs an email ("Client does not have an email address").
- **WhatsApp**: the client must have **opted in** to WhatsApp messages ("Client has not opted in to WhatsApp
  messages").

**Automatic reminders** (Settings → **Automatic reminders**):

- **Schedule**: by default 2 days before the due date, on the due date, 3 days after, and 7 days after.
- **Send at (hour, 7 to 20)**: default 9am, the business's local time. **Messages are never sent between 9pm
  and 7am.**
- **Most reminders per invoice**: default 4.
- **Before a reminder goes out**: by default each reminder **waits for approval** (**Waiting for your
  approval**). It can be set to send by itself.
- **Pause reminders**: stops all new messages until resumed. Nothing is lost.
- Only clients with a phone number and WhatsApp opt-in get them. When switched on, invoices more than 14 days
  overdue aren't picked up, so old debt isn't suddenly chased.
- **Client replies**: **STOP** ends messages to that client. "I've paid", a promised date more than 30 days
  away, or anything unclear stops the reminders for that invoice and puts it under **Needs your attention**.
  A promise to pay on a date pauses the reminders; if the date passes unpaid, they start again.

## Cancel, delete, write off (Admin)

- **Cancel**: only if nothing has been paid ("Cannot cancel an invoice that has received payment").
- **Delete**: drafts only, with nothing paid.
- **Write off balance**: for a Sent invoice where some was paid and the rest won't be. Leave the amount blank
  to write off the whole balance, and give a **Reason**. If nothing was ever paid, cancel instead. A
  write-off can be undone, which puts the balance back. While a write-off stands, the invoice's payments
  can't be changed.

## Troubleshooting

**"Only draft invoices can be edited"**
Sent invoices are locked. Cancel and duplicate it (if nothing has been paid), or record the difference.

**The client paid online but the invoice still shows unpaid**
Paystack payments are re-checked when the invoice is opened. If it's still unpaid, **escalate** with the
Paystack reference.

**Automatic reminders aren't going out**
1. Are reminders paused, or waiting for approval?
2. Does the client have a phone number and WhatsApp opt-in?
3. Is it after 9pm or before 7am?
4. Was the invoice more than 14 days overdue when reminders were switched on?
5. Did the client reply (see **Needs your attention**) or send STOP?

**Can't create more invoices**
The plan's monthly limit was reached.

## Internal notes (not for customers)

- **Any signed-in role** can create, edit, send and duplicate invoices and create, edit and delete clients on
  the API. This is a parked permission finding (`PLAN.md`); don't tell customers it's restricted.
- Plan limits: `api/src/common/plan-limits.ts`. Its `restrictedPages` isn't enforced anywhere.
- Reminders: `api/src/modules/invoice-collections/` (schedule defaults, quiet hours, reply classifier
  `classifyReply`, `ENROLL_LOOKBACK_DAYS` 14, `MAX_PROMISE_DAYS` 30). Policy defaults: mode APPROVE, send hour
  9, max 4 messages.
- Write-offs: `api/src/modules/invoices/invoice-write-off.service.ts`.
</article>

<article path="articles/kitchen-boards.md">
---
sources:
  - client/src/pages/kitchen/**
  - api/src/modules/orders/orders.service.ts
  - api/src/modules/orders/orders.controller.ts
---

# Kitchen and Drinks boards

Status: live, restaurant mode only. Verified against code; not yet clicked through in the app.

## What it does

The **Kitchen** and **Drinks** boards are screens for the kitchen and bar, usually on a tablet. They show a
ticket for every open order with the items that station has to make, and let staff move each item along:

**Pending → On It → Pass → Served**

They work alongside printed dockets (see `printing.md`), not instead of them.

## Who can open them

Pass, Runner, Kitchen, Supervisor, Manager, Admin and Super Admin. **Waiters and Cashiers can't open the
boards** (waiters can still mark items on the order screen).

## Which items go where

- An item goes to the **Drinks** board if any of its menu categories has Type **Drink**.
- **Everything else goes to Kitchen**, including items with no category.

Set the Type under **Categories** (see `menu-and-categories.md`). This is separate from which printer an item
prints at.

## Using the board

1. New tickets appear at the top. The board refreshes every 5 seconds.
2. Tap **On It** to start an item. The first time, it asks **"Who's making this?"**: pick the cook or
   bartender. Only staff with the **Kitchen** role are listed. Tap the name later to **Reassign**.
3. Tap **Pass** when it's ready to go out, and **Served** when it reaches the table.
4. **Served is final**; the item can't be moved back.

A ticket that a waiter changed after sending (added, edited or removed items) is marked **Updated** and moves
back to the top.

### Timers

Each ticket has one countdown, using the **longest prep time** of its items (set on the menu item), counted
from when the order was placed. Items added later don't restart it. It turns amber in the last 3 minutes and
red when it's late. A ticket where no item has a prep time shows **No timer set**. When every item is
served, the timer stops.

### Sound

The board can chime when a new order arrives. Browsers only allow sound after someone taps the screen, so
after the tablet reloads, tap the prompt to turn sound on. **Sound on / Sound off** mutes it for that board.

## When a ticket leaves the board

A ticket stays while its order is open, in the kitchen or ready. It leaves when the order is **marked ready
for payment, paid (fully or in part), voided or merged**, even if items weren't marked Served.

## Why Served matters

Marking an item **Served** is what deducts its **recipe stock** (see `menu-and-categories.md`). If the
kitchen never taps Served, recipe stock never goes down. Served also stops the ticket's timer and is used
in staff reports.

## Troubleshooting

**"No kitchen staff found. Add the Kitchen role to a staff member in Settings → Users."**
Nobody has the Kitchen role, so items can't be started. Give the cooks and bartenders the Kitchen role on
the Users page.

**An item is on the wrong board**
Check the Type of its categories (Drink or not).

**An order disappeared from the board before it was made**
The order was marked ready for payment, paid or voided. Check the order on the Orders page.

**No sound for new orders**
Tap **Enable sound** after every reload; check Sound isn't off and the tablet volume is up.

**A waiter or cashier can't see the board**
That's intended. Give them a kitchen-track role (Pass, Runner or Kitchen) if they need it.

**Stock for dishes isn't going down**
Items aren't being marked Served.

## Limits

- Only two boards: Kitchen and Drinks. Board placement can't be set per item, and there are no extra
  stations (grill, pastry) on screen. Printers can still split dockets by category.
- The board shows up to 100 active orders.

## Internal notes (not for customers)

- `client/src/pages/kitchen/StationTicketsPage.tsx`: `itemStation` (DRINK kind), active statuses
  `OPEN, IN_KITCHEN, READY`, 5 s polling, 100-order limit, assignment modal (`ASSIGNABLE_ROLES`, Kitchen
  only), urgent threshold 3 min.
- Route gate in `client/src/App.tsx` (Pass, Runner, Kitchen, Supervisor and up). The item-status API has no
  role check.
- Recipe deduction on Served: `OrdersService.updateItemStatus`.
</article>

<article path="articles/leaderboard-and-phone-collection.md">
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
</article>

<article path="articles/loyalty.md">
---
sources:
  - api/src/modules/loyalty/**
  - client/src/pages/settings/LoyaltyPage.tsx
  - client/src/pages/settings/BulkConsentCard.tsx
  - client/src/pages/pos/LoyaltyReportPage.tsx
  - client/src/components/pos/MemberPanel.tsx
  - client/src/components/pos/MessageConsentRow.tsx
---

# Loyalty programme

Status: live, **restaurant mode only** ("Loyalty is only available for restaurant organizations").
WhatsApp loyalty messages are switched on in production. Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## What it does

Guests who join become **members**. Every fully paid order adds to their **lifetime spend**, and reaching a
spend threshold earns a **reward**: a free item from a set list. Members can also get a **member discount**
on chosen items or categories. Members who agreed to messages get a WhatsApp **welcome** and a message when
they earn a reward.

## Who can do what

| Action | Who |
|---|---|
| Enrol a member, redeem a reward, apply a member discount | Waiter and up (stacking with another discount: Supervisor and up) |
| Set up rewards, discounts and expiry; switch loyalty on | Admin and Super Admin (Settings → Loyalty) |
| Loyalty reports and the welcome queue | Manager and up (**Loyalty** in the menu, shown once loyalty is on) |

## Setting up (Settings → Loyalty)

**Rewards**, each with:

- **Reward name**
- **Earned for every (₦ of lifetime spend)**: the threshold, for example every ₦100,000
- earned **again** at each multiple (2×, 3×…) or **only once**
- the menu items the guest can choose from
- **Most per order** (blank = no limit)
- **Cost of the free item to you (₦)**, for the reward-cost report

**Rewards expire after (days)**: default 90.

**Member discounts**: a **Discount name**, **Percentage off (%)**, and the **individual items** and/or
**whole categories** it applies to. Each needs at least one item or category.

**Switching on** needs at least one reward ("Add at least one reward before switching loyalty on").
**Spend only counts from the moment loyalty is first switched on**; earlier orders are never credited.

## Enrolling a member

From the order or the customer's page, staff enrol the guest with their **name** and **phone number**, and
must confirm **the customer agrees to receive loyalty offers and rewards**. Without that confirmation:
"Confirm the customer agrees to receive loyalty offers and rewards".

## How spend and rewards work

- An order counts when it's **fully paid** with a member attached.
- Spend = the order's items after discounts, **before service charge and VAT**. Free reward items add
  nothing.
- Only orders paid **after the guest enrolled** count.
- When lifetime spend passes a threshold, the reward appears on the member and expires after the set number
  of days.
- If a member is added to an order after it's paid (for example with "Add the customer after a card or
  transfer payment"), the spend is credited then.
- Moving the order to another customer takes the spend back; unused rewards it earned are cancelled.

Crediting never blocks a payment. If it fails, it's retried within the hour.

## Redeeming a reward

On the order, with the member attached: choose the reward and one of its items. The item is added free,
quantity 1, and a docket prints. Errors:

| Message | Meaning |
|---|---|
| "Attach the loyalty member to the order first" | No member on the order |
| "That reward belongs to a different customer" | Wrong member attached |
| "That reward is no longer available" / "That reward was just used" | Already used or expired |
| "That item is not one this reward can be used for" | Pick from the reward's items |

Voiding the order gives the reward back.

## Member discount

On the order, with a member attached: apply the member discount. Each item gets the best rate it qualifies
for (by the item itself or any of its categories); two discounts never stack on the same item. Errors:
"This customer is not a loyalty member", "None of the items on this order qualify for a member discount".
Adding it on top of a manual discount needs a supervisor. Applying a manual discount afterwards replaces
it.

## WhatsApp messages

Two messages, sent only to members with **message consent** and a valid phone number:

- **Welcome**, when they join. It describes the rewards, and is **only sent when exactly two rewards are
  active** (the approved message wording names two). Otherwise it's skipped.
- **Reward earned**, with the reward and its expiry date.

A member who replies **STOP** is never messaged again, even by a later bulk confirmation. Owners can confirm
consent for many customers at once (and undo that batch).

The **Welcome queue** (under Loyalty, Manager and up) lists members whose welcome failed, with retry or
resolve. Common reasons: "No message consent recorded", "No valid phone number", "The welcome message
template needs exactly two active rewards".

## Reports (Loyalty in the menu)

Summary, how many guests are members, reward costs, a members list (CSV), and each member's history.

## Troubleshooting

**A member's spend didn't go up**
1. Was the order fully paid? Part-paid orders don't count yet.
2. Was the member attached to the order, and enrolled before it was paid?
3. Was it paid before loyalty was switched on?
4. Service charge and VAT don't count.

**A member didn't get a reward they expected**
Check their lifetime spend against the threshold, whether the reward is once-only and already earned, or
whether it expired.

**Members aren't getting WhatsApp messages**
1. Did staff record consent at enrolment?
2. Is the phone number valid?
3. For the welcome: are exactly two rewards active?
4. Did the member reply STOP?
Check the Welcome queue for the reason.

**Loyalty isn't in the menu**
It shows only after loyalty is switched on, and only for Manager and up. Retail shops don't have loyalty.

## Internal notes (not for customers)

- Earning: `api/src/modules/loyalty/loyalty.earn.ts` (`creditOrder`: CLOSED_PAID, member, after
  `loyaltyStartAt` and `enrolledAt` unless forced; spend = subtotal − discount). Hourly catch-up in
  `loyalty.cron.ts`.
- Messages: `loyalty.sender.ts` (skip reasons), templates `loyalty_welcome_v1`,
  `loyalty_reward_earned_v1`; gated by `WHATSAPP_LOYALTY_ENABLED` (on in prod); test orgs never send.
- Discount maths: `loyalty.discount.ts`. Redemption: `OrdersService.redeemReward`.
</article>

<article path="articles/menu-and-categories.md">
---
sources:
  - api/src/modules/menu/**
  - client/src/pages/pos/MenuManagementPage.tsx
  - client/src/pages/pos/MenuCategoriesPage.tsx
  - client/src/pages/pos/MenuItemDetailPage.tsx
  - client/src/pages/settings/CategoriesPage.tsx
---

# Menu and categories

Status: live, restaurant mode only (retail shops sell products from Inventory; see `inventory.md`).
Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## What it does

The **Menu** is everything a restaurant sells: each item has a name, price, optional description, prep
time and one or more **categories**. Categories group the menu on the Sell screen, and they also decide:

- which **printer** an item's docket goes to (set per printer; see `printing.md`)
- whether an item shows on the **Kitchen** or the **Drinks** board (the category's **Type**)
- food vs drink figures in reports and customers' year in review

## Who can do what

| Action | Who |
|---|---|
| Add a menu item or category, import a CSV | Cashier and up |
| Edit prices or details, delete items or categories, edit recipes | Manager and up |

## Categories (Categories in the menu)

Each category has a name, a **sort order** (its position on the Sell screen) and a **Type**: Food, Drink or
Other.

**The Type decides the board.** An item shows on the **Drinks** board only if at least one of its
categories has Type **Drink**. Everything else goes to the **Kitchen** board. This is separate from printer
routing: an item can print at the bar printer and still appear on the Kitchen board if its category isn't
marked Drink.

**Online ordering.** Which categories guests can order from is set in Settings → Online ordering (**Online
menu**), not here. See `online-ordering.md`.

**Deleting a category hides it; it isn't erased.** It disappears from the category list and the Sell
screen's category tabs, and its tag no longer shows on items. But:

- items keep it, and still appear under "All" on the Sell screen
- printers that route it keep printing those items
- **its name can't be used again**: creating a category with the same name says "A menu category with this
  name already exists", even though it isn't visible. Use a slightly different name.

## Menu items (Menu in the menu)

- **Add** an item with name, price, categories, description and prep time (minutes). Names must be unique:
  "A menu item with this name already exists".
- The description is optional. An item without one can be edited and saved with the description left empty.
- An item can be in several categories (for example "Starters" and "Mains").
- **Available / unavailable**: an unavailable item disappears from the Sell screen, and anyone trying to
  add it gets "(item) is currently unavailable". Use this for something that's run out today instead of
  deleting it.
- **Prep time** drives the countdown on the kitchen boards. Items without one aren't timed.
- **Takeout pack**: for online orders, a pack item (for example "Takeout Mid Pack") can be added
  automatically for each portion of a dish.
- **Deleting an item** removes it for good. Past orders and receipts keep its name and price.

### Item detail page

Opening an item shows how it's selling (times ordered, revenue, last ordered, recent orders) and its price
history. If a **recipe** is set, it also shows plate cost, gross profit and margin.

### Recipes

**Edit Recipe** links the item to stock items from Inventory (Pro), with how much of each is used per
portion. The plate cost is worked out from the stock prices.

**Recipe stock is deducted when the item is marked Served** on the kitchen board or the order, not when
the bill is paid. If the kitchen never marks items Served, recipe stock never goes down. Stock stops at
zero rather than blocking service.

(An older menu item linked directly to one stock item, without a recipe, is deducted when the bill is fully
paid instead. No screen sets that link.)
Quantities are in the stock item's own unit; there's no conversion between units.

## Importing a menu from a spreadsheet

**Menu** → **Import CSV**. Columns: **Name** (required), **Description**, **Price** (required),
**Categories**.

- Prices can be written as "1,200.00" or "₦1,200".
- Several categories go in one cell separated by `;` or `/` (for example `Starters;Mains`).
- Categories that don't exist yet are created.
- Import only adds items. It doesn't update existing ones; a row whose name already exists fails.
- A sample file can be downloaded from the import window.

## Troubleshooting

**An item isn't on the Sell screen**
1. Is it marked unavailable?
2. Is the Sell screen filtered to a category the item isn't in? Check "All".
3. Was it deleted?

**An item is on the wrong board (Kitchen instead of Drinks, or the other way round)**
Check the Type of the item's categories under **Categories**. Any category with Type Drink sends it to
Drinks.

**Can't create a category: "already exists", but it isn't in the list**
A category with that name was deleted earlier. Use a different name.

**An item printed at the wrong printer**
Printer routing is set per printer, not here. See `printing.md`.

**A red box says "N menu items don't print anywhere"**
Those items' categories aren't selected on any kitchen or bar printer, so orders for them print nowhere.
It usually follows creating a new category. Fix it in Settings → Printers → **Manage routing** (the box
has a **Fix in Printers** link). See `printing.md`.

**Can't change a price**
Editing needs Manager and up. Cashiers can only add new items.

**Import failed on some rows**
Missing name or price, a price that isn't a number, or a name that's already on the menu.

## Internal notes (not for customers)

- `api/src/modules/menu/menu.service.ts`: category delete sets `isActive: false`
  (`removeCategory`); item delete is a hard delete (`removeItem`); `findAllCategories` filters
  `isActive: true`; `createCategory` checks the unique name including inactive rows.
- Board split: `client/src/pages/kitchen/StationTicketsPage.tsx` `itemStation` (any category with kind
  `DRINK`).
- Stock: recipe items deduct in `OrdersService.updateItemStatus` on the first move to `SERVED`
  (`InventoryService.deductRecipeForOrderItem`); directly linked items and retail sales deduct at final
  payment (`deductForOrder`).
- CSV import runs in the browser, one API call per row: `client/src/pages/pos/MenuManagementPage.tsx`.
- Inactive categories keep their `MenuCategoryPrinter` rows, and routing in `printing.service.ts` doesn't
  look at `isActive`.
</article>

<article path="articles/moniepoint-and-transfers.md">
---
sources:
  - api/src/modules/moniepoint/**
  - client/src/pages/settings/MissedNotificationsCard.tsx
  - client/src/pages/settings/MoniepointPage.tsx
  - client/src/pages/pos/UnreconciledTransfersPage.tsx
  - client/src/pages/pos/PosPaymentsPage.tsx
  - client/src/pages/pos/OrderDetailPage.tsx
  - api/src/common/payment-tolerance.ts
---

# Moniepoint POS and unreconciled payments

Status: live. Verified against code and `docs/moniepoint-onboarding.md`; screens checked on the demo businesses
(12 Dec 2026). Money topic: the agent explains and checks, and escalates anything about missing or wrong money.

## What it does

A business with a **Moniepoint** account can connect it to Tarione. When a card is paid on the business's
Moniepoint terminal, or a transfer lands in its Moniepoint account, Moniepoint tells Tarione, and Tarione
**closes the matching open order by itself**. Nobody picks the order on the terminal.

A transaction is recorded once, even if Moniepoint reports it more than once.

Payments Tarione can't match confidently go to **Unreconciled Transfers** for a person to sort out.

## Who can do what

- Connect or disconnect Moniepoint: **Admin and Super Admin** (Settings → Moniepoint POS).
- Sort out unreconciled payments, and see the POS payments list: **Cashier and up**.

## Connecting (Settings → Moniepoint POS)

1. In the **Moniepoint** app, create an **API key** under Settings → POS Terminal Configuration →
   Activate ERP Integration → **POS APPS Developer → API Keys → Create New API Key**. It starts with
   `mptp_`.
   - **Not** the "API Key" on the **POS app developer → Select your Integration** screen. That one looks
     similar but Moniepoint rejects it ("Invalid key provided").
2. In Tarione, enter the client ID and the `mptp_` API key, then **Find My Business**.
3. Pick the business whose terminals and account the restaurant uses, then **Connect Business**. One
   Moniepoint business can only be connected to one Tarione business.
4. **Subscribe** the webhook (this tells Moniepoint where to send payment confirmations).
5. Save the **Webhook secret**. Tarione support gets it from Moniepoint; ask support if it isn't set.

The page shows each step as done once complete. Changing the business needs the webhook subscribed again.

## How a payment finds its order

When a payment arrives, Tarione looks at every open or partly paid order and checks how much each still
owes:

- **Exactly one** order owes the payment amount (within **₦50**): the payment is recorded on it as
  **MONIEPOINT_POS** (card) or **MONIEPOINT_TRANSFER**, marked as automatic. If it covers the bill, the
  order closes and the table goes to Needs Cleaning, as with any payment. A payment up to **₦50 short** of
  the bill also closes it: the shortfall is written off and noted on the payment, so nobody has to add the
  last few naira by hand. More than ₦50 short is a part payment and the rest stays owing.
- **No** order owes that amount, or **more than one** does: nothing is closed. The payment goes to
  **Unreconciled Transfers** with the reason ("No matching order", or "Ambiguous — multiple matching
  orders" and which ones).

**Already closed by hand.** Sometimes a cashier closes the order by hand (under the business's own payment
type, such as a "Moniepoint transfer" type) as soon as the guest shows the transfer, and Moniepoint's
confirmation arrives a few minutes later. When no open order owes the amount, Tarione looks for a payment
recorded by hand for the same amount (within ₦1) in the last **15 minutes**. If there is **exactly one**,
the Moniepoint payment is linked to it: nothing is added to the order, the hand payment keeps its amount,
and the Moniepoint payment does not appear in Unreconciled Transfers. If there are none, or more than one, it
goes to Unreconciled Transfers as before.

**Moniepoint decides how the money came in.** If the cashier's payment type disagrees with what Moniepoint
reports, the payment is changed to **Moniepoint Transfer** or **Moniepoint Pos** when the two are linked
(either way round). That covers **Cash** for a transfer or a card, a card type for a transfer, and a transfer
type for a card. A type that already agrees stays as the business named it, for example "Moniepoint transfer"
for a transfer. A type Tarione can't read as cash, card or transfer stays as it was, and so does a
complimentary type. The point is the cash count: a transfer recorded as cash makes the till look short at the
end of the shift. On the **POS Payments** list the changed payment shows **was Cash** (or whatever the cashier
picked) next to its type. The cashier's choice is kept, and the Unreconciled Transfers row says it was changed.

The same works the other way round. If Moniepoint's confirmation arrives first and no open order owes the
amount yet, it waits in Unreconciled Transfers as "No matching order". If a cashier then closes an order by
hand for the same amount (within ₦1) within **15 minutes**, and exactly one such payment is waiting, Tarione
links the two on its own: the transfer moves to Resolved against that order, and nothing is added to the
order. Payments waiting as "Ambiguous" are never linked this way, because a person is meant to pick the order.

Either way, you can tell on the **POS Payments** list: a payment recorded by hand that has been matched to its
Moniepoint payment shows a **Moniepoint matched** label next to its type, and the Moniepoint reference in the
Reference column. Payments Tarione recorded by itself show **auto** instead.

Matching is **by amount only**. If two tables owe the same amount, Tarione won't guess. If only one order
happens to owe that amount but the payment was really for something else, it can be matched to the wrong
order.

### Tips for fewer unmatched payments

- Have the guest pay the **exact** bill amount. Tips or rounding up by more than ₦50 won't match.
- If you close an order by hand before the payment shows, record the exact amount the guest sent. Tarione
  can then link Moniepoint's confirmation to it when it arrives (within 15 minutes).
- If the Moniepoint payment shows in Unreconciled Transfers first, you can still close the order by hand
  with the exact amount within 15 minutes: Tarione links it for you.
- For split bills, use **Split to New Bill** so each guest's bill owes exactly what they pay.
- Avoid having several open bills for the same amount at the same moment, where possible.

## Using a waiting payment at Close & Pay

When a cashier opens **Close & Pay** on an order, Tarione shows any unmatched Moniepoint payment from the
last **12 hours** within **₦50** of the amount being paid, with **Use this payment**. This is the quickest
fix when two tables owed the same amount, or the order was still being changed when the money arrived. It
does exactly what **Apply to Order** does below. Use it rather than recording the payment again by hand
under another payment type: doing that leaves the Moniepoint payment sitting in Unreconciled Transfers and
the money looks unmatched.

Close & Pay no longer has a payment type selected when it opens (it used to start on Cash). The cashier taps how
the customer paid before the confirm button works, so a card or transfer is less often recorded as cash by
an untouched default.

## Sorting out unmatched payments (Unreconciled Transfers)

Each payment shows amount, time, why it didn't match, and for transfers the sender's name, bank and
narration where Moniepoint sent them. Choose:

- **Apply to Order**: record it on the order it was for. Works like a normal payment: a part payment
  leaves the rest owing.
- **Wallet Top-up**: put it on a customer's wallet (a deposit, or paying off credit).
- **Other / Ignore**: it doesn't belong to any order in Tarione (for example a supplier refund). A note
  can be added.

Each payment can only be resolved once. If two people apply the same payment at the same moment, only the
first succeeds; the other sees "This payment has just been applied by someone else".

**Apply to Order** follows the same ₦50 rule as automatic matching: a payment up to ₦50 short of what the
order owes closes it.

## Adding the customer after an automatic close

With **Add the customer after a card or transfer payment** switched on (Settings → Organization), the waiter
has **5 minutes** after Moniepoint closes an order to attach the customer, with no reason or supervisor
PIN, and sees a reminder. Useful for loyalty.

## Adding transfer payers as customers

Off unless switched on: **Add transfer payers as customers** (Settings → Organization).

- The **first time** an account pays for an order by Moniepoint transfer, Tarione adds a customer under the
  sender's name and tags them **Auto from transfer**. Later payments from the same account go to that
  customer. "The same account" means the same sender name, last four digits of the account and bank.
- Their transfer-paid orders that had no customer, including earlier ones, are attached to them once paid in
  full. An order that already has a customer is never changed.
- Until they have a **phone number**, they show on the Customers page but not in the customer lists used at
  the till or in Unreconciled Transfers. Adding a phone number makes them a normal customer; the tag stays.
- If staff had already put a customer on the order when the payment arrived, no record is added.
- **Already saved under another record?** A **Supervisor and up** opens the tagged customer and taps **Link to
  existing customer**. Their orders move to the customer chosen, later transfers from that account go there
  too, and the tagged record is removed. It can't be undone, and only works while the tagged record has no
  phone number, loyalty membership or wallet history.
- The name is the **payer's**, which may be a friend, a relative or a company rather than the guest.
- Only payments received from the time this feature arrived count. Card payments don't say who paid.
- If a waiter attaches someone within the 5-minute window after an automatic close (see above), they can
  replace an auto-added customer who has no phone number.
- Deleting an auto-added customer stops that account being added again.

## Checking for missed notifications

**Settings → Moniepoint POS → Missed notifications** (Admin and Super Admin). Pick up to 8 days and tap
**Check missed notifications**. It reads Moniepoint's own log of what it sent and lists the payments that never
reached Tarione, with what the log shows for each: no notification, failed, not sent yet, delivered but not
recorded, or couldn't tell. It only looks: nothing is recorded or changed.

To check every payment on the statement, upload it on **Daily Reconciliation** first. Without a statement it can
only list what is in Moniepoint's log and missing from Tarione. **Escalate** (money) anything listed.

## Troubleshooting

**"I can't find the Auto from transfer customer in the till's customer search"**
That's expected until they have a phone number. Find them on the **Customers** page, or open them from their
order.

**"A transfer came in but no customer was added"**
Check that **Add transfer payers as customers** was on **before** the payment arrived; switching it on doesn't
go back over earlier ones. Also no record is added if the payment was by card, is still in Unreconciled
Transfers, or the order already had a customer. A record that was deleted isn't added again.

**"The customer was added but the order doesn't show them"**
An order is only attached once it's paid in full. A part payment can add the customer while the order is still
owing; it's attached when they next pay by transfer.

**"The same person shows twice"**
Each bank account is treated as a different payer, as is a name the bank writes differently. Add a phone
number to one record, then open the other and **Link to existing customer** (Supervisor and up).

**Orders are closing by themselves**
Tarione has no timer that closes orders. A payment closes them, so find the order on the **Payments** page (Cashier and up):
1. It shows **auto**: Tarione recorded the payment. If its type is Moniepoint, a card or transfer payment
   arrived and that was the only open order owing the amount (within ₦50). This is how the connection is meant
   to work. If the type is Paystack, the guest paid the order through Paystack.
2. It doesn't show auto: a staff member took the payment. **Recorded By** shows who.
3. The order says **Closed / Unpaid**: it isn't finished. Someone pressed **Mark Ready for Payment**, or part
   of the bill was paid. The cashier can still use **Close & Pay**.
4. If a payment closed the wrong order, see "A payment went to the wrong order".

Don't assume it's Moniepoint: a business that isn't connected has no payments closing orders this way.

**A card payment or transfer didn't close the order**
1. Open **Close & Pay** on the order: a payment waiting from the last 12 hours shows there. Otherwise look
   in **Unreconciled Transfers**. If it's there, the reason says why; apply it to the order.
2. Did the guest pay a different amount from the bill (more than ₦50 off)?
3. Was more than one open bill for the same amount?
4. Not in Unreconciled Transfers either: Tarione never heard about it. **Escalate.** Support checks the
   Moniepoint subscription.

**Transfers never arrive, but card payments do**
Every transfer Tarione has received so far was one Moniepoint labels **POS TRANSFER**. On at least one
account, a credit labelled plain **TRANSFER** never reached Tarione, even with every notification type
switched on. Why Moniepoint labels some transfers one way and some the other isn't known; it has been raised
with Moniepoint. In the Moniepoint app, the transaction's details show which type it was. Ask the customer
for that type, record the payment by hand at Close & Pay, and **escalate** so it can be checked and added to
what we know.

**Moniepoint says "Invalid key provided" when connecting**
The wrong API key was used. Use the `mptp_` key from POS APPS Developer → API Keys.

**"(business) is already connected to another Tarione organization."**
Each Moniepoint business can be connected to only one Tarione business. **Escalate** if that's wrong.

**A payment went to the wrong order**
**Escalate** (money). The payment has to be moved by hand; there's no undo button.

## Limits

- Matching uses only the amount, not the sender's name or narration.
- Some bank transfers (ones Moniepoint labels plain TRANSFER) have not been picked up; the cause is unknown.
- No undo for an automatic match.

## Internal notes (not for customers)

- `moniepoint/missed-notifications.service.ts`: GETs only (`/v1/webhook-subscriptions` with the
  `MP-POS-BUSINESS-ID` header, `/v1/webhook-subscription-events`) with the stored key. Their spec doesn't
  describe an event, so reference and status are searched for; "no notification" is only claimed when the log
  was readable and read in full. Limit `MAX_DAYS` = 8. Not yet run against a real log.

- `moniepoint/moniepoint-senders.ts`: every successful delivery with a transaction reference is saved in
  `moniepoint_senders` (name, masked account, bank), whether or not the setting is on. The customer is made
  only when the setting is on (`Organization.createCustomersFromTransfers`), from payments tied to an order
  (one is enough), after a webhook or Apply to Order. A payment linked to a hand close by
  `linkHandPaymentToWaitingTransfer` doesn't trigger it until that sender's next payment.
  `Customer.autoAddedAt` marks them; `GET /customers` hides those without a phone unless
  `includeUnconfirmed=true`. Nothing links to an existing customer automatically; `POST /customers/:id/link` (`CUSTOMER_LINK`,
  Supervisor and up, `CustomersService.linkToCustomer`) does it by hand.

- `api/src/modules/moniepoint/moniepoint.service.ts`: `AMOUNT_MATCH_TOLERANCE_KOBO` = ₦50, candidates are
  orders in `PAYABLE_STATUSES` (open, in kitchen, ready, closed unpaid) by outstanding balance;
  `closeOrderForAutoMatch` accumulates `amountPaid` and uses `resolvePayment` with
  `MONIEPOINT_WRITEOFF_TOLERANCE` (₦50; cash/card at the till keep `PAYMENT_WRITEOFF_TOLERANCE`, ₦1). Same
  path for auto-matches and Apply to Order / Use this payment.
- Close & Pay suggestions: `GET /moniepoint-unreconciled-transfers/suggestions?orderId=&amount=`
  (`UNRECONCILED_TRANSFERS`), `suggestUnreconciledTransfersForOrder`: PENDING_REVIEW rows from the last
  `SUGGESTION_WINDOW_MS` (12 h) within ₦50 of the amount, capped at the outstanding balance + ₦50, closest
  first, at most 5. Applying claims the row first (`updateMany` on status) so the same payment can't be
  applied twice; the claim is handed back if recording the payment fails.
- Late webhook after a hand close: `linkToHandRecordedPayment`, only when no open order matched. Candidates:
  non-auto payments on an order, `moniepointReference` null, method not MONIEPOINT_*/PAYSTACK/WALLET/
  NO_CHARGE, amount within ₦1, created in the last `LATE_WEBHOOK_LINK_WINDOW_MS` (15 min). Exactly one →
  claims it by setting its `moniepointReference` (atomic) and writes a RESOLVED/ORDER queue row with
  `resolvedById` null and a note. Any type counts, including Cash: a cash payment for the exact amount in
  the same 15 minutes could be linked by mistake, and since Dec 2026 that also changes its method (below).
- Method override (`moniepointMethodToCorrectTo` in `hand-payment-link.ts`, used by both link directions): a
  hand payment whose type classifies (`classifyPaymentMethod`) as cash, or as card/transfer but not the kind
  Moniepoint reported, becomes `MONIEPOINT_POS` (CARD source) or `MONIEPOINT_TRANSFER`, with the cashier's
  type saved in `Payment.originalPaymentMethod`. No change for an agreeing type, an `other` (unreadable)
  name, or a `PaymentType.isComplimentary` type. No undo screen yet: the original is in the column, so a
  wrong link can be put back by a developer. Decided with the owner 19 Dec 2026: Moniepoint is the record of
  how the money arrived; the risk accepted is a coincidental same-amount cash sale being relabelled.
  Why 15 min: one restaurant, 22 Nov – 13 Dec 2026, 373 hand-recorded Moniepoint payments: 20 webhooks came
  within 10 min of the hand close (14 within 5), none at 10–30 min, later same-amount payments at chance
  rate (same search three days earlier).
- Hand close after the webhook (the other order of events): `linkHandPaymentToWaitingTransfer` in
  `moniepoint/hand-payment-link.ts`, called inside the `closeWithPayment` transaction for any method except
  WALLET and the MONIEPOINT_*/PAYSTACK/NO_CHARGE ones. It looks for queue rows with status PENDING_REVIEW,
  `matchReason` exactly "No matching order", amount within ₦1, created in the last 15 minutes (same
  `LATE_WEBHOOK_LINK_WINDOW_MS`). Exactly one → claims it (`updateMany` on status), marks it RESOLVED/ORDER
  against the order, and stamps its reference on the new payment. Same caveat: any type counts, including
  Cash. Found 14–15 Dec 2026: 4 of the first 14 days' unmatched transfers had the hand payment recorded
  30 seconds to 28 minutes after the webhook, which the first fix could not see.
- Why this exists (Dec 2026 look at one busy restaurant's data): about 1 in 9 Moniepoint payments were
  being recorded by hand under a custom "Moniepoint transfer" type. Reasons: ambiguous matches staff closed
  by hand instead of applying, the webhook arriving a minute after staff closed the order, and small
  shortfalls (₦2.50, ₦30) topped up by hand. Most of the rest had no webhook at all (see the POS TRANSFER
  note below).
- Success is APPROVED, SUCCESSFUL, responseCode 00, or COMPLETED + 20000 + APPROVED (the shape of
  Moniepoint's sample transfer; the last was being discarded until 16 Dec 2026). One transactionReference is
  processed once per business (`reconcileOnce`); a delivery with no reference isn't de-duplicated.
- Webhook signature is checked and logged but **not enforced** (`TODO(security)` in the controller).
- Full onboarding and webhook troubleshooting with curl: `docs/moniepoint-onboarding.md` (parts of its
  route-gating notes are older than the permission ladder: the pages are Cashier and up now).
- Attach window: `AUTO_CLOSE_ATTACH_WINDOW_MS` (5 min) in `orders.service.ts`.
- The POS TRANSFER / TRANSFER pattern is an observation, not code: seen on one account on 2026-10-30, all 12
  event types subscribed (`docs/moniepoint-onboarding.md`, Troubleshooting). Cause unknown; question open
  with Moniepoint support. Don't present it to customers as a fixed rule.
</article>

<article path="articles/offline-mode.md">
---
sources:
  - client/src/lib/offlineOrderQueue.ts
  - client/src/hooks/useOfflineQueue.ts
  - client/src/components/pos/OfflineQueueBanner.tsx
  - client/src/api/orders.ts
---

# Offline mode (selling when the internet drops)

Status: live, POS businesses. Verified against code; not yet tested with the internet off.

## What it does

If the connection drops while the till is open, staff can keep **taking orders, adding items and taking
payment**. These are saved on the device and **sent automatically** when the connection comes back. A
banner shows how many are waiting.

## What works offline

| Works offline | Message |
|---|---|
| Open a new order | "No connection — order saved and will sync automatically" |
| Add items to an order | "No connection — items queued and will sync automatically" |
| Close and pay (cash, transfer, card, other) | "No connection — close queued and will sync automatically" / "payment queued" |
| Retail sale | "No connection — sale queued and will sync automatically" |

## What needs a connection

- **Paystack** checkout: "This order hasn't synced yet — Paystack checkout needs a connection first".
- **Customer Wallet** payments: the balance has to be checked at the moment of sale.
- **Held sales** (shops): holding and recalling.
- **Kitchen board** status changes (On it, Ready, Served).
- Everything else: settings, reports, customers, splitting and merging bills, voids, retail returns, loyalty.

**The app has to be already open.** Tarione doesn't keep a copy of itself on the device: reloading the page
or opening it fresh with no internet won't load it. Keep the till open when the connection is unreliable.

## Syncing

- Saved actions are sent in the order they were made, as soon as the device is back online and every 30
  seconds after that.
- Each is sent with its own ID, so retries never add items twice, create a duplicate order or take a
  double payment. This includes a request that reached Tarione but whose reply was lost on a weak
  connection.
- The banner shows "(n) actions waiting to sync — will send automatically once…".
- If the server rejects one (for example the item was removed from the menu, or the order was already closed
  on another device), the banner shows "(action) (table · total · when it was saved) failed to sync: (reason)"
  with **Retry** and **Discard**. For an order that never reached the server it shows the number of items
  instead of the total. The banner shows on every screen, so check which table it names; it may not be the one
  that is open.
  Discarding a failed new order also discards the items and payment that depended on it.

Kitchen dockets for an order taken offline print once it syncs.

## Troubleshooting

**Orders taken offline aren't showing on other devices**
They show once this device is back online and has synced. Check the banner on the device that took them.

**"(action) failed to sync"**
Read the reason. Retry if it was temporary; otherwise discard and redo it online. **Escalate** if money was
taken for an order that failed to sync.

**Items showed up twice on a bill or docket**
Before version 1.15.3, a weak connection could add the same items twice. Check the order and remove the
extra line. **Escalate** if the guest has already paid for it. If it still happens after the till has
been reloaded, escalate.

**The app won't open without internet**
That's expected: it must be open before the connection drops.

**Wallet or Paystack payment won't work offline**
These need a connection. Take another payment method or wait.

## Internal notes (not for customers)

- `client/src/lib/offlineOrderQueue.ts` (IndexedDB queue: CREATE_ORDER, ADD_ITEMS, CLOSE_ORDER; flush on
  `online` and every 30 s; local ids `local:…` mapped to server ids), server idempotency `runIdempotent` in
  `orders.service.ts`.
- No service worker or persisted query cache; React Query keeps data in memory only (staleTime 5 min).
- Phone capture isn't queued offline (owner decided against it for now).
</article>

<article path="articles/online-ordering.md">
---
sources:
  - api/src/modules/online-ordering/**
  - client/src/pages/settings/OnlineOrderingPage.tsx
  - client/src/pages/pos/OnlineOrdersPage.tsx
  - client/src/components/pos/OnlineOrdersStrip.tsx
---

# Online ordering

Status: built and on production, **off for every restaurant until switched on**. Restaurant mode only.
Verified against code; screens checked on the demo businesses
(12 Dec 2026). Money topic: escalate refunds and missing
payments.

## What it does

A restaurant gets its own **ordering link**. Guests open it, pick from the menu, choose pickup or delivery,
and **pay online with Paystack** before anything reaches the kitchen. Once paid, the order appears on the
**Online orders** page for staff to accept. The guest gets WhatsApp updates.

## Who can do what

| Action | Who |
|---|---|
| Switch on and set up online ordering and delivery areas | Admin and Super Admin |
| See, accept and mark ready online orders | Cashier and up |
| **Decline** an order that isn't accepted yet | Cashier and up |
| **Cancel** an order after accepting it | Supervisor and up |
| Mark a payment as refunded | Manager and up |

## Before switching on

- **Paystack must be set up** (Settings → Paystack): "Set up Paystack first: guests pay online before the
  order reaches the kitchen." Money goes to the restaurant's Paystack account.
- Restaurant mode only ("Online ordering is for restaurants").

## Settings (Settings → Online ordering)

- **Take orders online**: the main switch. **Your ordering link** is shown here to share (Instagram, WhatsApp
  status). A tag can be added to the link to see where guests came from.
- **Offer pickup** / **Offer delivery**.
- **Delivery fee (₦)** for a single price, or **Set up delivery areas** for a price per area.
- **Orders from** / **Orders until**: opening hours, in the restaurant's timezone. A closing time earlier
  than the opening time runs past midnight.
- **Add your service charge to online orders**.
- **WhatsApp number for online orders (optional)**: who's messaged when a paid order comes in, and again if
  it isn't accepted. Empty means the owner's number(s) from Settings → Organization.

- **Online menu**: a tick for each menu category. Unticking one keeps it off the ordering link; the till
  is not affected. All categories start ticked, including new ones. Saves as soon as it is ticked.

The menu online is the restaurant's Menu: unavailable items and ₦0 items don't show. A dish in several
categories shows if at least one of them is ticked. Dishes with no category show under "Other". There is no
per-dish switch: to hide one dish, put it only in an unticked category.

## What the guest does

1. Opens the link, adds items, chooses pickup or delivery (and an area and address for delivery), enters
   name and phone, and can add a note (for example an allergy).
2. Pays with Paystack. **The guest pays a small processing fee on top**; the restaurant's order total
   doesn't include it.
3. Has **45 minutes** to pay; after that the checkout lapses.
4. Gets a status page and WhatsApp messages: confirmed, ready, out for delivery, or declined.

Messages guests may see: "Online orders are taken from (time) to (time)", "Pickup / Delivery is not
available", "Enter a delivery address", "Choose your delivery area", "(item) is currently unavailable",
"This checkout can no longer be used. Start the order again."

## What staff do (Online orders)

New paid orders appear on **Online orders** (and a strip on the POS pages).

1. **Accept**: the guest is told, and **the kitchen docket prints now**. Before acceptance the kitchen
   sees nothing.
2. **Ready**: the guest is told it's ready (or out for delivery).
3. The order is then a normal order: close it at the till as usual.

**Decline** (before accepting, Cashier and up): the guest is told, and **the money is refunded
automatically** through Paystack. A reason can be added for the restaurant's records. After accepting, the
button is **Cancel order** and needs a Supervisor or above until the order is marked ready.

When a paid order comes in, the online orders WhatsApp number is messaged. If nobody accepts it within
**5 minutes**, that number gets a second alert (for up to 3 hours after payment).

## When the money doesn't match

Paystack payments are checked before an order is made. These don't start an order and appear under
**Refunds** for a manager:

- paid less than the amount due
- paid after the 45-minute window
- payment confirmed more than an hour after the guest paid

The refund is requested from Paystack automatically where possible. If Paystack refuses or it needs a
person, it's flagged. **Mark as refunded** records that the money went back.

Cancelling or voiding a paid online order also flags it for a refund, and it appears under **Refunds**.
The refund is requested from Paystack automatically within about a minute, the same way as a decline.

## Delivery areas

With areas set up, guests pick one and pay its price. See `delivery-areas.md`.

## Troubleshooting

**A guest paid but the order isn't on Online orders**
1. Check **Refunds**: the payment may have been short, late, or confirmed too late.
2. Did the guest finish paying? An unpaid checkout lapses after 45 minutes.
3. Otherwise **escalate** (money).

**The kitchen didn't get an online order**
It prints only when staff **accept** it.

**The guest didn't get WhatsApp updates**
Check the phone number on the order. A failed message doesn't undo the action; staff can phone the guest.

**The guest wants a refund**
- Not accepted yet: **Decline** (Cashier and up). The guest is told and the money is refunded automatically.
- Already accepted: **Cancel order** (Supervisor and up, until the order is marked ready). It is flagged under
  **Refunds** and requested from Paystack automatically. A Manager or above can press **Mark as refunded**
  once the money has gone back some other way.
- **Escalate** (money) if **Refunds** shows an error, the guest says the money hasn't arrived, or
  the order is past ready and can't be cancelled.

**The link says the restaurant isn't taking orders**
"This restaurant is not taking online orders": the main switch is off.

## Internal notes (not for customers)

- `api/src/modules/online-ordering/`: rules (`PAYMENT_WINDOW_MINUTES` 45, `MAX_CONFIRMATION_DELAY_MINUTES`
  60, `paymentProblem`), desk (`accept` prints dockets, `decline`, `sendPendingRefunds`, `alertUnaccepted`
  after 5 min, within 3 h), WhatsApp templates `online_order_*_v1`; the new-order one
  (`online_order_new_v1`) has to be approved in Meta before it sends.
- Owner's notes from 2026-12-07 said the Meta templates were pending approval and the refund webhook field
  names were unconfirmed; check both before promising WhatsApp updates or automatic refunds.
- Whether any restaurant has it switched on is a data question for the account lookup.
</article>

<article path="articles/orders-and-bills.md">
---
sources:
  - api/src/modules/orders/orders.service.ts
  - api/src/modules/orders/orders.controller.ts
  - api/src/modules/orders/order-charges.ts
  - api/src/modules/orders/sale-returns.service.ts
  - api/src/modules/orders/sale-return-math.ts
  - api/src/modules/orders/duplicate-orders.service.ts
  - client/src/components/pos/VoidDuplicateModal.tsx
  - client/src/components/pos/OrderReturns.tsx
  - client/src/pages/pos/OrderTakingPage.tsx
  - client/src/pages/pos/OrderDetailPage.tsx
  - client/src/pages/pos/OrdersListPage.tsx
  - api/src/common/payment-tolerance.ts
---

# Orders and bills: split, merge, move, void, discount, pay

Status: live. Restaurant mode (retail sales are in `retail-checkout.md`). Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## The life of an order

| Status | Meaning |
|---|---|
| Open / In kitchen / Ready | Being served. Items can be added. |
| Closed, unpaid | "Mark Ready for Payment" was pressed, or part of the bill has been paid. It waits for the cashier and can still be paid or voided. |
| Closed, paid | Fully paid. Can't be voided or changed, unless it was entered twice (see **Void as duplicate**). |
| Cancelled | Voided or undone. |
| Merged | Folded into another order. Not counted as a void in reports. |

## Who can do what

| Action | Who |
|---|---|
| Take orders, add items, notes, customer, waiter, order type | Waiter and up |
| Split to a new bill, merge a split bill back, move items to another order, mark ready for payment | Waiter and up |
| **Merge Another Order In** | Cashier and up |
| Void an order, apply a discount | Cashier and up; a **Cashier needs a Supervisor's or Manager's PIN** |
| Close & Pay (take payment) | Cashier and up |
| **Void as duplicate** (a paid order entered twice) | Admin only |
| Reassign a wallet payment to the right customer | Supervisor and up, or Accountant |
| Move some items of a paid wallet order to another customer (within 30 days) | Manager and up |

Waiters see **Mark Ready for Payment** where a cashier sees **Close & Pay**.

If the business has switched on **waiters keep to their own tables**, a waiter can only change their own
orders. Another waiter's table shows as locked ("This is (name)'s table. Ask (name) or a supervisor to make
changes."). Cashiers and up can work any table.

## Splitting a bill

There are two different things people call "splitting":

**1. Splitting the items into separate bills** (each guest pays for what they had)

1. Open the order and tick the items to split off.
2. If a ticked item has more than 1, a **Move** row appears under it, for example **Move − 2 + of 2**. Tap
   **−** until it shows how many go to the new bill. Left alone, all of them move.
3. Press **Split to New Bill**. The new bill opens. Each bill is paid separately.

Example: two waters, one on each bill. Tick the water, tap **−** so it reads **Move 1 of 2**, then **Split to
New Bill**.

While an item is ticked, only the **Move** buttons show under it. The − and + that change how many were
**ordered** come back when you untick it.

**Dine In on a table:** the new bill is on the same table. **Bills on (table)** at the top of the order lists
each unsettled bill with its total; tap one to switch. The table also shows how many bills it has and their
combined total.

**Takeaway, or any order with no table:** the split works the same way, but there is no list of bills at the
top and no merge-back button. The first order is still open under **Orders**; open it from there to take its
payment. To put the two back together, use **Move to Another Order** (below).

To change your mind, open one bill and tap **Merge Bill 2 back in** (the number is the other bill's), then
**Merge into this bill** in the **Merge Bills Back Together** window. Everything on the other bill moves onto
the one you're viewing and the emptied bill is closed. A bill with a payment, a discount or a delivery fee
can't be merged back until that's cleared.

**2. Splitting the payment** (one bill, paid in parts)

1. Press **Close & Pay**.
2. Under **Bill Split**, choose:
   - **Full Amount**: pay everything now.
   - **Split Evenly**: choose the number of ways; the screen shows the amount for one share.
   - **Custom Amount**: type any amount up to what's left.
3. Take the payment. The order shows "Already Paid" and how much remains, and stays waiting for the next
   payment. Repeat until it's covered.

A payment within ₦1 of the remaining balance closes the order (the small remainder is written off). For
Moniepoint payments the limit is ₦50 (see `moniepoint-and-transfers.md`). The
table is freed only when the final payment is taken (stock for items without a recipe is deducted then too;
recipe stock goes when items are marked Served). Bill Split isn't offered for Paystack
payments.

## Moving items to another order

1. Tick the items, then **Move to Another Order**.
2. Choose **New Order** (optionally on another table) or **Existing Order** (another open order).
3. If you move every item off an order, that order is cancelled.

Use this for a guest who moves tables, or items keyed on the wrong table. To split a table's bill, use
**Split to New Bill** instead.

## Merging bills

**Merge Another Order In** (Cashier and up): pick another open, unpaid order; its items move onto this
bill and the other order is closed as merged. Tables aren't changed.

Merging and moving are blocked when either order:

- has a payment recorded
- has a discount (clear it first)
- has a delivery fee (remove it, then add it to the other order)

## Removing items and voiding

- **Undo an item**: the person who added an item can reduce or remove it **within 20 seconds** with no PIN
  (the business can change or switch off this window). A cancellation docket still prints.
- After that window, reducing or removing an item needs the same approval as a void. Increasing quantity
  or editing notes never needs approval.
- An item **can't be edited once the kitchen has started on it**.
- **Undo Order**: the waiter who placed a whole order can take it back within the same window, if nothing
  is paid, the kitchen hasn't started any item, and every item is theirs. Not counted as a void.
- **Void Order** (Cashier and up, Cashier with a PIN): any order that isn't fully paid. A cancellation
  docket prints. Loyalty rewards used on it go back to the member. A voided paid online order is flagged
  for refund.
- A **fully paid order can't be voided**, except as a duplicate (below). In a retail business, take goods a
  shopper brings back with **Return Items** instead (see Returns below).
- **Declining a new online order** on the Online orders page needs no PIN. See `online-ordering.md`.

## Void as duplicate

For one sale that was entered and paid **twice**, when the money came in once. Open the extra order, tap
**Void as duplicate**, pick the order that is the real one, and give a reason.

- **Who:** Admin (the owner) only.
- **The other order** must be paid, have the **same total**, and have been started within **24 hours** of this one.
- **When:** within **30 days** of the extra order being paid.
- **What happens:** the extra order shows as Voided, with a link to the real one, and counts as a void in
  reports. Its payment is removed, so sales and payment totals for that day go down. A wallet charge goes back
  to the customer, stock it took goes back, and its loyalty spend and unused rewards are taken back. No docket
  prints. It can't be undone.
- A shift that was **already closed** keeps the expected cash and difference recorded at closing.
- Rows already sent to a connected Google Sheet are not removed.
- **Not allowed** for online orders, orders whose payment Moniepoint or Paystack confirmed, and sales with returns.
- If the customer really paid twice, it isn't a duplicate: give the money back to the customer.

## Discounts

**Apply Discount** (Cashier and up; Cashier with a PIN):

- a percentage (up to 100%)
- a fixed amount (up to the subtotal)
- a final total ("charge them exactly X"); it must be lower than the bill and can't be lower than the
  delivery fee

A new discount replaces any earlier one, including a loyalty member discount. Once a discount is on, items
can't be added, edited or moved until the discount is cleared. A discount can't be changed after a payment
is recorded.

## Taking payment

**Close & Pay** offers the business's payment types (set under Payment Types), plus wallet when a customer
is attached, and Paystack where set up. Wallet payments need a customer on the order; if the business turned
on credit-sale approval, a wallet payment that puts the customer into debt needs a supervisor's PIN.

No payment type is selected when the window opens. The cashier has to tap how the customer paid before the
confirm button works ("Choose how the customer paid." shows until they do). This also applies to an order
closed while offline. The point is that a card or transfer isn't recorded as cash by an untouched default.

If the order has nothing to pay, or is already paid, closing it just records it as served.

**Moniepoint payment waiting.** On a business connected to Moniepoint, Close & Pay also shows any Moniepoint
card payment or transfer from the last **12 hours** that Tarione couldn't match to an order and that is
within **₦50** of the amount about to be paid (and not more than ₦50 above what the order still owes). Each
shows the amount, the time, and the sender's name when Moniepoint sent it. **Use this payment** applies it
to this order, the same as **Apply to Order** in Unreconciled Transfers: it is recorded as a Moniepoint
payment, the order closes if it covers the bill (see `moniepoint-and-transfers.md`), and the payment leaves
the Unreconciled Transfers list. Use it instead of recording the same money again under another payment
type. Only people who can see Unreconciled Transfers (Cashier and up) see this box. If two people try to
use the same payment, only the first succeeds; the other sees "This payment has just been applied by
someone else".

If a cashier records the payment under the business's own type (such as "Moniepoint transfer") instead, and
exactly one Moniepoint payment of the same amount (within ₦1) arrived in the last **15 minutes** and was left
as "No matching order", Tarione links the two on its own: nothing is added to the order, and the Moniepoint
payment moves to Resolved. The payment then shows **Moniepoint matched** on the POS Payments list. If the cashier's
type disagrees with how Moniepoint says the money came in (for example **Cash** for a transfer), the payment is
changed to Moniepoint Transfer or Moniepoint Pos and shows **was Cash** beside it. See
`moniepoint-and-transfers.md`.

## Returns (retail businesses)

When a shopper brings goods back from a **paid** retail sale, open the sale and tap **Return Items**. It
is there for every retail business, pharmacies included, and there is **no time limit**: a sale of any age can
have goods returned.

- **Who:** Cashier and up. A **Cashier needs a Supervisor's or Manager's PIN**; a Supervisor or Manager
  approves their own. A reason is required.
- **What:** tick the items and how many. Items can come back over several returns, up to the quantity sold.
  Free loyalty-reward items can't be returned.
- **The shelf:** each returned item goes back into stock. Tick "Can't be resold" for goods that are damaged,
  expired or opened: they are not put back on the shelf and the write-off shows in the item's stock history.
- **The money:** the shopper gets the item's price plus its share of VAT and service charge, less its
  share of any discount. Delivery is never refunded. Pick how it goes back: any way the sale was paid, **Cash**,
  or **Store credit** (added to the customer's wallet, so the sale needs a customer attached). A cash or
  transfer refund lowers that shift's expected takings, so the till still balances. For a card, Paystack or
  Moniepoint payment Tarione only **records** the refund; the business sends the money itself.
- **The record:** the original sale is not changed. The return is listed under it with who made it, who
  approved it, why, the amount and how it was paid back. **Print return receipt** under each return prints a slip
  for the customer: to a bill printer set up under Printers, or through the browser's print window if there is
  none or the print agent is offline.
- **The numbers:** a return comes off the sales on the day the goods came back. A day that has closed never
  changes. The sales report shows **Net of returns** under Total sales, the VAT paid back under Taxes, and a
  **Returns** tile under Controls. The Dashboard's sales and the Today strip go down by the amount paid back, and
  the shift-close report takes returns off the shift's sales. Money paid back in cash or by transfer also lowers
  that payment method's total.
- Only a **Paid** sale can have items returned, and only in a retail business. A restaurant order can't.

## Bills and receipts

**Print Bill** (before payment) and **Print Receipt** (after) are on the order. See `printing.md` for where
they print. **Email Receipt** sends the receipt to the customer's email.

## Errors staff may see, and what they mean

| Message | Meaning and fix |
|---|---|
| "A supervisor or manager needs to approve this with their PIN" | A cashier tried to void or discount. Get a supervisor or manager to type their PIN. |
| "That PIN doesn't belong to a supervisor or manager" | Wrong PIN, or the person isn't Supervisor and up. Approval PINs are set on the Users page. |
| "Too many wrong PINs — try again in a few minutes" | Locked after repeated wrong PINs. Wait. |
| "This order can no longer be undone here. Ask a supervisor to void it." | The undo window passed, or the kitchen started, or someone else added items. Void instead. |
| "This order has a discount applied — clear it before …" | Remove the discount, make the change, re-apply. |
| "Cannot move 2 of \"(item)\" — only 1 available" | The number on the order changed after the item was ticked. Refresh the app; on older versions, untick the item and tick it again. |
| "This order already has a payment recorded — cannot …" | Part-paid orders can't be edited, merged or moved. |
| "Cannot edit an item once the kitchen has started on it" | The kitchen marked it "On It". |
| "(Table) already has an open order. Pick a free table." | Moving an order to a table that's in use. Merge instead, or pick another table. |
| "\"(item)\" is currently unavailable" | The menu item is marked unavailable. Change it under Menu. |
| "Only N of \"(item)\" can still be returned" / "has already been returned in full" | Earlier returns on this sale already took back some or all of it. |
| "Store credit needs a customer on the sale…" | Attach a customer to the sale, or give the refund as cash or the original method. |
| "Refund by X: this sale wasn't paid that way…" | A refund can go back by the way the sale was paid, or Cash. |
| "Amount exceeds the remaining balance of …" | The payment is more than what's left. |

## "Auto from transfer" on an order's customer

The order was paid by transfer, and Tarione added the payer as a customer itself. It only happens when the
business has switched that on; see `moniepoint-and-transfers.md`.

## Internal notes (not for customers)

- `api/src/modules/orders/orders.service.ts`: `moveItems`, `mergeOrder`, `cancelOrder`, `undoOrder`,
  `updateItem`, `applyDiscount`, `closeOrder`; statuses `OPEN_STATUSES`, `VOIDABLE_STATUSES`,
  `PAYABLE_STATUSES` at the top.
- Approval: `resolveApprover`. PIN lockout is in memory and resets on deploy.
- Client: `client/src/pages/pos/OrderDetailPage.tsx`. Same-table split shipped in #402, merge-back in #410,
  hiding the order − / + while ticked in #437 (1.11.5). The bill list needs a `tableId`.
- Not checked yet: what happens to a part payment when a part-paid order is voided.
- Returns: `SaleReturnsService.returnItems` (`api/src/modules/orders/sale-returns.service.ts`). A cash, transfer
  or card refund is a **negative Payment** dated now, which is how the shift cash-up picks it up. Store credit
  is a wallet `REFUND` and no Payment. The order's own `total` and `amountPaid` stay as sold: reports net returns
  by date through `SaleReturn` (sales report builder, `pos-dashboard.service.ts`, shift summary in
  `shifts.service.ts`). In the shift summary a wallet refund of a sale that was paid from the wallet comes off
  "paid from wallet"; a wallet refund of any other sale shows as "Store credit issued" in the email. Returns need
  a connection (not queued offline).
- Void as duplicate (`DuplicateOrdersService`): payment rows are deleted and copied to `orders.voided_payments`;
  `orders.duplicate_of_id` points at the order that stands.
</article>

<article path="articles/organization-settings.md">
---
sources:
  - api/src/modules/organizations/**
  - api/src/modules/paystack/**
  - client/src/pages/settings/OrganizationPage.tsx
  - client/src/pages/settings/PaystackPage.tsx
  - client/src/pages/settings/DirectorsPage.tsx
---

# Organization settings

Status: live. Settings → **Organization** (and the Paystack and Directors pages). Verified against code; screens checked on the demo businesses
(12 Dec 2026). Feature settings have their own pages: printers (`printing.md`),
Moniepoint (`moniepoint-and-transfers.md`), loyalty, online ordering, delivery areas, Billing & Plans
(`billing.md`), users (`users-and-pins.md`).

## Who can change them

- Organization settings: **Admin and Super Admin**.
- Paystack payout account: Admin and Super Admin. Tarione staff helping with set-up can't change it.
- Directors: **Super Admin** only.

## Business information

**Organization Name**, address, phone, email, **Organization Logo** (PNG, JPG or SVG, up to 2MB, shown on
invoice PDFs; Free-plan invoices show "Powered by Tari1" instead), **CAC RC Number** and **Tax Identification
Number (TIN)** (shown on invoice PDFs).

**Boss's WhatsApp Number(s)** and **Boss's Email Address(es)**: where the end-of-shift sales summary goes when
a shift is closed (see `shifts.md`). Separate several with commas. An empty email field means no email.
These numbers also get late online-order alerts if no other number is set.

## Taxes and charges (POS and invoices)

- **Enable VAT** with **VAT Rate (%)**: applies to invoices and POS orders. It can be turned off for a single
  order on the order screen.
- **Enable Entertainment Tax** with its rate: a second tax on POS orders (for example a state consumption
  tax). Waiters can turn it off for a single order.
- **Enable Service Charge** with its rate: a service fee on POS orders, shown separately from taxes on
  receipts. Waiters can turn it off for a single order.

The rates apply to the whole business; there's no per-item VAT exemption. Delivery fees never carry VAT or
service charge.

## Business Hours (Shift Start Time and Shift End Time)

Defines one **business day** for reports and the dashboard. An end time at or before the start time runs
overnight. Default 00:00 to 23:59. See `reports-dashboard-business-day.md`.

## Floor rules

| Setting | What it does |
|---|---|
| **Show today's takings to floor staff** | Waiters, cashiers and supervisors see a strip on the POS pages with today's paid and open order totals |
| **Waiters keep to their own tables** | Waiters see free tables and their own; other waiters' tables show as taken and can't be opened. Moving a table or changing its waiter is for cashiers and up, so at handover a supervisor reassigns the tables of anyone going home. |
| **Add the customer after a card or transfer payment** | When Moniepoint closes an order by itself, the waiter has 5 minutes to add the customer without a PIN |
| **Add transfer payers as customers** | Someone who pays for an order by Moniepoint transfer is added to Customers (`moniepoint-and-transfers.md`). Off by default. |
| **Credit sales need approval** | A wallet payment that puts a customer into debt needs a supervisor's or manager's PIN. Set up their PINs first. |
| **Undo window for new items and orders (seconds)** | How long a waiter can take back an item or order they just added without a supervisor's PIN, if nothing is paid and the kitchen hasn't started. 0 to 600; 0 always needs a PIN. The kitchen still gets a cancellation slip. |

## Receipt Bank Details

**Bank Name**, **Account Name**, **Account Number** printed on the bill so guests can pay by transfer. This
is only what's printed; it's separate from the Paystack payout account.

## Receipt Message

**Closing Message** is the line printed near the bottom of POS bills and receipts, up to 200 characters.
Left blank, it prints "Thank you for dining with us!". It doesn't change invoices or emails. Use plain
letters and numbers: a thermal printer can print emoji and other special symbols as "?".

## Invoice Defaults

**Invoice Prefix**, **Default Payment Terms** and **Default Invoice Notes** (added to new invoices), and
**Show address QR code on invoice PDF**.

## Paystack (Settings → Paystack)

The bank account Paystack pays card and online payments into (online ordering, invoice payment links).
The account is verified with the bank before saving ("Account verified"). Changing it asks for the password
again (**Security Verification**). **Disconnect** removes it.

## Directors (Super Admin)

CAC-registered directors (name, former name, nationality), for compliance records.

## Troubleshooting

**Tax or service charge appears on every bill**
It's switched on for the business. Each can be turned off for a single order on the order screen.

**A waiter can't open another waiter's table**
**Waiters keep to their own tables** is on. A cashier or supervisor can move the table or change its waiter.

**The end-of-shift summary didn't arrive**
Check **Boss's WhatsApp Number(s)** and **Boss's Email Address(es)**.

**"Please verify your identity before changing your settlement bank account."**
Enter the account password when asked.

## Internal notes (not for customers)

- `client/src/pages/settings/OrganizationPage.tsx`. Save: `PATCH /organizations/current` (SA, Adm).
- The help text under Boss's WhatsApp Number(s) still says it's where the Dashboard's "Send via WhatsApp"
  button sends; the code also sends the shift summary there automatically (`shifts.md`).
- `POST /paystack/simulate-success` is public but refuses unless `NODE_ENV` is development or test. Check that
  production sets `NODE_ENV=production`.
</article>

<article path="articles/printing.md">
---
sources:
  - api/src/modules/printers/**
  - client/src/pages/settings/PrintersPage.tsx
  - client/src/components/pos/UnprintedItemsNotice.tsx
  - client/src/lib/printRouting.ts
  - client/src/lib/localBillPrinting.ts
  - client/src/lib/sendBill.ts
  - print-agent/agent.js
---

# Printing: kitchen dockets, bills and the print agent

Status: live. Restaurant mode. Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## What it does

Tarione prints two kinds of paper:

- **Dockets**: tickets for the kitchen or bar, printed automatically when items are ordered.
- **Bills and receipts**: printed when a staff member presses print on an order.

Tarione runs on the internet and can't reach a printer on the restaurant's own network directly. A small
Windows program, the **print agent**, runs on a computer at the restaurant on the same network as the
printers. It checks Tarione for print jobs every few seconds and sends them to the printers.

## Who can do what

- Set up printers, routing and the print agent: **Admin and Super Admin** (Settings → Printers).
- Dockets and bills print for anyone who places orders or presses print.

## Setting up

1. Settings → Printers → **Download for Windows**, and install it on a computer at the restaurant that
   stays on during service. Windows may warn about the installer; choose "More info", then "Run anyway".
   No administrator rights are needed, and it starts by itself when the person signs in to Windows.
2. On the Printers page, press **Connect a computer** to get a pairing code ("Type this code into the
   installer"). A code works once and only for a short time; **Get a new code** makes another. Type it into the
   installer.
3. The page shows **Agent online**.
4. **Add Printer**: name, station (e.g. Kitchen, Bar) and connection. **Paper width** (80mm or 58mm) only
   appears once **Print customer bills and receipts here** is ticked.
   - **Network** printers need an IP address (port 9100 by default). "Printers on your network" lists
     printers the agent has found, so you can pick one.
   - **USB or Bluetooth** printers are plugged into the agent's computer and need the **Windows share
     name** of the printer.
5. Press **Test print** on each printer.
6. Choose what each printer does: **Print kitchen/bar dockets here** and/or **Print customer bills and
   receipts here**.
7. Press **Manage routing** to choose which menu categories each docket printer prints.

## How Tarione decides where a docket prints

Routing is set **on each printer**, not on each category.

- A docket printer with **no categories selected** prints **every item** of every order. The printer card
  says "Prints every order (broadcast)".
- A printer with categories selected prints **only items in those categories** ("Routes: Food, Grills").
- An item can be in **more than one category**. It prints at every printer that has any of its
  categories.
- A printer with "kitchen/bar dockets" switched off never prints dockets ("No kitchen/bar dockets").
- Inactive printers print nothing.

One order can produce several dockets: each printer gets only its own items.

An item none of whose categories is selected on any docket printer **prints nowhere**, and nothing
appears at the till. This usually happens when a new category is created and nobody adds it to a
printer. When it happens, the **Menu** screen (for anyone who can manage the menu) and **Settings →
Printers** show a red box: "N menu items don't print anywhere". It lists the categories to add and, under
**Show items**, the items themselves. It doesn't show when a printer prints every order (broadcast), or when
the business has no docket printer at all. Items that are switched off (unavailable) are not counted.

### When dockets print

- When an order is placed: all its items.
- When items are added to an order: only the new items.
- When delivery is added to an order after it was sent.
- When a loyalty reward item is redeemed on an order.
- When an item's quantity is reduced, or an order is voided: a **CANCELLED** docket for what was taken
  off, so the station stops making it. (A voided online order that was never accepted prints nothing,
  because the kitchen never got it.)

Moving items between orders or merging bills does not print new dockets.

## How bills print

The closing line on bills and receipts can be changed under Settings → Organization → **Receipt Message**
(see `organization-settings.md`).

When a staff member prints a bill or receipt:

- If a printer is set to **print bills** and the agent is online, the bill goes to that printer (to
  every active bill printer, if there are several). The staff member sees "Bill sent to (printer)".
- A retail **return receipt** (Print return receipt under a return on the order) goes the same way as a bill.
- If no printer is set to print bills, the device's own print dialog opens instead. That dialog only shows
  printers installed on that device.
- If a bill printer is set up but the agent is offline, they see "The print agent is offline … Printing
  from this device instead", and the device's print dialog opens.
- If that computer has **Print bills on this computer's own printer** switched on, its own print dialog
  always opens, whatever the printers above are set to (see below).

### A till with its own printer

Which printer gets a bill is a setting for the whole business, not for each computer. A till that has its own
printer plugged in can be set apart: on that computer, go to Settings → Printers and tick **Print bills on
this computer's own printer**. Pressing Print bill or Print receipt on it then opens its print dialog, and the
person picks that printer (set it as the Windows default to save a step). The tick is saved in that browser
only, so other phones, tablets and computers keep sending bills to the bill printer, and dockets are not
affected. Untick it to go back. It is on only on the computer where it was ticked, and clearing the browser's
data switches it off.

## Troubleshooting

**An item didn't print anywhere (kitchen says it never got it)**

1. Look for the red "menu items don't print anywhere" box on Menu or Settings → Printers. If the item is
   listed, its category isn't on any printer.
2. Fix: Settings → Printers → **Manage routing** on the right printer (usually KITCHEN), tick the category
   shown in the box, Save Routing. Orders placed from then on print; ones already placed don't reprint, so
   tell staff to check the kitchen has them.
3. If the item is not listed, check the print agent is online and the printer works (Test print).

**An item printed at the wrong printer, or at two printers**

Ask which item, and which printer(s) it came out at. Then check:

1. Which categories the item is in (Menu → the item). An item in two categories prints at both
   categories' printers.
2. The routing on the printer it wrongly printed at (Settings → Printers, the card's "Routes:" line).
   If it says "Prints every order (broadcast)", it prints everything, and needs categories selected under
   Manage routing.
3. Fix: change the item's categories, or the printer's routing.

**The same docket printed twice at the same printer**

1. Check it isn't a **VOID** slip. When an item or order is cancelled, a slip marked
   "\*\*\* CANCELLED \*\*\*" with "VOID 1 x (item)" prints at the same printer. Cancelling old orders
   (from an earlier shift) prints these too, which staff can read as the item printing again.
2. Check the two slips are for the same order and time (both show the order number and time). Two orders
   for the same item print two slips.
3. Otherwise **escalate**. Tarione gives each docket to one print agent only, even if the agent is
   installed twice or on two computers, so a true double print needs support to look. An extra agent is
   still worth removing: on the bar or kitchen computer, look in Task Manager for two "Tarione Print
   Agent" (or "node") entries, and check whether the agent is installed on another computer too.

**An item didn't print at all**

1. Did anything from that order print? If nothing printed anywhere, see "Nothing prints".
2. If other items printed: the item's categories are probably not selected on any printer. This happens
   when every docket printer has routing set and none includes that category. Add the category to a
   printer under Manage routing, or leave one printer with nothing selected so it catches everything.
3. Check the item has a category at all. An item with no category only prints at broadcast printers.

**Nothing prints**

1. Settings → Printers: does it say **Agent online**? The agent counts as offline if it hasn't checked in
   for 90 seconds.
   - Offline: the agent's computer is off, asleep, signed out of Windows, or has no internet. Turn it
     on and sign in; the agent starts by itself.
2. Is there at least one active printer with dockets switched on?
3. Press **Test print** on the printer.
   - Test print fails on a network printer: check the printer is on, has paper, and is on the same
     network as the agent's computer. If its IP address changed, the agent usually finds it again on its
     next network scan; you can also look under "Printers on your network".
   - Test print fails on a USB/Bluetooth printer: check the Windows share name matches the printer's
     share name on that computer.

**Old orders printed late, or a docket never came**

If the agent was offline for more than 10 minutes, jobs waiting longer than that are marked failed and
never print. This stops a pile of old dockets printing at once when the agent comes back. Customers can't
reprint a failed docket from the app (see Limits); the kitchen needs to be told by hand.

**A docket sometimes prints a few seconds late**

When the agent can't reach a printer (for example the printer briefly drops off the network), Tarione
tries that docket again, up to 3 tries in all, about 15 seconds apart. If it still can't reach the printer,
or more than 10 minutes have passed since the order, the docket is marked failed and the kitchen needs to be
told by hand. If dockets keep failing for one printer, its network connection is the usual cause: use a
network cable instead of Wi-Fi, and keep the printer close to the router.

**The bill opens a print dialog instead of printing**

No printer is set to print bills, or the agent is offline, or that computer has **Print bills on this
computer's own printer** ticked on the Printers page. Switch on "Print customer bills and receipts
here" on the cashier's printer, check the agent is online, and untick the computer's own-printer setting
if it should use the bill printer.

## Limits

- The print agent runs on **Windows only**.
- There is **no reprint button for kitchen dockets**. Bills and receipts can be printed again from the
  order.
- Tarione doesn't know whether a printer has paper or is jammed. It only knows whether the agent sent the
  job.
- Routing is by category only. There is no routing by order type, table or individual item.

## Internal notes (not for customers)

- Routing: `api/src/modules/printers/printing.service.ts` `dispatchDockets`. The schema comment on
  `MenuCategoryPrinter` says a category with no printers goes to every printer; that is **wrong**. Routing
  is per printer, as above.
- Docket triggers: `orders.service.ts` (`dispatchPrintDockets`, `dispatchCancellationDocket`) and
  `online-order-desk.service.ts` (on accept).
- Stale cutoff 10 min (`STALE_JOB_MS`); agent online window 90 s (`AGENT_ONLINE_WINDOW_MS`).
- Automatic retry (`reportJobResult`): a failed NEW/CANCELLED docket (not a test print or bill) goes back to
  PENDING while `attempts < MAX_DOCKET_ATTEMPTS` (3) and the job is under 10 minutes old.
  `claimPendingJobs` holds a retried job back until `updatedAt` is `DOCKET_RETRY_DELAY_MS` (15 s) old. The
  last error text stays on the row while it waits. The manual retry endpoint resets `attempts` to 0. A job
  stuck in DISPATCHED (agent claimed it but never reported) is still never retried or failed out.
- `POST /printers/print-jobs/:jobId/retry` exists but no screen calls it.
- When no printer matches, the API only logs a warning; the customer sees nothing.
- Claiming jobs (`claimPendingJobs`): each job is marked DISPATCHED with a conditional update on
  `status = 'PENDING'`, and only the jobs this poll claimed are returned. Before Dec 2026 it was read-then-
  mark, and two agents on one org printed about 1 docket in 18 twice (seen at one bar, 8–13 Dec 2026, about
  195 jobs; the duplicates show as `attempts = 2`). Two agents still both poll; `printAgentHostname` only
  keeps the last one, so it can't show both.
- Platform admins can see agent version, PC name, recent jobs and the agent's log in the admin dashboard
  (organization → Printers).
</article>

<article path="articles/reports-dashboard-business-day.md">
---
sources:
  - api/src/common/shift-hours.ts
  - api/src/modules/orders/pos-dashboard.service.ts
  - api/src/modules/pos-reports/**
  - client/src/pages/pos/PosDashboardPage.tsx
  - client/src/pages/pos/PosReportsPage.tsx
  - client/src/pages/pos/SalesReportView.tsx
  - client/src/pages/pos/ItemSalesReportView.tsx
  - client/src/components/pos/TodayTakingsStrip.tsx
---

# Reports, dashboard and the business day

Status: live, POS businesses. (Invoicing reports are in `invoicing.md`.) Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## The business day

Reports and the dashboard count "today" by the business's **shift hours** (Settings → Organization →
**Shift Start Time** and end time), not midnight to midnight.

- A lunch spot might set 06:00 to 18:00.
- A bar might set 18:00 to 02:00. An end time earlier than the start time runs past midnight, so sales at
  1am count in the night before.
- With a 06:00 start, a sale at 5am still belongs to **yesterday**.
- **The default is 00:00 to 23:59.** A place open past midnight that hasn't changed it will see late sales
  split into the next day. Restaurants usually think of their day as roughly 5am to 5am.

These shift hours are separate from **opening and closing a shift** at the till (the cash-up; see
`shifts.md`).

## Who can see what

| Screen | Who |
|---|---|
| **Dashboard** (POS) | Supervisor and up (and Staff/Accountant) |
| **POS Reports**: item sales | Everyone from Waiter up; **waiters only see their own orders** |
| **POS Reports**: sales report (departments, dayparts, staff, voids and discounts) | Manager and up |
| **Today's takings** strip on the POS pages | Waiter and up, only if the business switched it on |
| **AI Chat** (POS) | Admin and up, Pro plan (see `ai-chat.md`) |

## Dashboard

Choose a period: today, yesterday, this week, last week, this month, last month, quarters, years or a custom
range. Weeks start on Sunday. It shows sales, orders (paid, unpaid and still open), payment methods, top
items and top staff, and compares with the previous period.

What the numbers mean:

- **Sales is money actually received**, counted by when the order was **closed**. Part payments on orders
  that are still open aren't in sales yet. In a retail business, money **paid back on a return** comes off
  sales on the day it was paid back, even for an older sale. The shift report also takes returns off its sales.
- **Comps** (complimentary payment types) aren't sales; they're shown on their own line.
- **Credit**: when a wallet payment takes a customer below zero, the order closes as paid, but the part
  they still owe is **taken out of sales** and shown as **On credit**.
- **On credit** is credit given in the period you picked: the unpaid part of bills closed unpaid, plus wallet
  charges past a customer's balance. It is counted when it is given, so it does **not** go down when a
  customer pays back later, and it changes with the period. It is not what customers owe today.
- **Customers owe us now** sits at the bottom of the card and shows only when something is owed. It is unpaid
  bills not yet settled plus what customers owe on their wallets (active customers), after repayments. It is the
  same whichever period is chosen.
- **Open orders** are a live count of what's open now, whatever period is chosen.

## Sales report (Manager and up)

Gross and net sales with a comparison, a breakdown by department, category and item, best and worst sellers,
dayparts, order types, payments, staff, and a **controls** block with voids and discounts (and, for retail, returns: goods taken back that period, counted on the day they came back and taken off net sales and VAT). Can be downloaded
as CSV or printed (**Print / PDF**).

- Each sale counts once. If an item is in several categories, it's counted under the **most specific** one
  (the category with the fewest items).
- The comparison: a month is compared with the same dates last month; a day or a week with the same
  weekdays a week earlier; anything else with the equally long period just before.

## Item sales report

How many of each item sold over a date range, optionally between two times of day. Waiters see only their
own orders; Cashiers and up see everyone's, and can filter by waiter.

## Why two numbers don't match

| Comparing | Why they differ |
|---|---|
| Shift report vs dashboard "today" | The shift report counts **payments taken while the shift was open**. The dashboard counts **orders closed within the business day**. A shift opened late, or a business day different from the shift, gives different totals. |
| Dashboard sales vs total of bills | Credit, comps and still-open orders are left out of sales. |
| Sales report vs item sales | Item sales counts quantities per item; the sales report counts each sale once under one category. |
| Today looks too low after midnight | Shift hours are still 00:00 to 23:59. |

## Troubleshooting

**Last night's sales are split across two days**
Set the shift hours to match the business day (for example 06:00 start and 05:59 end, or 18:00 to 02:00).

**A waiter can't see the sales report or dashboard**
That's intended: the sales report is Manager and up, the dashboard Supervisor and up.

**A waiter only sees their own item sales**
That's intended.

**The numbers look wrong**
Check the period, the shift hours, and whether credit or comps are involved. **Escalate** with the period
and the figure that looks wrong if it still doesn't add up.

## Internal notes (not for customers)

- Business-day helpers: `api/src/common/shift-hours.ts` (`businessDateFor`, `applyShiftHours`,
  `periodDates`). They work in the organization's timezone (`Organization.timezone`, default
  Africa/Lagos), not the server's (production runs on UTC). Until 1.11.3 (12 Dec 2026, PR #423) they used
  the server clock, so the business day ran one hour behind Lagos. A customer comparing figures from before
  that date may see first-hour sales on the previous day. The AI chat still builds its month ranges on the
  server clock (off only in the first hour of a month).
- Dashboard: `api/src/modules/orders/pos-dashboard.service.ts` (sales by order `closedAt`, comps excluded,
  wallet credit split out).
- Sales report: `api/src/modules/pos-reports/sales-report.service.ts` and `sales-report.builder.ts`
  (definitions of gross, net, voids). Item sales: `pos-reports.service.ts`.
</article>

<article path="articles/retail-checkout.md">
---
sources:
  - api/src/modules/held-sales/**
  - client/src/pages/pos/RetailCheckoutPage.tsx
---

# Retail checkout and held sales (shops)

Status: live, for businesses in **retail mode** (supermarkets, pharmacies). Restaurants use the order screen
instead (see `orders-and-bills.md`). Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## What it does

**Sell** opens a till screen built for scanning: scan or search products into a cart, pick one payment
method, charge. A sale is made and paid in one step, and the receipt prints. A cart can be **held** (parked)
and picked up at **any till**.

## Who can use it

Everyone who can sell (Cashier, Waiter, Supervisor and up, Staff). Products come from **Catalog** (see
`inventory.md`).

## Ringing up a sale

1. **Scan a barcode, or type an item name**. Each product shows its code and how many are in stock.
2. Adjust quantities in the cart. Subtotal and Total update as you go (VAT and service charge follow the
   business's settings).
3. Choose a payment method and charge. **One method per sale** (no split payment at the retail till).
4. "Sale complete", and the receipt prints.

Messages while scanning:

| Message | Meaning |
|---|---|
| "No item found for (code)" | The barcode isn't in Catalog, or was mistyped |
| "Several items match (code) — pick one from the list" | Choose the right product |
| "(item) has no sell price set — add one in Catalog before selling it" | Add a Sell Price in Catalog |

Out-of-stock products can still be sold; stock goes below zero (see `inventory.md`).

## Paying from a customer's wallet

Choose **Customer Wallet**, then the customer ("Pick the customer whose wallet to charge"). The screen shows
the **Current balance** and **Balance after sale**. Going below zero is credit: it needs an approved credit
limit and, if the business switched on credit approval, a supervisor's PIN ("This will put the customer on
account (approved credit)."). See `customers-wallet-credit.md`.

## Held sales

- **Hold sale** parks the current cart ("Sale held — recall it from any lane"). The held list shows the first
  few product names to recognise the cart.
- **Held (n)** lists the parked carts; recall one from any till. Finish or hold the current sale first.
- Prices are re-checked on recall: changed prices are flagged, and products no longer sellable are left out
  ("No longer sellable, left out: …").
- If two cashiers recall the same cart at once, only one gets it: "This sale has already been picked up at
  another till".
- Held carts are for the same day: after **16 hours** they expire.
- At most **50** held carts at once: "There are already 50 held sales — recall or discard some before
  holding another".
- **Discard** removes a held cart.

## Offline

With no connection a sale can still be completed: "No connection — sale queued and will sync
automatically". Held sales and wallet payments need a connection ("Held sales need a connection",
"Customer Wallet needs a connection"). See `offline-mode.md`.

## Troubleshooting

**A product won't scan**
Check the barcode is on the product in Catalog. Items without one can be given in-store codes and labels
(Catalog → assign codes, Print Labels).

**"Sale completed, but the receipt could not be printed"**
The sale went through. Check the receipt printer (see `printing.md`) and reprint the bill from the order.

**Can't find a held sale**
It may have expired (older than 16 hours), been recalled at another till, or discarded.

**The total is higher than the shelf prices**
VAT or service charge is switched on for the business; they apply to every sale.

## Internal notes (not for customers)

- `client/src/pages/pos/RetailCheckoutPage.tsx` (route `/pos/order/new` picks it when `isRetail`); creates an
  order with source "Retail Sale" then closes it with one payment method.
- `api/src/modules/held-sales/held-sales.service.ts`: `HELD_SALE_TTL_HOURS` 16 (swept when the list is
  opened), `MAX_HELD_PER_ORG` 50, HELD → RECALLED conditional update.
- VAT is org-wide: there's no per-product VAT exemption.
</article>

<article path="articles/shifts.md">
---
sources:
  - api/src/modules/shifts/**
  - client/src/pages/pos/ShiftPage.tsx
---

# Shifts: opening and closing the till

Status: live, restaurant and retail. Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## What it does

A shift is the cash-up. The cashier opens it with the cash already in the drawer (the **float**) and
closes it by counting what's in the drawer. Tarione works out what should be there and shows the
difference (the **variance**). Closing sends a shift report to the owner.

There is **one shift for the whole business** at a time, not one per till or per cashier. If two tills
are selling, both are in the same shift.

**Selling doesn't need an open shift.** Orders and payments work whether or not a shift is open. A shift
only decides which sales go into the cash-up and the shift report.

The shift is separate from the **business day** (the opening and closing hours set for the business),
which is what reports and dashboards use for "today". See `reports-and-business-day.md`.

## Who can do what

- Open and close a shift: **Cashier and up** (and Staff/Accountant on invoicing accounts).
- Open a shift after the fact ("Open Shift Retroactively"): **Manager and up**.
- Anyone can open the Shift page and see the shift history, but a waiter who tries to open or close a
  shift gets an error.

## Opening a shift

1. **Shift** in the menu.
2. Under **Open a Shift**, enter the **Starting Cash Float**: the cash in the drawer before any sales.
3. Press the open button.

Only one shift can be open. Trying to open a second gives "A shift is already open for this organization":
someone has to close the open one first.

### Forgot to open the shift

A Manager and up can use **Open Shift Retroactively**:

1. **Shift Should Have Opened At**: the time it should have started (not in the future).
2. Who it's for (defaults to **Myself**), and the float.

This puts the sales since that time into the shift, instead of into whichever shift is opened next.

## Closing a shift

1. **Shift** → **Close Shift**.
2. **Counted Cash in Till**: count everything in the drawer, **float included**. The expected cash isn't
   shown, so the count isn't influenced by it.
3. **Other Payment Methods**: card, transfer and so on are filled in with what Tarione expects. Change one
   only if the real figure is different (for example, the Moniepoint statement shows less).
4. Notes (optional), then **Confirm & Close Shift**.

The screen shows "Shift closed — variance (amount)".

### How the expected amounts are worked out

For the time the shift was open:

- **Expected cash** = the starting float + cash payments + cash wallet top-ups.
- **Each other method** = the payments taken with it, plus wallet top-ups paid with it.

**Variance** = counted − expected. Positive means more money than expected (the badge in Recent Shifts is
amber when it's ₦1 or more either way).

Everything is counted by the time the payment was taken, not by when the order was placed. A payment for
an old order taken during this shift counts in this shift.

## The shift report

- When a shift closes, the report goes automatically to the **Boss's WhatsApp Number(s)** and **Boss's
  Email Address(es)** set under Settings → Organization. The boss doesn't need a Tarione login. If neither
  is set, nothing is sent.
- It covers that shift only. With several shifts in a day, each gets its own report. It can include
  month-to-date figures.
- **Download Report** on any shift in **Recent Shifts** gives a PDF: who opened and closed it, items by
  category, taxes, discounts, each payment method with expected, counted and variance, and the notes.

In the report, money paid from a customer's wallet isn't counted again as money received (it came in when
the wallet was topped up). Credit given and old credit paid off are shown separately.

In a retail business, goods taken back during the shift (see `orders-and-bills.md`, Returns) come off the
shift's total sales, and the email shows them on a **Returns (already taken off)** line. Money paid back in cash
or by transfer lowers that method's expected amount, so the cash count still balances. If the money went back as
store credit, the email shows **Store credit issued**, unless the sale was paid from the wallet, in which case it
comes off **Paid from wallet** instead. The WhatsApp message has no spare line, so it only shows the lower
total sales.

## Troubleshooting

**"A shift is already open for this organization"**
Someone opened one, maybe on another till. Close it (from any device), then open a new one.

**The variance is wrong or large**
1. Was the float entered correctly when the shift opened? (Shown as "Starting Float" on the current shift.)
2. Was the count the whole drawer including the float?
3. Were payments recorded with the wrong method (cash recorded as card or the other way round)? Check the
   POS payments list for the shift's time.
4. Were cash wallet top-ups taken? They're expected in the drawer.
5. Was the shift opened late? Sales before it opened aren't in it; a Manager can use Open Shift
   Retroactively next time.

**The owner didn't get the shift report**
1. Check Boss's WhatsApp Number(s) and Email under Settings → Organization.
2. WhatsApp reports need the number to be on WhatsApp. If WhatsApp failed, the email is still sent
   separately.
3. Escalate if both are set correctly and nothing arrived.

**A waiter can't open or close the shift**
That's intended: Cashier and up only.

## Limits

- One shift for the whole business; no per-till or per-cashier shifts.
- A closed shift can't be reopened or edited.
- Only Managers and up can open a shift after the fact; there's no way to close one at an earlier time.

## Internal notes (not for customers)

- `api/src/modules/shifts/shifts.service.ts`: `open`, `openBackdated`, `close`,
  `paymentBreakdownDuringShift` (payments by `createdAt` plus `TOPUP` wallet transactions),
  `sendShiftSummary` (WhatsApp template, then email; failures are logged and don't fail the close).
- Month-to-date block only when `WHATSAPP_SHIFT_REPORT_TEMPLATE_NAME` is v3 or later (default
  `shift_report_v3`).
- Client: `client/src/pages/pos/ShiftPage.tsx`. The open/close forms aren't hidden from waiters; the API
  refuses with the generic role error.
- Wallet/credit split in the report: `shift-report-figures.ts`.
</article>

<article path="articles/tables-order-types-payment-types.md">
---
sources:
  - api/src/modules/tables/**
  - api/src/modules/order-types/**
  - api/src/modules/payment-types/**
  - client/src/pages/pos/TablesFloorPage.tsx
  - client/src/pages/pos/OrderTypesPage.tsx
  - client/src/pages/pos/PaymentTypesPage.tsx
---

# Tables, order types and payment types

Status: live. Tables and order types are restaurant mode only; payment types are for every POS business.
Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## Who can do what

- Set up tables, order types and payment types: **Manager and up**.
- Use the floor (tap tables, start orders): everyone who takes orders.

## Tables (Tables in the menu)

The floor shows every table with its status:

| Status | Meaning |
|---|---|
| Available | Free |
| Occupied | Has an open order |
| Reserved | Held for a booking |
| Needs Cleaning | The bill was fully paid; the table needs clearing |

**How the status changes**

- Starting an order on a table makes it **Occupied**.
- Taking the **final** payment makes it **Needs Cleaning** (a part payment doesn't).
- **Tapping a Needs Cleaning table** marks it cleaned and **Available**.
- Voiding the order, or moving the order to another table, frees the table.

**Tapping a table**

- One open bill: opens it.
- More than one bill (after **Split to New Bill**): shows a picker. The table shows how many bills it has
  and their combined total.
- No open order: starts a new one.
- Another waiter's table, when "waiters keep to their own tables" is on: "This is (name)'s table. Ask
  (name) or a supervisor."

**Setting up tables** (Manager and up): name (unique), section, capacity and **sort order** (the position on
the floor grid, so it can match the room). Each table can have a default **order type**, so tapping it
skips the order type question. Several tables can be given an order type at once.

**Deleting a table** hides it; past orders keep it. A table with an open order can't be deleted: "Cannot
delete a table with an open order".

## Order types (Order Types in the menu)

How the order is being served. A new restaurant starts with **Dine In** (requires a table), **Takeaway**,
**Delivery** and **Third Party**; a retail shop starts with **Retail Sale**.

- Add your own (for example "Hotel Room Service"), set the order and whether it **Requires a table**.
- Orders store the order type's **name**, which appears on dockets, bills and reports.
- Deleting an order type hides it; past orders keep the name.
- Names must be unique (ignoring capitals): "An order type with this name already exists".

## Payment types (Payment Types in the menu)

The ways a guest can pay, offered at **Close & Pay**. A new business starts with **CASH**, **BANK_TRANSFER**,
**CARD** and **OTHER**.

- Add your own (for example "POS - Moniepoint" or "Transfer to owner"), set the order, or hide one.
- **Complimentary** payment types are for comps (on the house): they settle the bill, but reports keep
  them out of sales and show them on their own line.
- Renaming a payment type renames it on past payments too, so reports stay together.
- **Paystack** and **Wallet** are built in and can't be used as names for your own types.
- Shift cash-up counts payments per type; only **CASH** is counted against the float (see `shifts.md`).

## Troubleshooting

**A table shows Occupied but has no order**
Tapping it shows "No active order found": its order was probably merged into a bill on another table.
**Release** it if the guests have left, or start a new order.

**A table is stuck on Needs Cleaning**
Tap it; that marks it cleaned.

**An order type doesn't ask for a table (or always does)**
Check **Requires a table** on that order type.

**Tapping a table asks for an order type every time**
Give the table a default order type under Tables.

**A payment method is missing at Close & Pay**
It may be hidden or deleted under Payment Types. Wallet only shows when a customer is attached; Paystack
only where it's set up.

**Comps are showing as sales**
The payment type isn't marked complimentary.

**"A table / order type / payment type with this name already exists", but it isn't in the list**
One with that name was deleted earlier; deleted ones keep their name. Use a slightly different name.

## Internal notes (not for customers)

- Table status changes: `api/src/modules/orders/orders.service.ts` (create, move, cancel, close; final
  payment sets `NEEDS_CLEANING`). Tapping a Needs Cleaning table calls the status endpoint, which has no role
  check.
- Defaults are created the first time the business's list is read: `order-types.service.ts`
  `seedDefaults`, `payment-types.service.ts` `seedDefaults`. Reserved payment names: `PAYSTACK`, `WALLET`.
- Deletes are soft (`isActive: false`) for tables, order types and payment types, and the name checks
  include deleted rows, so a deleted name can't be reused.
</article>

<article path="articles/users-and-pins.md">
---
sources:
  - api/src/modules/users/**
  - api/src/modules/auth/auth.service.ts
  - api/src/common/pin.ts
  - client/src/pages/settings/UsersPage.tsx
  - client/src/pages/auth/PinLogin.tsx
  - client/src/lib/deviceOrgContext.ts
  - client/src/components/pos/ApproverPinField.tsx
---

# Users, roles and PINs

Status: live. Verified against code; screens checked on the demo businesses
(12 Dec 2026). For what each role can do, see
`access-plans-and-roles.md` and `generated/roles-and-permissions.md`.

## What it does

Each person who uses Tarione has their own account with one or more roles. Staff on the floor usually
sign in with a **4-digit PIN** on a shared device; managers and owners sign in with email and password.
Supervisors and up can also have an **approval PIN** for approving a cashier's voids and discounts.

## Who can manage accounts

Users page (**Users** in the menu, Manager and up):

| You are | You can add, edit, remove and set PINs for |
|---|---|
| Super Admin | Anyone |
| Admin | Anyone except Admins and Super Admins |
| Manager | Floor staff only: Waiter, Cashier, Supervisor, Pass, Runner, Kitchen, Storekeeper |

Nobody can change their own roles or delete their own account.

## Which roles a business can use

- **POS businesses** (POS only, or POS and invoicing): Waiter, Cashier, Supervisor, Manager, Pass, Runner,
  Kitchen, Storekeeper, Admin, Super Admin. New staff default to **Waiter** in a restaurant and
  **Cashier** in a retail shop.
- **Retail shops** can't use the restaurant roles: Waiter, Pass, Runner, Kitchen.
- **Invoicing-only businesses**: Staff, Accountant, Admin, Super Admin.

Picking a role that doesn't fit gives "Role "(role)" isn't valid for a POS / non-POS organization".

## Adding a person

1. **Users** → **Invite User**. Enter first and last name, role(s), and email.
2. **Email is required for Manager and up** (and for Staff/Accountant). They get an invitation email to set
   a password. If it didn't arrive, use **Resend invite** (only for accounts still marked **Pending
   Invite**).
3. **Floor staff can be added without an email.** The account shows **PIN login only**. Set their PIN
   straight away (they can't sign in otherwise).

Pro has no limit on users, and neither does an active trial. Free and Starter allow 1; past that:
"Your (plan) plan allows up to (n) user(s). Please upgrade to add more."

## PINs

### Sign-in PIN (floor staff)

- For accounts whose roles are all floor roles: Waiter, Cashier, Supervisor, Pass, Runner, Kitchen,
  Storekeeper. Anyone with Manager or above among their roles signs in with email and password.
- Set by a manager on the Users page: **Set quick-login PIN** (or **Reset PIN**). Exactly 4 digits.
- Each PIN must be different from every other staff member's at the business: "That PIN is already in use by
  another staff member — pick a different one".
- Floor staff can't set their own PIN: "Ask a manager to set your PIN from the Users page".

### Signing in with a PIN on a shared device

1. The device must first be signed in **once with an email and password** at that business (by a
   manager, say). That's how it learns which business it belongs to. Until then the PIN screen says "This
   device hasn't been set up yet — sign in with email and password first to enable quick PIN login."
2. After that, staff use the PIN screen. **Switch User** goes back to it.
3. After **5 wrong PINs**, PIN sign-in is locked for about 5 minutes: "Too many attempts — try again in a
   few minutes". The lock is for the whole business, not just one person.

If a device was last signed in to a different business, the PIN screen points at that business. Sign in with
email and password at the right one to switch it.

### Approval PIN (Supervisor and up)

- Lets the person approve a cashier's void, discount or item removal at the till by typing their PIN.
- Supervisors' sign-in PIN works for approvals too.
- Managers, Admins and Super Admins can hold an approval PIN that **can't be used to sign in**. They set it
  themselves under **My PIN** in the menu (it asks for their password), or an admin sets it on the Users
  page (**Set approval PIN**).
- **Remove PIN** on the Users page clears anyone's PIN.

## Removing a person

**Users** → remove. The account is deactivated, not erased, so their past orders keep their name.

## Troubleshooting

**A staff member can't sign in with their PIN**
1. Does the Users page say **PIN not set**? A manager sets it.
2. Is the PIN screen showing the right business name? If not, sign in with email and password on that
   device at the right business first.
3. Locked after wrong PINs? Wait about 5 minutes.
4. Does the person have Manager or above among their roles? They must use email and password.
5. Is the account inactive (removed)?

**"That PIN doesn't belong to a supervisor or manager" when approving**
The PIN typed belongs to someone below Supervisor, or doesn't exist. Use a supervisor's or manager's PIN.

**The invitation email never arrived**
Check spam, then **Resend invite**. If the email address is wrong, edit the user and resend.

**"Managers can only manage waiters, cashiers, supervisors and kitchen staff"**
A Manager tried to change another Manager or an Admin. An Admin has to do it.

**"Only a Super Admin can create or manage Admin accounts"**
An Admin tried to add or change an Admin. The Super Admin has to.

**"Please verify your email before logging in"**
Open the invitation or verification email and use its link. If it can't be found, use **Forgot password**
on the sign-in page: setting a new password from that email also verifies the address. The reset link
works for 1 hour.

**Can't add any more users**
The plan's user limit. Upgrade, or remove someone who's left.

## Internal notes (not for customers)

- `api/src/modules/users/users.service.ts`: `assertCanManageAccount`, `assertRoleMatchesModule`, user
  limit, PIN uniqueness, soft delete (`isActive: false`).
- PIN login: `api/src/modules/auth/auth.service.ts` `pinLogin`; 5 attempts, 5-minute lockout, kept in
  memory per organization (resets on deploy).
- The device's business is stored in the browser (`client/src/lib/deviceOrgContext.ts`), set on every
  email/password sign-in.
- Staff can belong to more than one business ("Managed from their own organization" on the Users page);
  their PIN at each business follows the roles they hold there.
</article>

<article path="articles/year-in-review.md">
---
sources:
  - api/src/modules/wrapped/**
  - api/src/modules/year-review/**
  - client/src/pages/wrapped/**
  - client/src/pages/year-review/**
  - client/src/pages/settings/WrappedSettingsPage.tsx
---

# Year in review (for the owner and for regulars)

Status: live, **restaurants only** ("Year in review is for restaurants"). WhatsApp sending for regulars is
switched on in production (`WHATSAPP_WRAPPED`). Verified against code; not yet clicked through in the app.

There are two separate things:

1. **Your year in review**: the owner's own story of the year.
2. **Regulars' year in review**: a short story for each regular customer, shared by link or WhatsApp.

## Who can do what

| Action | Who |
|---|---|
| **Your year in review** (`/year-in-review`) | Admin and Super Admin |
| Switch on, build and send regulars' reviews (Settings → **Year in review**) | Admin and Super Admin |

## Your year in review (owner)

**Watch your year** plays a story of the year: sales, best month and weekday, top dishes and drinks, the dish
that grew most on last year, new and returning customers, and how many orders each team member took.

- A day runs until **5am**, so a late-night order counts on the evening it started.
- Cheap add-ons (packs, cups, water, under ₦1,500) are left out of top dishes.
- Customers saved with only a phone number have no name to show.
- **Include sales in the pictures I share**: off keeps money out of images saved for sharing.

## Regulars' year in review

Each regular with **at least 3 separate visit days** in the year gets a personal story: how often they came,
their favourite dishes and drinks, favourite day and time, longest weekly streak, and, if it flatters them,
"top X%" of guests (only for the top 25%, and only when the restaurant has at least 20 such customers).
**It never shows any money.**

### Steps (Settings → Year in review)

1. **Let my regulars see their year**: the switch. Off turns every link off ("Year in review is off. Every
   link is now switched off.").
2. **Build**: creates a review for every regular with 3 or more visits ("No reviews yet. Press Build…").
   Building again refreshes them.
3. **Try it on yourself**: **Send a test to me** sends a sample to the owner's WhatsApp.
4. **Send on WhatsApp**: to everyone, or one diner (**Send it to this number**), or copy a diner's link
   (**Use this diner's link**).
5. **How it's going**: how many were **Sent on WhatsApp**, **Opened**, **Watched to the end**, **Shared it**,
   and **Tapped Powered by TariOne**.

A single diner's link can be switched off (revoked).

### Who gets a WhatsApp message

Only diners who **agreed to receive messages** (recorded by staff, see `loyalty.md`) and have a valid phone
number. Nothing is sent automatically: the owner presses Send. Messages that can't go out within 48 hours
are dropped rather than sent late. Demo businesses never message customers.

## Troubleshooting

**A regular didn't get a review**
They need 3 or more separate days with an order on their customer profile this year. Orders without the
customer attached don't count. Press Build again after attaching them.

**A regular didn't get the WhatsApp message**
No message consent, no valid number, or they replied STOP. Copy their link and share it another way.

**"No one to send to"**
No regular has both a review and message consent.

**"WhatsApp sending isn't switched on yet."**
WhatsApp sending is off for the platform. Share links instead, and **escalate** if it should be on.

**The link says "Not found"**
Year in review was switched off, or that diner's link was revoked.

## Internal notes (not for customers)

- Diner reviews: `api/src/modules/wrapped/` (`MIN_VISITS` 3, `MIN_ITEM_PRICE_NGN` 1500, trading day from
  05:00, sender batches 20 per org and 100 per run, 48 h stale). Owner review: `api/src/modules/year-review/`.
- Gated by `LOYALTY_CONFIGURE` (Admin) for the settings, `YEAR_IN_REVIEW_VIEW` (Admin) for the owner page.
</article>

<article path="generated/error-glossary.md">
# Error glossary

<!-- Generated by scripts/kb/generate-kb.mjs. Do not edit by hand: change the code or docs/kb/explanations/*.json, then run `node scripts/kb/generate-kb.mjs`. -->

Every error message the API sends back, grouped by area. Most are shown to the user as a message on screen. `{…}` marks a part filled in at run time. "Meaning and fix" comes from `docs/kb/explanations/errors.json`, keyed by the code when there is one (`code:APPROVAL_REQUIRED`), otherwise by the message text exactly as shown here.

Status: 400 bad request, 401 not signed in, 403 not allowed, 404 not found, 409 conflict.

480 messages; 10 have a meaning and fix.

## ai

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| AI features are not configured on this environment (DEEPSEEK_API_KEY missing) | 503 |  |  | `modules/ai/ai.service.ts` |

## auth

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Account is deactivated | 401 |  |  | `modules/auth/auth.service.ts` |
| Invalid PIN | 401 |  |  | `modules/auth/auth.service.ts` |
| Invalid email or password | 401 |  |  | `modules/auth/auth.service.ts` |
| Invalid or expired reset link | 400 |  |  | `modules/auth/auth.service.ts` |
| Invalid token | 400 |  |  | `modules/auth/auth.service.ts` |
| Invalid token type | 400 |  |  | `modules/auth/auth.service.ts` |
| Invalid verification token | 400 |  |  | `modules/auth/auth.service.ts` |
| Not in a "View as" session | 400 |  |  | `modules/auth/impersonation.controller.ts` |
| Organization name already taken | 409 |  |  | `modules/auth/auth.service.ts` |
| Organization not found | 404 |  |  | `modules/auth/auth.service.ts` |
| Platform admin access required | 401 |  |  | `modules/auth/auth.service.ts` |
| Please check your email for an activation link to set your password | 401 |  |  | `modules/auth/auth.service.ts` |
| Please verify your email before logging in | 401 |  |  | `modules/auth/auth.service.ts` |
| This "View as" session has ended or expired | 401 |  |  | `modules/auth/strategies/jwt.strategy.ts` |
| This invitation link has expired. Please ask your admin to resend the invite. | 400 |  |  | `modules/auth/auth.service.ts` |
| This reset link has already been used | 400 |  |  | `modules/auth/auth.service.ts` |
| This reset link has expired. Please request a new one. | 400 |  |  | `modules/auth/auth.service.ts` |
| This token has already been used | 400 |  |  | `modules/auth/auth.service.ts` |
| This verification link has expired. Please request a new one. | 400 |  |  | `modules/auth/auth.service.ts` |
| Too many attempts — try again in a few minutes | 401 |  |  | `modules/auth/auth.service.ts` |
| User not found | 400 |  |  | `modules/auth/auth.service.ts` |
| User not found or inactive | 401 |  |  | `modules/auth/auth.service.ts` |
| User not found, inactive, or no longer a member of this organization | 401 |  |  | `modules/auth/strategies/jwt.strategy.ts` |
| Verify your email address before creating another organization | 403 |  |  | `modules/auth/auth.service.ts` |
| You already have an account with this email. Sign in, then use "New organization" in the menu under your name to add another business. | 409 |  |  | `modules/auth/auth.service.ts` |
| You can't create an organization while viewing as another org | 403 |  |  | `modules/auth/auth.service.ts` |
| You do not have access to this organization | 401 |  |  | `modules/auth/auth.service.ts` |
| Your account uses Google Sign-In. We've emailed you a link to set a password. | 401 |  |  | `modules/auth/auth.service.ts` |
| Your setup access to this business has ended | 403 |  |  | `modules/auth/auth.service.ts` |

## clients

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Client not found | 404 |  |  | `modules/clients/clients.service.ts` |

## collection

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| "{locked.name}" is locked, so its credits can no longer be revoked | 409 |  |  | `modules/collection/collection.service.ts` |
| A locked period cannot be changed | 409 |  |  | `modules/collection/collection.service.ts` |
| Collection period not found | 404 |  |  | `modules/collection/collection.service.ts` |
| Credit not found | 404 |  |  | `modules/collection/collection.service.ts` |
| End date must not be before the start date | 400 |  |  | `modules/collection/collection.service.ts` |
| Invalid date | 400 |  |  | `modules/collection/collection.service.ts` |
| Organization not found | 404 |  |  | `modules/collection/collection.service.ts` |
| Reward threshold must be at least the minimum | 400 |  |  | `modules/collection/collection.service.ts` |
| Staff member not found | 404 |  |  | `modules/collection/collection.service.ts` |
| These dates overlap the existing period "{clash.name}" | 409 |  |  | `modules/collection/collection.service.ts` |
| This credit is already revoked | 409 |  |  | `modules/collection/collection.service.ts` |
| This period has not ended yet — it can be locked from the day after its end date | 409 |  |  | `modules/collection/collection.service.ts` |

## common

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| A request with this clientRequestId is already being processed — retry shortly | 409 |  |  | `common/idempotent.ts` |
| Invoicing-only is no longer offered — use POS + Invoicing (BOTH) instead | 400 |  |  | `common/org-modules.ts` |

## common/guards

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| (text set at run time) | 403 | `OWNER_ONLY` |  | `common/guards/setup-access.guard.ts` |
| Invalid or expired token | 401 |  |  | `common/guards/jwt-auth.guard.ts` |
| Organization not found | 403 |  |  | `common/guards/module.guard.ts`, `common/guards/plan.guard.ts`, `common/guards/subscription-read-only.guard.ts` |
| Platform admin access required | 403 |  |  | `common/guards/platform-admin.guard.ts` |
| Platform manager access required | 403 |  |  | `common/guards/platform-manager.guard.ts` |
| This action requires one of the following roles: {requiredRoles.join(', ')} | 403 |  |  | `common/guards/roles.guard.ts` |
| This feature requires a {requiredPlans[0]} plan or higher | 403 | `PLAN_UPGRADE_REQUIRED` |  | `common/guards/plan.guard.ts` |
| This feature requires the {requiredModules[0]} module | 403 | `MODULE_NOT_ENABLED` |  | `common/guards/module.guard.ts` |
| User not found | 403 |  |  | `common/guards/module.guard.ts`, `common/guards/plan.guard.ts`, `common/guards/roles.guard.ts` |
| You're viewing this organization in read-only mode. Changes aren't allowed. | 403 | `IMPERSONATION_READ_ONLY` |  | `common/guards/impersonation-read-only.guard.ts` |
| Your subscription has expired. The system is in read-only mode. Please renew your subscription to perform this action. | 403 | `SUBSCRIPTION_EXPIRED_READ_ONLY` | The subscription or trial has ended, so nothing can be saved, including orders and payments. An admin renews under Billing & Plans; saving works again within about 30 seconds. | `common/guards/subscription-read-only.guard.ts` |

## customers

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| (text set at run time) | 400 | `PHONE_INVALID` |  | `modules/customers/phone-capture.service.ts` |
| A customer with this phone number already exists | 409 |  |  | `modules/customers/phone-capture.service.ts` |
| Add a phone number first | 400 |  |  | `modules/customers/customers.service.ts` |
| Collected by must be an active staff member of this organization | 400 |  |  | `modules/customers/phone-capture.service.ts` |
| Customer already exists | 409 | `PHONE_EXISTS` |  | `modules/customers/phone-capture.service.ts` |
| Customer not found | 404 |  |  | `modules/customers/customers.service.ts`, `modules/customers/phone-capture.service.ts` |
| Link to a customer you added, not another one from a transfer | 400 |  |  | `modules/customers/customers.service.ts` |
| Only a customer added from a transfer, with no phone number or wallet history, can be linked | 400 |  |  | `modules/customers/customers.service.ts` |
| Pick a different customer | 400 |  |  | `modules/customers/customers.service.ts` |
| This customer has just been linked or removed | 400 |  |  | `modules/customers/customers.service.ts` |
| capturedAt is outside the allowed window | 400 |  |  | `modules/customers/phone-capture.service.ts` |

## delivery-areas

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Choose one price for {name} | 400 |  |  | `modules/delivery-areas/delivery-areas.service.ts` |
| Delivery area not found | 404 |  |  | `modules/delivery-areas/delivery-areas.service.ts` |
| Enter the name of the area | 400 |  |  | `modules/delivery-areas/delivery-areas.service.ts` |
| You already have an area with that name | 409 |  |  | `modules/delivery-areas/delivery-areas.service.ts` |

## demo

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| A demo reset is already running | 400 |  |  | `modules/demo/demo-seed.service.ts` |
| A pharmacy demo reset is already running | 400 |  |  | `modules/demo/pharmacy-seed.service.ts` |
| A supermarket demo reset is already running | 400 |  |  | `modules/demo/supermarket-seed.service.ts` |
| Demo admin login is missing — run a demo reset | 400 |  |  | `modules/demo/demo-seed.service.ts` |
| Demo organization not created yet — call POST /platform/demo/reset | 404 |  |  | `modules/demo/demo.controller.ts` |
| Demo pharmacy admin login is missing — run a pharmacy demo reset | 400 |  |  | `modules/demo/pharmacy-seed.service.ts` |
| Demo pharmacy not created yet — call POST /platform/demo/pharmacy/reset | 404 |  |  | `modules/demo/pharmacy.controller.ts` |
| Demo supermarket admin login is missing — run a supermarket demo reset | 400 |  |  | `modules/demo/supermarket-seed.service.ts` |
| Demo supermarket not created yet — call POST /platform/demo/supermarket/reset | 404 |  |  | `modules/demo/supermarket.controller.ts` |
| Organization {existing.id} has the demo slug but is not a test account — refusing to reset it | 400 |  |  | `modules/demo/demo-seed.service.ts`, `modules/demo/pharmacy-seed.service.ts`, `modules/demo/supermarket-seed.service.ts` |
| {DEMO_ADMIN_EMAIL} already belongs to another organization | 400 |  |  | `modules/demo/demo-seed.service.ts` |
| {PHARMACY_ADMIN_EMAIL} already belongs to another organization | 400 |  |  | `modules/demo/pharmacy-seed.service.ts` |
| {SUPERMARKET_ADMIN_EMAIL} already belongs to another organization | 400 |  |  | `modules/demo/supermarket-seed.service.ts` |
| {email} already belongs to another organization | 400 |  |  | `modules/demo/pharmacy-seed.service.ts`, `modules/demo/supermarket-seed.service.ts` |

## expenses

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Category not found | 404 |  |  | `modules/expenses/expenses.service.ts` |
| Category with this name already exists | 409 |  |  | `modules/expenses/expenses.service.ts` |
| Expense not found | 404 |  |  | `modules/expenses/expenses.service.ts` |
| Vendor not found | 404 |  |  | `modules/expenses/expenses.service.ts` |

## feed

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Accounting feed is not configured | 503 |  |  | `modules/feed/accounting-feed.guard.ts` |
| Invalid or missing accounting feed token | 401 |  |  | `modules/feed/accounting-feed.guard.ts` |

## google-sheets

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Google Sheets credentials are not configured | 500 |  |  | `modules/google-sheets/google-sheets.service.ts` |

## group-dashboard

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| All businesses is not available while viewing as another business | 403 |  |  | `modules/group-dashboard/group-dashboard.controller.ts` |

## held-sales

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Customer not found | 400 |  |  | `modules/held-sales/held-sales.service.ts` |
| Held sale not found | 404 |  |  | `modules/held-sales/held-sales.service.ts` |
| One or more items in this cart no longer exist | 400 |  |  | `modules/held-sales/held-sales.service.ts` |
| There are already {MAX_HELD_PER_ORG} held sales — recall or discard some before holding another | 400 |  |  | `modules/held-sales/held-sales.service.ts` |
| This sale has already been picked up at another till | 409 |  |  | `modules/held-sales/held-sales.service.ts` |
| This sale has already been picked up or discarded | 409 |  |  | `modules/held-sales/held-sales.service.ts` |

## inventory

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| An inventory item with this barcode already exists | 409 |  |  | `modules/inventory/inventory.service.ts` |
| An inventory item with this name already exists | 409 |  |  | `modules/inventory/inventory.service.ts` |
| CSV header must include a "name" column | 400 |  |  | `modules/inventory/inventory.service.ts` |
| CSV must have a header row and at least one data row | 400 |  |  | `modules/inventory/inventory.service.ts` |
| Cannot delete an inventory item with active reservations. Cancel the related invoices first. | 400 |  |  | `modules/inventory/inventory.service.ts` |
| Cannot reduce stock below 0. Current stock: {currentOnHand} | 400 |  |  | `modules/inventory/inventory.service.ts` |
| Inventory item not found | 404 |  |  | `modules/inventory/inventory.service.ts` |
| No file uploaded | 400 |  |  | `modules/inventory/inventory.controller.ts` |
| No item found for this barcode | 404 |  |  | `modules/inventory/inventory.service.ts` |

## invoice-collections

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| No pending reminder with that id | 404 |  |  | `modules/invoice-collections/invoice-collections.service.ts` |
| Reminder not found | 404 |  |  | `modules/invoice-collections/invoice-collections.service.ts` |

## invoices

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| A service item with this name already exists | 409 |  |  | `modules/invoices/invoices.service.ts` |
| Cannot cancel an invoice that has received payment | 400 |  |  | `modules/invoices/invoices.service.ts` |
| Cannot delete an invoice that has received payment | 400 |  |  | `modules/invoices/invoices.service.ts` |
| Client does not have an email address | 400 |  |  | `modules/invoices/invoices.service.ts` |
| Client has not opted in to WhatsApp messages | 400 |  |  | `modules/invoices/invoices.service.ts` |
| Client not found | 404 |  |  | `modules/invoices/invoices.service.ts` |
| Installment percentages must add up to 100% (got {totalPercentage}%) | 400 |  |  | `modules/invoices/invoices.service.ts` |
| Invoice is not in draft status | 400 |  |  | `modules/invoices/invoices.service.ts` |
| Invoice not found | 404 |  |  | `modules/invoices/invoice-write-off.service.ts`, `modules/invoices/invoices.service.ts` |
| Menu item not found | 400 |  |  | `modules/invoices/invoices.service.ts` |
| Nothing has been paid on this invoice. Cancel it instead. | 400 |  |  | `modules/invoices/invoice-write-off.service.ts` |
| Only an invoice that has been sent and still has a balance can be written off | 400 |  |  | `modules/invoices/invoice-write-off.service.ts` |
| Only draft invoices can be deleted | 403 |  |  | `modules/invoices/invoices.service.ts` |
| Only draft invoices can be edited | 403 |  |  | `modules/invoices/invoices.service.ts` |
| Reminders can only be sent for SENT or OVERDUE invoices | 400 |  |  | `modules/invoices/invoices.service.ts` |
| Service item not found | 404 |  |  | `modules/invoices/invoices.service.ts` |
| Short link has expired | 404 |  |  | `modules/invoices/invoices.service.ts` |
| Short link not found | 404 |  |  | `modules/invoices/invoices.service.ts` |
| The amount must be between 0.01 and the balance of {balance} | 400 |  |  | `modules/invoices/invoice-write-off.service.ts` |
| The invoice changed while you were writing it off. Please try again. | 409 |  |  | `modules/invoices/invoice-write-off.service.ts` |
| This invoice has no balance to write off | 400 |  |  | `modules/invoices/invoice-write-off.service.ts` |
| This invoice is cancelled | 400 |  |  | `modules/invoices/invoice-write-off.service.ts` |
| This write-off has already been reversed | 400 |  |  | `modules/invoices/invoice-write-off.service.ts` |
| Write-off not found | 404 |  |  | `modules/invoices/invoice-write-off.service.ts` |
| Your {effectivePlan} plan allows up to {limits.maxInvoicesPerMonth} invoices per month. Please upgrade to create more. | 403 | `INVOICE_LIMIT_REACHED` |  | `modules/invoices/invoices.service.ts` |

## leaderboard

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Organization not found | 404 |  |  | `modules/leaderboard/leaderboard.service.ts` |

## loyalty

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| "{d.name}" needs at least one item or category | 400 |  |  | `modules/loyalty/loyalty.service.ts` |
| (text set at run time) | 400 | `PHONE_INVALID` |  | `modules/loyalty/loyalty.service.ts` |
| A discount category is not one of this organization's categories | 400 |  |  | `modules/loyalty/loyalty.service.ts` |
| A discount item is not on this organization's menu | 400 |  |  | `modules/loyalty/loyalty.service.ts` |
| A reward item is not on this organization's menu | 400 |  |  | `modules/loyalty/loyalty.service.ts` |
| Add at least one reward before switching loyalty on | 400 |  |  | `modules/loyalty/loyalty.service.ts` |
| Confirm the customer agrees to receive loyalty offers and rewards | 400 | `LOYALTY_CONSENT_REQUIRED` |  | `modules/loyalty/loyalty.service.ts` |
| Customer not found | 404 |  |  | `modules/loyalty/loyalty.service.ts` |
| Dates must be YYYY-MM-DD | 400 |  |  | `modules/loyalty/loyalty.reports.service.ts` |
| Enter the customer's name | 400 | `LOYALTY_NAME_REQUIRED` |  | `modules/loyalty/loyalty.service.ts` |
| Enter the customer's phone number | 400 |  |  | `modules/loyalty/loyalty.service.ts` |
| Loyalty is not switched on | 400 | `LOYALTY_OFF` |  | `modules/loyalty/loyalty.service.ts` |
| Loyalty is only available for restaurant organizations | 400 |  |  | `modules/loyalty/loyalty.service.ts` |
| Member discount not found | 404 |  |  | `modules/loyalty/loyalty.service.ts` |
| Message not found | 404 |  |  | `modules/loyalty/loyalty.service.ts` |
| Reward rule not found | 404 |  |  | `modules/loyalty/loyalty.service.ts` |
| The start date is after the end date | 400 |  |  | `modules/loyalty/loyalty.reports.service.ts` |

## menu

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| A menu category with this name already exists | 409 |  |  | `modules/menu/menu.service.ts` |
| A menu item with this name already exists | 409 |  |  | `modules/menu/menu.service.ts` |
| An item cannot be its own takeout pack | 400 |  |  | `modules/menu/menu.service.ts` |
| Menu category not found | 404 |  |  | `modules/menu/menu.service.ts` |
| Menu item not found | 404 |  |  | `modules/menu/menu.service.ts` |
| One or more inventory items not found | 404 |  |  | `modules/menu/menu.service.ts` |
| One or more menu categories not found | 404 |  |  | `modules/menu/menu.service.ts` |
| That takeout pack is not on your menu | 400 |  |  | `modules/menu/menu.service.ts` |

## moniepoint

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Connect Moniepoint first. | 400 |  |  | `modules/moniepoint/missed-notifications.service.ts` |
| Failed to communicate with Moniepoint | 500 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| Invalid JSON payload | 400 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| MONIEPOINT_WEBHOOK_BASE_URL is not configured for this environment | 500 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| Moniepoint POS is not set up for this organization | 400 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| Moniepoint didn't answer. Try again shortly. | 400 |  |  | `modules/moniepoint/missed-notifications.service.ts` |
| Moniepoint refused the request: {data?.message \|\| response.status} | 400 |  |  | `modules/moniepoint/missed-notifications.service.ts` |
| Moniepoint rejected this API key ({reason}).{hint} | 400 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| No Moniepoint business is selected for this organization. Click Change Credentials, re-enter your API key and pick your business. | 400 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| Order not found | 404 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| Organization not found | 404 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| Pick up to {MAX_DAYS} days, with the first date before the last. | 400 |  |  | `modules/moniepoint/missed-notifications.service.ts` |
| That business is not linked to this API key. Pick one of the businesses listed for it. | 400 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| This API key is valid but has no Moniepoint businesses linked to it. | 400 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| This payment has just been applied by someone else | 400 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| This transfer is already {transfer.status.toLowerCase()} | 400 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| Unreconciled transfer not found | 404 |  |  | `modules/moniepoint/moniepoint.service.ts` |
| {business.businessName} is already connected to another Tarione organization. | 400 |  |  | `modules/moniepoint/moniepoint.service.ts` |

## online-ordering

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| "{dish.name}" is currently unavailable | 400 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| Accept the order first, or it has already been marked | 400 |  |  | `modules/online-ordering/online-order-desk.service.ts` |
| An item is no longer on the menu | 400 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| Choose your delivery area | 400 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| Enter a delivery address | 400 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| Enter your name | 400 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| Nothing to refund on this order | 400 |  |  | `modules/online-ordering/online-order-desk.service.ts` |
| Online order not found | 404 |  |  | `modules/online-ordering/online-order-desk.service.ts` |
| Online ordering is for restaurants | 400 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| Online orders are taken from {settings.opensAt} to {settings.closesAt} | 400 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| Order not found | 404 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| Set up Paystack before switching on online ordering | 400 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| This checkout can no longer be used. Start the order again. | 409 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| This order has already been handled | 400 |  |  | `modules/online-ordering/online-order-desk.service.ts` |
| This order is already being placed | 409 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| This restaurant is not taking online orders | 404 |  |  | `modules/online-ordering/online-ordering.service.ts` |
| {delivery ? 'Delivery' : 'Pickup'} is not available | 400 |  |  | `modules/online-ordering/online-ordering.service.ts` |

## order-types

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| "{name}" is not a valid order type for this organization | 400 |  |  | `modules/order-types/order-types.service.ts` |
| An order type with this name already exists | 409 |  |  | `modules/order-types/order-types.service.ts` |
| No active order type is configured to require a table | 400 |  |  | `modules/order-types/order-types.service.ts` |
| Order type not found | 404 |  |  | `modules/order-types/order-types.service.ts` |

## orders

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| "{dto.paymentMethod}" is not a valid payment method for this organization | 400 |  |  | `modules/orders/orders.service.ts` |
| "{inventoryItem.name}" is not set up for direct sale (no sell price) | 400 |  |  | `modules/orders/orders.service.ts` |
| "{item.itemName}" is a free loyalty reward and can't be returned | 400 |  |  | `modules/orders/sale-returns.service.ts` |
| "{item.itemName}" is a loyalty reward and cannot be moved | 400 |  |  | `modules/orders/orders.service.ts` |
| "{menuItem.name}" is currently unavailable | 400 |  |  | `modules/orders/orders.service.ts` |
| A customer must be attached to the order to pay from their wallet | 400 |  |  | `modules/orders/orders.service.ts` |
| A loyalty reward item is always quantity 1 | 400 |  |  | `modules/orders/orders.service.ts` |
| A paid order can only be changed on the same business day | 400 | `PAID_ORDER_LOCKED` |  | `modules/orders/orders.service.ts` |
| A receipt can only be emailed once the order is paid | 400 |  |  | `modules/orders/orders.controller.ts` |
| A supervisor or manager needs to approve this with their PIN | 403 | `APPROVAL_REQUIRED` | A cashier tried to void, discount or remove an item. A supervisor or manager types their PIN to approve it. | `modules/orders/orders.service.ts` |
| Amount exceeds the remaining balance of {remaining} | 400 |  | The payment entered is more than what's left on the bill. Enter the remaining amount or less. | `modules/orders/orders.service.ts` |
| An order can't be a duplicate of itself | 400 |  |  | `modules/orders/duplicate-orders.service.ts` |
| An order with a discount applied cannot be merged — clear the discount first | 400 |  |  | `modules/orders/orders.service.ts` |
| Approval required | 403 |  |  | `modules/orders/orders.service.ts` |
| Attach a loyalty member to the order first | 400 | `NOT_A_MEMBER` |  | `modules/orders/orders.service.ts` |
| Attach the loyalty member to the order first | 400 | `REWARD_NO_CUSTOMER` |  | `modules/orders/orders.service.ts` |
| Cannot add items to a {order.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot cancel a {order.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot change customer on a cancelled or merged order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot change delivery on a {order.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot change notes on a cancelled or merged order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot change the discount on a {order.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot change the type of a cancelled or merged order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot change waiter on a cancelled or merged order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot close a {order.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot discount a {order.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot edit an item once the kitchen has started on it | 400 |  | The kitchen or bar marked the item as started. To take it off, void the order, or ask the kitchen whether it can be stopped. | `modules/orders/orders.service.ts` |
| Cannot edit items on a {order.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot mark a {order.status.toLowerCase()} order as awaiting payment | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot merge a {source.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot merge an order into itself | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot merge into a {destination.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot move items off a {source.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot move items onto a {destination.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot move items to the same order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot move {moveQty} of "{item.itemName}" — only {fullQty} available | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot move {moveQty} of "{item.itemName}" — only {fullQty} on the order | 400 |  |  | `modules/orders/orders.service.ts` |
| Cannot redeem a reward on a {order.status.toLowerCase()} order | 400 |  |  | `modules/orders/orders.service.ts` |
| Catalog item {item.inventoryItemId} not found | 404 |  |  | `modules/orders/orders.service.ts` |
| Customer not found | 404 |  |  | `modules/orders/orders.service.ts` |
| Delivery area not found | 404 |  |  | `modules/orders/orders.service.ts` |
| Destination order is no longer available | 400 |  |  | `modules/orders/orders.service.ts` |
| Destination order not found | 404 |  |  | `modules/orders/orders.service.ts` |
| Discount cannot exceed the order subtotal | 400 |  |  | `modules/orders/orders.service.ts` |
| Duplicate item in move request | 400 |  |  | `modules/orders/orders.service.ts` |
| Duplicate item in return | 400 |  |  | `modules/orders/sale-returns.service.ts` |
| Each order item must set exactly one of menuItemId or inventoryItemId | 400 |  |  | `modules/orders/orders.service.ts` |
| Give a reason for changing the customer on a paid order | 400 | `REASON_REQUIRED` |  | `modules/orders/orders.service.ts` |
| Items can only be moved off an order paid entirely from one wallet | 400 |  |  | `modules/orders/orders.service.ts` |
| Items can only be moved within {MOVE_TO_CUSTOMER_WINDOW_DAYS} days of the order being paid | 400 |  |  | `modules/orders/orders.service.ts` |
| Loyalty is not switched on | 400 | `LOYALTY_OFF` |  | `modules/orders/orders.service.ts` |
| Menu item not found | 404 |  |  | `modules/orders/orders.service.ts` |
| Menu item {item.menuItemId} not found | 404 |  |  | `modules/orders/orders.service.ts` |
| None of the items on this order qualify for a member discount | 400 | `NO_ELIGIBLE_ITEMS` |  | `modules/orders/orders.service.ts` |
| Nothing with a price was selected | 400 |  |  | `modules/orders/orders.service.ts`, `modules/orders/sale-returns.service.ts` |
| One or more items were not found on this order | 404 |  |  | `modules/orders/orders.service.ts` |
| One or more items were not found on this sale | 404 |  |  | `modules/orders/sale-returns.service.ts` |
| Only a paid order can have items moved to another customer | 400 |  |  | `modules/orders/orders.service.ts` |
| Only a paid sale can have items returned | 400 |  |  | `modules/orders/sale-returns.service.ts` |
| Only {reward.rule.maxPerOrder} {reward.rule.name} can be used on one order | 400 | `REWARD_LIMIT` |  | `modules/orders/orders.service.ts` |
| Order has no customer to reassign the payment from | 400 |  |  | `modules/orders/orders.service.ts` |
| Order is already attributed to this customer | 400 |  |  | `modules/orders/orders.service.ts` |
| Order is already fully paid | 400 |  |  | `modules/orders/orders.service.ts` |
| Order item not found | 404 |  |  | `modules/orders/orders.service.ts` |
| Order not found | 404 |  |  | `modules/orders/duplicate-orders.service.ts`, `modules/orders/orders.service.ts`, `modules/orders/sale-returns.service.ts` |
| Order to merge not found | 404 |  |  | `modules/orders/orders.service.ts` |
| Order was already closed or cancelled | 400 |  |  | `modules/orders/orders.service.ts` |
| Organization not found | 404 |  |  | `modules/orders/orders.service.ts` |
| Percentage discount cannot exceed 100% | 400 |  |  | `modules/orders/orders.service.ts` |
| Quantity to move for "{item.itemName}" must be greater than zero | 400 |  |  | `modules/orders/orders.service.ts` |
| Refund by {refundMethod}: this sale wasn't paid that way. Pick one of: {[...usable].join(', ')} | 400 |  |  | `modules/orders/sale-returns.service.ts` |
| Remove the loyalty reward items before changing the customer | 400 | `ORDER_HAS_REWARDS` |  | `modules/orders/orders.service.ts` |
| Remove the member discount before changing the customer | 400 | `ORDER_HAS_MEMBER_DISCOUNT` |  | `modules/orders/orders.service.ts` |
| Return not found | 404 |  |  | `modules/orders/sale-returns.service.ts` |
| Returns are for retail sales | 400 |  |  | `modules/orders/sale-returns.service.ts` |
| Reward not found | 404 |  |  | `modules/orders/orders.service.ts` |
| Say why this order is a duplicate | 400 |  |  | `modules/orders/duplicate-orders.service.ts` |
| Store credit needs a customer on the sale. Attach one first, or refund another way | 400 |  |  | `modules/orders/sale-returns.service.ts` |
| Table not found | 404 |  |  | `modules/orders/orders.service.ts` |
| That PIN doesn't belong to a supervisor or manager | 403 | `APPROVAL_PIN_INVALID` | The PIN is wrong, or belongs to someone below Supervisor. Approval PINs are set on the Users page. | `modules/orders/orders.service.ts` |
| That is more than was paid for this sale | 400 |  |  | `modules/orders/sale-returns.service.ts` |
| That item is not one this reward can be used for | 400 | `REWARD_ITEM_NOT_ELIGIBLE` |  | `modules/orders/orders.service.ts` |
| That order already has a payment recorded — cannot merge it | 400 |  |  | `modules/orders/orders.service.ts` |
| That order already has a payment recorded — cannot move items onto it | 400 |  |  | `modules/orders/orders.service.ts` |
| That order has a delivery fee — remove it first, then add it to this order | 400 |  |  | `modules/orders/orders.service.ts` |
| That order has a discount applied — clear it before moving items onto it | 400 |  |  | `modules/orders/orders.service.ts` |
| That order is no longer available to merge | 400 |  |  | `modules/orders/orders.service.ts` |
| That reward belongs to a different customer | 400 | `REWARD_WRONG_CUSTOMER` |  | `modules/orders/orders.service.ts` |
| That reward is no longer available | 409 | `REWARD_UNAVAILABLE` |  | `modules/orders/orders.service.ts` |
| That reward was just used | 409 | `REWARD_UNAVAILABLE` |  | `modules/orders/orders.service.ts` |
| The final total cannot be lower than the delivery fee | 400 |  |  | `modules/orders/orders.service.ts` |
| The final total must be lower than the bill before any discount | 400 |  |  | `modules/orders/orders.service.ts` |
| The original order must be a paid order | 400 |  |  | `modules/orders/duplicate-orders.service.ts` |
| The two orders have different totals, so one is not a duplicate of the other | 400 |  |  | `modules/orders/duplicate-orders.service.ts` |
| The two orders must be within {DUPLICATE_MATCH_WINDOW_HOURS} hours of each other | 400 |  |  | `modules/orders/duplicate-orders.service.ts` |
| These items are already on this customer | 400 |  |  | `modules/orders/orders.service.ts` |
| This customer is not a loyalty member | 400 | `NOT_A_MEMBER` |  | `modules/orders/orders.service.ts` |
| This is {owner}'s table. Ask {owner} or a supervisor to make changes. | 403 |  |  | `modules/orders/orders.service.ts` |
| This item has already been served and can no longer change status | 400 |  |  | `modules/orders/orders.service.ts` |
| This order already has a payment recorded — cannot change its delivery | 400 |  |  | `modules/orders/orders.service.ts` |
| This order already has a payment recorded — cannot change its discount | 400 |  |  | `modules/orders/orders.service.ts` |
| This order already has a payment recorded — cannot edit its items | 400 |  |  | `modules/orders/orders.service.ts` |
| This order already has a payment recorded — cannot merge into it | 400 |  |  | `modules/orders/orders.service.ts` |
| This order already has a payment recorded — cannot move items off it | 400 |  |  | `modules/orders/orders.service.ts` |
| This order can no longer be undone here. Ask a supervisor to void it. | 403 | `UNDO_NOT_AVAILABLE` | The undo window has passed, the kitchen has started, something was paid, or someone else added items. A supervisor voids the order instead. | `modules/orders/orders.service.ts` |
| This order has a delivery fee — remove it before moving everything off | 400 |  |  | `modules/orders/orders.service.ts` |
| This order has a discount applied — clear it before adding items | 400 |  | Remove the discount, add the items, then apply the discount again. | `modules/orders/orders.service.ts` |
| This order has a discount applied — clear it before editing items | 400 |  |  | `modules/orders/orders.service.ts` |
| This order has a discount applied — clear it before moving items off it | 400 |  |  | `modules/orders/orders.service.ts` |
| This order has a discount — items cannot be moved off it | 400 |  |  | `modules/orders/orders.service.ts` |
| This order has been accepted. Ask a supervisor to cancel it. | 403 |  |  | `modules/orders/orders.service.ts` |
| This order has more than one wallet charge against the current customer — reassign it manually | 400 |  |  | `modules/orders/orders.service.ts` |
| This order has no customer to move items from | 400 |  |  | `modules/orders/orders.service.ts` |
| This order has no member discount | 400 |  |  | `modules/orders/orders.service.ts` |
| This order is no longer available | 400 |  |  | `modules/orders/orders.service.ts` |
| This order is no longer available to merge into | 400 |  |  | `modules/orders/orders.service.ts` |
| This order just changed — try again | 400 |  |  | `modules/orders/orders.service.ts` |
| This order was just changed — reload it and try again | 400 |  |  | `modules/orders/orders.service.ts` |
| This order was not paid from a wallet — nothing to reassign | 400 |  |  | `modules/orders/orders.service.ts` |
| To move the whole order to another customer, use Reassign Payment | 400 |  |  | `modules/orders/orders.service.ts` |
| Too many wrong PINs — try again in a few minutes | 403 | `APPROVAL_LOCKED` | Too many wrong approval PINs from this cashier. Wait a few minutes and try again. | `modules/orders/orders.service.ts` |
| Use the Paystack checkout endpoint to close an order with PAYSTACK | 400 |  |  | `modules/orders/orders.service.ts` |
| User not found | 404 |  |  | `modules/orders/orders.service.ts` |
| Waiter not found | 404 |  |  | `modules/orders/orders.service.ts` |
| We could not send the email. Please try again. | 503 |  |  | `modules/orders/orders.controller.ts` |
| clientRequestId is required to close an order | 400 |  |  | `modules/orders/orders.service.ts` |
| customerEmail is required to initialize a Paystack checkout | 400 |  |  | `modules/orders/orders.controller.ts` |
| tableId is required for a new {newOrderSource} order | 400 |  |  | `modules/orders/orders.service.ts` |
| tableId is required for {source} orders | 400 |  |  | `modules/orders/orders.service.ts` |
| tableId is required when switching an order to {dto.source} | 400 |  |  | `modules/orders/orders.service.ts` |
| {tableName} already has an open order. Pick a free table. | 400 |  | The order is being moved to a table that already has an open bill. Pick a free table, or merge the two bills instead. | `modules/orders/orders.service.ts` |

## organizations

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| (text set at run time) | 403 | `OWNER_ONLY` |  | `modules/organizations/organizations.service.ts` |
| Director not found | 404 |  |  | `modules/organizations/organizations.service.ts` |
| No file uploaded | 400 |  |  | `modules/organizations/organizations.controller.ts` |
| Only image files are allowed | 400 |  |  | `modules/organizations/organizations.controller.ts` |
| Organization not found | 404 |  |  | `modules/organizations/organizations.service.ts` |

## payment-types

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| "{name}" is reserved and can't be used for a custom payment type | 400 |  |  | `modules/payment-types/payment-types.service.ts` |
| A payment type with this name already exists | 409 |  |  | `modules/payment-types/payment-types.service.ts` |
| Payment type not found | 404 |  |  | `modules/payment-types/payment-types.service.ts` |

## payments

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Cannot add payment to cancelled invoice | 400 |  |  | `modules/payments/payments.service.ts` |
| Cannot add payment to draft invoice | 400 |  |  | `modules/payments/payments.service.ts` |
| Invoice not found | 404 |  |  | `modules/payments/payments.service.ts` |
| Payment amount exceeds remaining balance of {remainingBalance} | 400 |  |  | `modules/payments/payments.service.ts` |
| Payment not found | 404 |  |  | `modules/payments/payments.service.ts` |
| This invoice has a write-off. Reverse the write-off before changing its payments. | 400 |  |  | `modules/payments/payments.service.ts` |
| This payment is not linked to an invoice | 400 |  |  | `modules/payments/payments.service.ts` |

## paystack

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Amount must be greater than 0 | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Cannot generate a payment link for a {invoice.status.toLowerCase()} invoice | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Cannot generate a payment link for a {order.status.toLowerCase()} order | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Email is required | 400 |  |  | `modules/paystack/paystack.controller.ts` |
| Failed to communicate with Paystack | 500 |  |  | `modules/paystack/paystack.service.ts` |
| Installment not found | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Invalid signature | 400 |  |  | `modules/paystack/paystack.controller.ts` |
| Invoice not found | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Invoice or installment not found for reference {reference} | 400 |  |  | `modules/paystack/paystack.controller.ts` |
| Order not found | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Organization not found | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Paystack did not return a link to set up the bank account | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Paystack subaccount not set up | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Reference is required | 400 |  |  | `modules/paystack/paystack.controller.ts` |
| Simulation only available in development environment | 400 |  |  | `modules/paystack/paystack.controller.ts` |
| This invoice uses a payment schedule. Generate payment links for individual installments instead of the whole invoice. | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Vendor is missing bank details | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Vendor is not yet set up for payouts | 400 |  |  | `modules/paystack/paystack.service.ts` |
| Vendor not found | 400 |  |  | `modules/paystack/paystack.service.ts` |

## platform

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| No account with that email. They need a Tarione login first. | 404 |  |  | `modules/platform/org-setup.service.ts` |
| No setup access to remove | 404 |  |  | `modules/platform/org-setup.service.ts` |
| Only the owner can do this | 403 |  |  | `modules/platform/org-setup.service.ts` |
| Organization not found | 404 |  |  | `modules/platform/org-go-live.service.ts`, `modules/platform/platform.controller.ts`, `modules/platform/platform.service.ts` |
| Platform manager not found | 404 |  |  | `modules/platform/org-setup.service.ts` |
| Setup not found | 404 |  |  | `modules/platform/org-setup.service.ts` |
| That account is deactivated or has no real email address | 400 |  |  | `modules/platform/org-setup.service.ts` |
| That email belongs to a deactivated account | 400 |  |  | `modules/platform/org-setup.service.ts` |
| The owner can't be the manager setting it up | 400 |  |  | `modules/platform/org-setup.service.ts` |
| The owner has already been invited | 409 |  |  | `modules/platform/org-setup.service.ts` |
| The owner has already been invited. Use resend instead. | 409 |  |  | `modules/platform/org-setup.service.ts` |
| The owner has not been invited yet | 409 |  |  | `modules/platform/org-setup.service.ts` |
| Type the organization name exactly to confirm | 400 |  |  | `modules/platform/org-go-live.service.ts` |
| User not found | 404 |  |  | `modules/platform/platform.service.ts` |
| Vendor has no Paystack subaccount to activate | 400 |  |  | `modules/platform/platform.service.ts` |
| Vendor not found | 404 |  |  | `modules/platform/platform.service.ts` |
| {org.name} already went live | 409 |  |  | `modules/platform/org-go-live.service.ts` |
| {org.name} already went live on {org.wentLiveAt.toISOString()} | 409 |  |  | `modules/platform/org-go-live.service.ts` |
| {organization.name} is {user.firstName}'s primary organization. Deactivate the account instead, or move it first. | 400 |  |  | `modules/platform/platform.service.ts` |
| {user.firstName} isn't a member of {organization.name} | 404 |  |  | `modules/platform/platform.service.ts` |

## printers

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| A printer with this name already exists | 409 |  |  | `modules/printers/printers.service.ts` |
| Invalid print agent token | 401 |  |  | `modules/printers/print-agent.guard.ts` |
| Missing print agent token | 401 |  |  | `modules/printers/print-agent.guard.ts` |
| One or more categories were not found | 404 |  |  | `modules/printers/printers.service.ts` |
| Organization not found | 404 |  |  | `modules/printers/print-diagnostics.service.ts` |
| Print job not found | 404 |  |  | `modules/printers/printing.service.ts` |
| Printer not found | 404 |  |  | `modules/printers/printers.service.ts`, `modules/printers/printing.service.ts` |
| That pairing code is not valid or has expired. Get a new one from Settings > Printers. | 404 |  |  | `modules/printers/printers.service.ts` |

## reconciliation

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| No file uploaded | 400 |  |  | `modules/reconciliation/reconciliation.controller.ts` |
| Payment not found | 404 |  |  | `modules/reconciliation/reconciliation.service.ts` |
| Statement line not found | 404 |  |  | `modules/reconciliation/reconciliation.service.ts` |
| Tarione already has this transaction. | 400 |  |  | `modules/reconciliation/reconciliation.service.ts` |
| Tarione is already processing this transaction. Try again in a few minutes. | 400 |  |  | `modules/reconciliation/reconciliation.service.ts` |
| That payment is already matched to another statement line. | 400 |  |  | `modules/reconciliation/reconciliation.service.ts` |
| The first date is after the last one. | 400 |  |  | `modules/reconciliation/reconciliation.service.ts` |
| The statement has a date we can't read: "{value}" | 400 |  |  | `modules/reconciliation/statement-parser.ts` |
| The statement has an amount that isn't a number: "{value}" | 400 |  |  | `modules/reconciliation/statement-parser.ts` |
| The statement has no completed transactions in it. | 400 |  |  | `modules/reconciliation/statement-parser.ts` |
| This statement is for account {statement.accountNumber}, but earlier uploads are for {other.accountNumber}. Remove those first if the account has changed. | 400 |  |  | `modules/reconciliation/reconciliation.service.ts` |
| Upload not found | 404 |  |  | `modules/reconciliation/reconciliation.service.ts` |
| Use a date like 2026-01-31 | 400 |  |  | `modules/reconciliation/reconciliation.controller.ts` |

## shifts

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| A shift is already open for this organization | 400 |  |  | `modules/shifts/shifts.service.ts` |
| Shift is already closed | 400 |  |  | `modules/shifts/shifts.service.ts` |
| Shift not found | 404 |  |  | `modules/shifts/shifts.service.ts` |
| Staff member not found | 404 |  |  | `modules/shifts/shifts.service.ts` |
| openedAt cannot be in the future | 400 |  |  | `modules/shifts/shifts.service.ts` |

## subscription

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| A bank account is already linked. Remove it before linking another. | 400 |  |  | `modules/subscription/subscription.service.ts` |
| A payment with this reference was already recorded | 409 |  |  | `modules/subscription/subscription.service.ts` |
| Invalid plan tier | 400 |  |  | `modules/subscription/subscription.service.ts` |
| No active subscription to cancel | 400 |  |  | `modules/subscription/subscription.service.ts` |
| Organization not found | 400 |  |  | `modules/subscription/subscription.service.ts` |
| Paying from a bank account is available for payments up to {this.directDebitMaxAmount.toLocaleString('en-NG')} naira (monthly plans). Please pay this one by card. | 400 |  |  | `modules/subscription/subscription.service.ts` |
| Paying from a bank account is not available right now. Please pay by card. | 400 |  |  | `modules/subscription/subscription.service.ts` |
| Paying from a bank account is not available yet. Please pay by card. | 400 |  |  | `modules/subscription/subscription.service.ts` |
| Paying this way is not available for your account yet. | 400 |  |  | `modules/subscription/subscription.service.ts` |
| Payment does not belong to this organization | 400 |  |  | `modules/subscription/subscription.service.ts` |
| Payment verification failed | 400 |  |  | `modules/subscription/subscription.service.ts` |
| Paystack did not return complete transfer details. Please do not send any money yet (reference {reference}). | 400 |  |  | `modules/subscription/subscription.service.ts` |
| Subscribe to a plan first, then you can use a bank account for renewals. | 400 |  |  | `modules/subscription/subscription.service.ts` |
| This is not a subscription payment | 400 |  |  | `modules/subscription/subscription.service.ts` |
| We could not confirm the request with Paystack. Check Billing again shortly before retrying (reference {reference}). | 400 |  |  | `modules/subscription/subscription.service.ts` |

## support-agent

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Organization not found | 404 |  |  | `modules/support-agent/support-agent.service.ts` |
| The question must be 1 to {MAX_QUESTION_LENGTH} characters | 400 |  |  | `modules/support-agent/support-agent.service.ts` |
| The support agent is not configured on this environment (DEEPSEEK_API_KEY missing) | 503 |  |  | `modules/support-agent/support-agent.service.ts` |
| The support agent is switched off | 503 |  |  | `modules/support-agent/support-agent.service.ts` |
| The support knowledge base is not part of this deploy | 503 |  |  | `modules/support-agent/kb-loader.ts` |
| Turn not found | 404 |  |  | `modules/support-agent/agent-trace.service.ts`, `modules/support-agent/support-handover.service.ts` |

## tables

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| A table with this name already exists | 409 |  |  | `modules/tables/tables.service.ts` |
| Cannot delete a table with an open order | 400 |  |  | `modules/tables/tables.service.ts` |
| No matching tables found | 404 |  |  | `modules/tables/tables.service.ts` |
| Order type not found | 404 |  |  | `modules/tables/tables.service.ts` |
| Table not found | 404 |  |  | `modules/tables/tables.service.ts` |

## tax

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Invalid date range | 400 |  |  | `modules/tax/tax.controller.ts` |
| Invalid year | 400 |  |  | `modules/tax/tax.controller.ts` |

## users

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| A PIN can't be set for role(s) "{roles.join(', ')}" | 403 |  |  | `modules/users/users.service.ts` |
| A PIN can't be set for role(s) "{user.roles.join(', ')}" | 403 |  |  | `modules/users/users.service.ts` |
| Ask a manager to set your PIN from the Users page | 403 |  |  | `modules/users/users.service.ts` |
| Cannot delete your own account | 403 |  |  | `modules/users/users.service.ts` |
| Cannot modify your own roles | 403 |  |  | `modules/users/users.service.ts` |
| Could not generate a unique internal account — please try again | 409 |  |  | `modules/users/users.service.ts` |
| Email already in use | 409 |  |  | `modules/users/users.service.ts` |
| Email is required for role(s) "{resolvedRoles.join(", ")}" | 409 |  |  | `modules/users/users.service.ts` |
| Incorrect password | 403 |  |  | `modules/users/users.service.ts` |
| Managers can only manage waiters, cashiers, supervisors and kitchen staff | 403 |  |  | `modules/users/users.service.ts` |
| Only a Super Admin can create or manage Admin accounts | 403 |  |  | `modules/users/users.service.ts` |
| Role "{invalid}" isn't valid for a {usesPosRoles(enabledModules) ? 'POS' : 'non-POS'} organization | 403 |  |  | `modules/users/users.service.ts` |
| That PIN is already in use by another staff member — pick a different one | 409 |  |  | `modules/users/users.service.ts` |
| This account has no real email — set a PIN instead | 409 |  |  | `modules/users/users.service.ts` |
| Unknown role(s): {invalid.join(', ') \|\| roleParam} | 400 |  |  | `modules/users/users.controller.ts` |
| User has already been verified | 409 |  |  | `modules/users/users.service.ts` |
| User not found | 404 |  |  | `modules/users/users.service.ts` |
| Your {effectivePlan} plan allows up to {maxUsers} user(s). Please upgrade to add more. | 403 | `USER_LIMIT_REACHED` |  | `modules/users/users.service.ts` |

## vendors

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Amount must be greater than 0 | 400 |  |  | `modules/vendors/vendors.controller.ts` |
| Vendor not found | 404 |  |  | `modules/vendors/vendors.service.ts` |

## wallet

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| A supervisor or manager needs to approve this with their PIN | 403 | `APPROVAL_REQUIRED` | A cashier tried to void, discount or remove an item. A supervisor or manager types their PIN to approve it. | `modules/wallet/wallet.service.ts` |
| Customer not found | 404 |  |  | `modules/wallet/wallet.service.ts` |
| This customer does not have enough wallet balance or approved credit to cover this payment | 400 |  |  | `modules/wallet/wallet.service.ts` |

## whatsapp

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Failed to communicate with WhatsApp API | 500 |  |  | `modules/whatsapp/whatsapp.service.ts` |
| Inbound message not processed | 500 |  |  | `modules/whatsapp/whatsapp.controller.ts` |
| Invalid verify token | 403 |  |  | `modules/whatsapp/whatsapp.controller.ts` |
| Invalid webhook signature | 401 |  |  | `modules/whatsapp/whatsapp.controller.ts` |

## wrapped

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| A test can only go to your own number: the one on your profile or the owner WhatsApp number in settings | 403 |  |  | `modules/wrapped/wrapped.send.service.ts` |
| Demo and test businesses never message customers. Use "Send a test to me" instead. | 400 |  |  | `modules/wrapped/wrapped.send.service.ts` |
| No review for that customer | 404 |  |  | `modules/wrapped/wrapped.send.service.ts`, `modules/wrapped/wrapped.service.ts` |
| Not found | 404 |  |  | `modules/wrapped/wrapped.service.ts` |
| Organization not found | 404 |  |  | `modules/wrapped/wrapped.send.service.ts`, `modules/wrapped/wrapped.service.ts` |
| Pick a year between 2020 and this year | 400 |  |  | `modules/wrapped/wrapped.service.ts` |
| Sending on WhatsApp isn't switched on yet | 400 |  |  | `modules/wrapped/wrapped.send.service.ts` |
| Switch on Year in review first | 400 |  |  | `modules/wrapped/wrapped.send.service.ts`, `modules/wrapped/wrapped.service.ts` |
| That does not look like a valid phone number | 400 |  |  | `modules/wrapped/wrapped.send.service.ts` |
| WhatsApp did not accept it: {(err as Error).message} | 400 |  |  | `modules/wrapped/wrapped.send.service.ts` |
| WhatsApp did not accept it: {message} | 400 |  |  | `modules/wrapped/wrapped.send.service.ts` |
| Year in review is for restaurants | 400 |  |  | `modules/wrapped/wrapped.send.service.ts`, `modules/wrapped/wrapped.service.ts` |

## year-review

| Message | Status | Code | Meaning and fix | Source |
|---|---|---|---|---|
| Organization not found | 404 |  |  | `modules/year-review/year-review.service.ts` |
| Year in review is for restaurants | 400 |  |  | `modules/year-review/year-review.service.ts` |

## NEEDS REVIEW: messages built at run time

The script could not read these messages from the code, so they are not in the tables above.

- api/src/modules/moniepoint/moniepoint.service.ts: `data?.message \|\| `Moniepoint API error (${response.status})``
- api/src/modules/online-ordering/online-ordering.service.ts: `PHONE_REJECTION_MESSAGES[parsed.reason]`
- api/src/modules/online-ordering/online-ordering.service.ts: `PHONE_REJECTION_MESSAGES[phone.reason]`
- api/src/modules/orders/duplicate-orders.service.ts: `blocked`
- api/src/modules/orders/orders.controller.ts: `OrdersService.TRANSFER_REFUSED`
- api/src/modules/orders/sale-returns.service.ts: `left <= 0 ? `"${item.itemName}" has already been returned in full` : `Only ${left} of "${item.itemName}" can still be re`
- api/src/modules/paystack/paystack.controller.ts: `message`
- api/src/modules/paystack/paystack.service.ts: `data.message \|\| 'Paystack API error'`
- api/src/modules/reconciliation/statement-parser.ts: `NOT_THE_EXPORT`
- api/src/modules/subscription/subscription.service.ts: `data.message \|\| 'Failed to initialize payment'`
- api/src/modules/subscription/subscription.service.ts: `reason`
- api/src/modules/whatsapp/whatsapp.service.ts: `data?.error?.message \|\| 'WhatsApp API error'`
- api/src/modules/wrapped/wrapped.send.service.ts: `SEND_BLOCKED_REASON[found.cls]`
</article>

<article path="generated/facts.md">
# Facts: exact numbers from the code

<!-- Generated by scripts/kb/generate-kb.mjs. Do not edit by hand: change the code or docs/kb/explanations/*.json, then run `node scripts/kb/generate-kb.mjs`. -->

Timings, limits, prices and defaults the articles quote, read from the code each time this file is built. When an article and this table disagree, this table is right. The list of facts is `docs/kb/facts.json`.

| Fact | Value | Where | Articles |
|---|---|---|---|
| Online order: minutes a guest has to pay | 45 | `api/src/modules/online-ordering/online-ordering.rules.ts` `PAYMENT_WINDOW_MINUTES` | `online-ordering.md` |
| Online order: a payment confirmed later than this many minutes is held for review | 60 | `api/src/modules/online-ordering/online-ordering.rules.ts` `MAX_CONFIRMATION_DELAY_MINUTES` | `online-ordering.md` |
| Online order: minutes before an unaccepted paid order alerts the owner | 5 | `api/src/modules/online-ordering/online-order-desk.service.ts` `ACCEPT_ALERT_MINUTES` | `online-ordering.md` |
| Moniepoint: how far (in kobo) a payment may be from the balance and still match | 5000 (₦50) | `api/src/modules/moniepoint/moniepoint.service.ts` `AMOUNT_MATCH_TOLERANCE_KOBO` | `moniepoint-and-transfers.md` |
| Moniepoint: a payment this many naira short of the bill still closes it (shortfall written off) | 50 | `api/src/modules/moniepoint/moniepoint.service.ts` `MONIEPOINT_WRITEOFF_TOLERANCE` | `moniepoint-and-transfers.md`, `orders-and-bills.md` |
| Moniepoint: how far back (ms) Close & Pay looks for a waiting payment | 43200000 (720 min) | `api/src/modules/moniepoint/moniepoint.service.ts` `SUGGESTION_WINDOW_MS` | `moniepoint-and-transfers.md`, `orders-and-bills.md` |
| Moniepoint: a payment matching no open order is linked to a hand-recorded payment of the same amount made at most this long (ms) before, and a hand payment is linked to a waiting payment that arrived at most this long before | 900000 (15 min) | `api/src/modules/moniepoint/hand-payment-link.ts` `LATE_WEBHOOK_LINK_WINDOW_MS` | `moniepoint-and-transfers.md` |
| Move items to another customer: how many days after the order was paid | 30 | `api/src/modules/orders/orders.service.ts` `MOVE_TO_CUSTOMER_WINDOW_DAYS` | `customers-wallet-credit.md`, `orders-and-bills.md` |
| Void as duplicate: how many days after the order was paid | 30 | `api/src/modules/orders/duplicate-orders.service.ts` `DUPLICATE_VOID_WINDOW_DAYS` | `orders-and-bills.md` |
| Void as duplicate: the two orders must be started within this many hours of each other | 24 | `api/src/modules/orders/duplicate-orders.service.ts` `DUPLICATE_MATCH_WINDOW_HOURS` | `orders-and-bills.md` |
| Payments at the till: shortfall (naira) written off when closing | 1 | `api/src/common/payment-tolerance.ts` `PAYMENT_WRITEOFF_TOLERANCE` | `orders-and-bills.md` |
| Adding the customer after an automatic card/transfer close: window (ms) | 300000 (5 min) | `api/src/modules/orders/orders.service.ts` `AUTO_CLOSE_ATTACH_WINDOW_MS` | `moniepoint-and-transfers.md`, `organization-settings.md` |
| Held sale: hours before it expires | 16 | `api/src/modules/held-sales/held-sales.service.ts` `HELD_SALE_TTL_HOURS` | `retail-checkout.md` |
| Held sales: most held at once per business | 50 | `api/src/modules/held-sales/held-sales.service.ts` `MAX_HELD_PER_ORG` | `retail-checkout.md` |
| Print agent: counts as online if seen within this many ms | 90000 (90 s) | `api/src/modules/printers/print-agent.guard.ts` `AGENT_ONLINE_WINDOW_MS` | `printing.md` |
| Print job: ms before a waiting job is treated as stale | 600000 (10 min) | `api/src/modules/printers/printing.service.ts` `STALE_JOB_MS` | `printing.md` |
| PIN sign-in: wrong attempts before lockout | 5 | `api/src/modules/auth/auth.service.ts` `AuthService.PIN_MAX_ATTEMPTS` | `users-and-pins.md` |
| PIN sign-in: lockout length (ms) | 300000 (5 min) | `api/src/modules/auth/auth.service.ts` `AuthService.PIN_LOCKOUT_MS` | `users-and-pins.md` |
| Approval PIN: wrong attempts before lockout | 5 | `api/src/modules/orders/orders.service.ts` `OrdersService.APPROVAL_MAX_ATTEMPTS` | `users-and-pins.md` |
| Approval PIN: lockout length (ms) | 300000 (5 min) | `api/src/modules/orders/orders.service.ts` `OrdersService.APPROVAL_LOCKOUT_MS` | `users-and-pins.md` |
| Undo window for new items and orders: default seconds | 20 | `api/prisma/schema.prisma` `Organization.itemUndoWindowSeconds` | `orders-and-bills.md`, `organization-settings.md` |
| Business day: default shift start | 00:00 | `api/prisma/schema.prisma` `Organization.shiftStartTime` | `reports-dashboard-business-day.md`, `organization-settings.md` |
| Business day: default shift end | 23:59 | `api/prisma/schema.prisma` `Organization.shiftEndTime` | `reports-dashboard-business-day.md`, `organization-settings.md` |
| Loyalty: default days before a reward expires | 90 | `api/prisma/schema.prisma` `Organization.loyaltyExpiryDays` | `loyalty.md` |
| Leaderboard: default settings | `{"metrics":["REVENUE","AVG_CHECK"],"roles":["WAITER","CASHIER"],"topN":5,"minOrders":5,"showAmountsToAll":false}` | `api/src/modules/leaderboard/leaderboard.settings.ts` `DEFAULT_LEADERBOARD_SETTINGS` | `leaderboard-and-phone-collection.md` |
| Plans: users and invoices per month | `{"FREE":{"maxUsers":1,"maxInvoicesPerMonth":5,"restrictedPages":["dashboard","vendors","expenses","reports","expense-categories","tax","inventory","clients","invoices","payments"]},"STARTER":{"maxUsers":1,"maxInvoicesPerMonth":30,"restrictedPages":["vendors","expenses","reports","inventory","expense-categories","tax"]},"PRO":{"maxUsers":"Infinity","maxInvoicesPerMonth":"Infinity","restrictedPages":[]},"BUSINESS":{"maxUsers":"Infinity","maxInvoicesPerMonth":"Infinity","restrictedPages":[]}}` | `api/src/common/plan-limits.ts` `PLAN_LIMITS` | `access-plans-and-roles.md`, `invoicing.md` |
| Plans: prices in naira | `{"STARTER":{"monthly":29000,"annual":290000},"PRO":{"monthly":49000,"quarterly":139500,"biannual":264500,"annual":490000},"BUSINESS":{"monthly":59000,"annual":590000}}` | `api/src/common/plan-limits.ts` `PLAN_PRICES` | `access-plans-and-roles.md`, `billing.md` |
| Trial length in days (platform set-up path; sign-up sets the same in auth.service.ts) | 30 | `api/src/modules/platform/org-setup.service.ts` `TRIAL_DAYS` | `billing.md` |
| Invoice reminders: default schedule (days from the due date) | `[{"offsetDays":-2,"template":"pre_due"},{"offsetDays":0,"template":"due"},{"offsetDays":3,"template":"payment_reminder"},{"offsetDays":7,"template":"overdue_2"}]` | `api/src/modules/invoice-collections/invoice-collections.schedule.ts` `DEFAULT_SCHEDULE` | `invoicing.md` |
| Invoice reminders: quiet hours start (local hour) | 21 | `api/src/modules/invoice-collections/invoice-collections.schedule.ts` `QUIET_START_HOUR` | `invoicing.md` |
| Invoice reminders: quiet hours end (local hour) | 7 | `api/src/modules/invoice-collections/invoice-collections.schedule.ts` `QUIET_END_HOUR` | `invoicing.md` |
| Invoice reminders: invoices more than this many days overdue are not picked up | 14 | `api/src/modules/invoice-collections/invoice-collections.schedule.ts` `ENROLL_LOOKBACK_DAYS` | `invoicing.md` |
| Invoice reminders: a promise to pay further out than this many days goes to the owner | 30 | `api/src/modules/invoice-collections/invoice-collections.inbound.ts` `MAX_PROMISE_DAYS` | `invoicing.md` |
| Regulars' year in review: minimum visit days | 3 | `api/src/modules/wrapped/wrapped.compute.ts` `MIN_VISITS` | `year-in-review.md` |
| Regulars' year in review: "top X%" shown only within this top percent | 25 | `api/src/modules/wrapped/wrapped.compute.ts` `STANDING_MAX_TOP_PERCENT` | `year-in-review.md` |
| Regulars' year in review: "top X%" needs at least this many customers | 20 | `api/src/modules/wrapped/wrapped.compute.ts` `STANDING_MIN_CUSTOMERS` | `year-in-review.md` |
| Year in review: items under this price (naira) are left out | 1500 | `api/src/modules/wrapped/wrapped.service.ts` `MIN_ITEM_PRICE_NGN` | `year-in-review.md` |
| Year in review: hour the trading day starts | 5 | `api/src/modules/wrapped/wrapped.service.ts` `TRADING_DAY_STARTS_AT_HOUR` | `year-in-review.md` |
| Year in review: hours before an unsent message is dropped | 48 | `api/src/modules/wrapped/wrapped.sender.ts` `STALE_HOURS` | `year-in-review.md` |
</article>

<article path="generated/roles-and-permissions.md">
# Roles and permissions

<!-- Generated by scripts/kb/generate-kb.mjs. Do not edit by hand: change the code or docs/kb/explanations/*.json, then run `node scripts/kb/generate-kb.mjs`. -->

Source: `api/src/common/permissions.ts` (the API) and its mirror `client/src/lib/permissions.ts`, which a client test keeps identical.

Role abbreviations: SA = SUPER_ADMIN, Adm = ADMIN, Mgr = MANAGER, Sup = SUPERVISOR, Csh = CASHIER, Wtr = WAITER, Pass = PASS, Run = RUNNER, Kit = KITCHEN, Stk = STOREKEEPER, Stf = STAFF, Acc = ACCOUNTANT.

## Permission matrix

| Permission | What it covers | SA | Adm | Mgr | Sup | Csh | Wtr | Pass | Run | Kit | Stk | Stf | Acc |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `ORDER_SELL` | Sell: create orders, add/edit items, set customer/waiter/notes/order type | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  | ✓ | ✓ |
| `ORDER_MERGE_MOVE` | Move items between orders (split a bill) and mark an order ready for payment | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `ORDER_MERGE` | Fold another open order into this one. Cashier and up: a waiter could otherwise pull another waiter's table onto their own bill. Matches the "Merge Another Order In" button. | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |
| `ORDER_ANY_TABLE` | When the org turns on "waiters keep to their own tables" (Organization.waitersOwnTablesOnly): who may still work any waiter's order, move a table and change an order's waiter. Anyone without it (a waiter-only account) is held to orders they own. No effect while the setting is off. | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  | ✓ | ✓ |
| `ORDER_VOID_DISCOUNT` | Void an order or apply a discount. Roles below ORDER_APPROVE (i.e. CASHIER) must include an approver's PIN — a cashier voiding/discounting their own sales unsupervised is the classic till-theft pattern. | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  | ✓ | ✓ |
| `ORDER_APPROVE` | NEEDS REVIEW: no comment in the source | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  | ✓ | ✓ |
| `PAYMENT_TAKE` | Close an order and take payment (incl. Paystack checkout) | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  | ✓ | ✓ |
| `PAYMENT_REASSIGN` | Move a payment that landed on the wrong customer — a correction, so it sits above the cashier | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |  | ✓ |
| `ORDER_RETURN` | Take goods back on a paid retail sale and give the money back. Like a void, a cashier needs a supervisor's or manager's PIN (ORDER_APPROVE) to do it. | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  | ✓ | ✓ |
| `ORDER_MOVE_TO_CUSTOMER` | Move items of a paid wallet order onto another customer's account (moves debt between people). | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `ORDER_VOID_DUPLICATE` | Void a paid order that was entered twice. It takes a recorded payment off the books, so owner only. | ✓ | ✓ |  |  |  |  |  |  |  |  |  |  |
| `CUSTOMER_LINK` | Fold a customer added from a transfer into the real one. | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |
| `ONLINE_ORDERS_HANDLE` | Online orders: see, accept, decline before accepting, mark ready. Cancelling an accepted one needs ORDER_APPROVE. | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  | ✓ | ✓ |
| `ONLINE_ORDERS_REFUND` | Record that a declined or held payment has been refunded | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `POS_PAYMENTS_VIEW` | POS payments list | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |
| `UNRECONCILED_TRANSFERS` | Unreconciled Moniepoint transfers: list, assign, resolve to wallet, ignore | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |
| `RECONCILIATION_VIEW` | Daily reconciliation against the Moniepoint statement: see it / upload and resolve. ACCOUNTANT is listed for legacy accounts; POS businesses can't hand that role out yet. | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  | ✓ |
| `RECONCILIATION_MANAGE` | NEEDS REVIEW: no comment in the source | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  | ✓ |
| `SHIFT_OPEN_CLOSE` | Open/close a shift (the cash-up) | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  | ✓ | ✓ |
| `SHIFT_BACKDATE` | NEEDS REVIEW: no comment in the source | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `WALLET_TOPUP` | Customer wallet | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  | ✓ |
| `WALLET_ADJUST` | A manual balance edit with no money behind it — the riskiest thing on the till | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `CUSTOMER_CREDIT` | Grant/limit customer credit — a lending decision | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `TABLE_MANAGE` | Floor set-up: tables, menu items/categories/recipes, order types, payment types | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `MENU_MANAGE` | NEEDS REVIEW: no comment in the source | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `MENU_CREATE` | Add a new menu item or category (incl. CSV import, which only creates). At a small counter the cashier is often the one adding stock; editing prices and deleting stay with MENU_MANAGE. | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |
| `POS_CONFIG_MANAGE` | NEEDS REVIEW: no comment in the source | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `PRINT_RETRY` | Re-queue a failed print job — the kitchen is standing next to the jammed printer | ✓ | ✓ | ✓ | ✓ | ✓ |  | ✓ | ✓ | ✓ |  |  |  |
| `POS_REPORTS_VIEW` | Item-sales report. WAITER only ever sees their own orders (see POS_REPORTS_ALL). | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  | ✓ | ✓ |
| `POS_REPORTS_ALL` | NEEDS REVIEW: no comment in the source | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  | ✓ | ✓ |
| `POS_SALES_REPORT_VIEW` | The redesigned Sales report (departments, dayparts, staff, controls) — manager-and-up view | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `POS_DASHBOARD_VIEW` | NEEDS REVIEW: no comment in the source | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  | ✓ | ✓ |
| `LEADERBOARD_VIEW` | Staff leaderboard (revenue / average check). Everyone on the floor can see the ranking; only MANAGER and up see other people's actual figures (an org can open that to all — see LeaderboardSettings.showAmountsToAll); only ADMIN configures it. | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `LEADERBOARD_AMOUNTS_ALL` | NEEDS REVIEW: no comment in the source | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `LEADERBOARD_CONFIGURE` | NEEDS REVIEW: no comment in the source | ✓ | ✓ |  |  |  |  |  |  |  |  |  |  |
| `PHONE_CAPTURE` | Phone-number collection. Anyone on the floor can save a number (and earns the credit); only a supervisor+ can key in paper/QR-form numbers on someone else's behalf ("Collected by"); a manager+ can revoke a credit; only an admin sets up collection periods and targets. | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `PHONE_QUICK_ADD` | NEEDS REVIEW: no comment in the source | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |
| `PHONE_CREDIT_REVOKE` | NEEDS REVIEW: no comment in the source | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `COLLECTION_VIEW` | NEEDS REVIEW: no comment in the source | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `COLLECTION_CONFIGURE` | NEEDS REVIEW: no comment in the source | ✓ | ✓ |  |  |  |  |  |  |  |  |  |  |
| `COLLECTION_OUTCOME` | Period outcome (who earned the incentive, who faces a deduction) and its payroll CSV — money-adjacent, so manager+ | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `LOYALTY_ENROL` | Loyalty programme. Anyone on the floor can enrol a member; only an admin changes the programme's rules. | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `LOYALTY_CONFIGURE` | NEEDS REVIEW: no comment in the source | ✓ | ✓ |  |  |  |  |  |  |  |  |  |  |
| `YEAR_IN_REVIEW_VIEW` | The restaurant's own year in review: sales, best month, top dishes, customers and the team's order counts. | ✓ | ✓ |  |  |  |  |  |  |  |  |  |  |
| `LOYALTY_REPORT` | Loyalty reports and the Welcome queue (members whose welcome message failed) — manager and above | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |
| `TODAY_TAKINGS_VIEW` | Today's running takings (paid + still-open) for the branch — the strip above the POS pages | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |  |  |  |  |  |
| `INVENTORY_ADJUST` | Stock counts/restocks vs. creating/editing/deleting/importing inventory items The storekeeper runs the stock room end to end: counts and receives stock (ADJUST) and creates, edits, reprices, deletes and imports items (MANAGE) — but never sells. | ✓ | ✓ | ✓ |  |  |  |  |  |  | ✓ |  |  |
| `INVENTORY_MANAGE` | NEEDS REVIEW: no comment in the source | ✓ | ✓ |  |  |  |  |  |  |  | ✓ |  |  |
| `STAFF_MANAGE` | Staff roster. MANAGER may only touch FLOOR_STAFF_ROLES accounts (enforced in UsersService); ADMIN may touch anyone but admins; SUPER_ADMIN anyone. | ✓ | ✓ | ✓ |  |  |  |  |  |  |  |  |  |

## Role lists

- **Accounts a Manager may create, edit, remove or set a PIN for** (`FLOOR_STAFF_ROLES`): WAITER, CASHIER, SUPERVISOR, PASS, RUNNER, KITCHEN, STOREKEEPER
- **Can sign in with a PIN on a shared device** (`PIN_LOGIN_ROLES`): WAITER, CASHIER, SUPERVISOR, PASS, RUNNER, KITCHEN, STOREKEEPER
- **Can approve a cashier's void or discount with a PIN** (`APPROVAL_PIN_ROLES`): SUPERVISOR, MANAGER, ADMIN, SUPER_ADMIN

## Who can call each API endpoint

"Any signed-in user" means the route itself checks no role. The service behind it may still check more (for example, a Manager may only manage floor staff); those checks are not listed here. Expired subscriptions block every write except sign-in and billing, whatever the role.

### `api/src/modules/ai/ai.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/ai/insights` | SA, Adm, Acc | plan PRO |
| POST | `/ai/chat` | SA, Adm, Acc | plan PRO |
| GET | `/ai/sessions` | SA, Adm, Acc | plan PRO |
| POST | `/ai/sessions` | SA, Adm, Acc | plan PRO |
| PATCH | `/ai/sessions/:id` | SA, Adm, Acc | plan PRO |
| DELETE | `/ai/sessions/:id` | SA, Adm, Acc | plan PRO |
| GET | `/ai/sessions/:id/messages` | SA, Adm, Acc | plan PRO |

### `api/src/modules/ai/pos-ai.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| POST | `/pos/ai/chat` | SA, Adm | plan PRO, module POS |
| GET | `/pos/ai/sessions` | SA, Adm | plan PRO, module POS |
| POST | `/pos/ai/sessions` | SA, Adm | plan PRO, module POS |
| PATCH | `/pos/ai/sessions/:id` | SA, Adm | plan PRO, module POS |
| DELETE | `/pos/ai/sessions/:id` | SA, Adm | plan PRO, module POS |
| GET | `/pos/ai/sessions/:id/messages` | SA, Adm | plan PRO, module POS |

### `api/src/modules/auth/auth.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| POST | `/auth/register` | Public (no sign-in) |  |
| POST | `/auth/register-magic-link` | Public (no sign-in) |  |
| POST | `/auth/login` | Public (no sign-in) |  |
| POST | `/auth/pin-login` | Public (no sign-in) |  |
| POST | `/auth/verify-email` | Public (no sign-in) |  |
| POST | `/auth/set-password` | Public (no sign-in) |  |
| POST | `/auth/resend-verification` | Public (no sign-in) |  |
| POST | `/auth/forgot-password` | Public (no sign-in) |  |
| POST | `/auth/reset-password` | Public (no sign-in) |  |
| GET | `/auth/validate-token` | Public (no sign-in) |  |
| GET | `/auth/dev/latest-token` | Public (no sign-in) |  |
| GET | `/auth/google` | Public (no sign-in) |  |
| GET | `/auth/google/callback` | Public (no sign-in) |  |
| GET | `/auth/me` | Any signed-in user |  |
| GET | `/auth/my-organizations` | Any signed-in user |  |
| POST | `/auth/switch-org` | Any signed-in user |  |
| POST | `/auth/organizations` | Any signed-in user |  |
| POST | `/auth/verify-password` | Any signed-in user |  |

### `api/src/modules/auth/impersonation.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| POST | `/impersonation/start` | `PlatformAdminGuard` |  |
| POST | `/impersonation/exit` | Any signed-in user |  |

### `api/src/modules/clients/clients.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/clients` | Any signed-in user |  |
| GET | `/clients/:id` | Any signed-in user |  |
| POST | `/clients` | Any signed-in user |  |
| PATCH | `/clients/:id` | Any signed-in user |  |
| DELETE | `/clients/:id` | Any signed-in user |  |

### `api/src/modules/collection/collection.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/collection/leaderboard` | `COLLECTION_VIEW` |  |
| GET | `/collection/periods` | `COLLECTION_CONFIGURE` |  |
| POST | `/collection/periods` | `COLLECTION_CONFIGURE` |  |
| PATCH | `/collection/periods/:id` | `COLLECTION_CONFIGURE` |  |
| PUT | `/collection/periods/:id/overrides/:userId` | `COLLECTION_CONFIGURE` |  |
| GET | `/collection/periods/:id/outcome` | `COLLECTION_OUTCOME` |  |
| GET | `/collection/periods/:id/outcome.csv` | `COLLECTION_OUTCOME` |  |
| POST | `/collection/periods/:id/lock` | `COLLECTION_CONFIGURE` |  |
| GET | `/collection/credits` | `PHONE_CREDIT_REVOKE` |  |
| POST | `/collection/credits/:id/revoke` | `PHONE_CREDIT_REVOKE` |  |

### `api/src/modules/customers/customers.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/customers` | Any signed-in user |  |
| GET | `/customers/lookup-phone` | `PHONE_CAPTURE` |  |
| GET | `/customers/wallet-summary` | Any signed-in user |  |
| GET | `/customers/:id` | Any signed-in user |  |
| GET | `/customers/:id/stats` | Any signed-in user |  |
| POST | `/customers` | Any signed-in user |  |
| POST | `/customers/capture-phone` | `PHONE_CAPTURE` |  |
| POST | `/customers/quick-add` | `PHONE_QUICK_ADD` |  |
| PATCH | `/customers/:id` | Any signed-in user |  |
| GET | `/customers/message-consent/preview` | `LOYALTY_CONFIGURE` |  |
| POST | `/customers/message-consent/bulk` | `LOYALTY_CONFIGURE` |  |
| POST | `/customers/message-consent/bulk/:batchId/undo` | `LOYALTY_CONFIGURE` |  |
| PUT | `/customers/:id/message-consent` | `PHONE_CAPTURE` |  |
| POST | `/customers/:id/link` | `CUSTOMER_LINK` |  |
| PATCH | `/customers/:id/credit` | `CUSTOMER_CREDIT` |  |
| DELETE | `/customers/:id` | Any signed-in user |  |

### `api/src/modules/delivery-areas/delivery-areas.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/delivery-areas` | `ORDER_SELL` |  |
| POST | `/delivery-areas` | `MENU_MANAGE` |  |
| POST | `/delivery-areas/import` | `MENU_MANAGE` |  |
| PUT | `/delivery-areas/:id` | `MENU_MANAGE` |  |
| DELETE | `/delivery-areas/:id` | `MENU_MANAGE` |  |

### `api/src/modules/demo/demo.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| POST | `/platform/demo/reset` | `PlatformAdminGuard` |  |
| POST | `/platform/demo/tick` | `PlatformAdminGuard` |  |
| GET | `/platform/demo/status` | `PlatformAdminGuard` |  |

### `api/src/modules/demo/pharmacy.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| POST | `/platform/demo/pharmacy/reset` | `PlatformAdminGuard` |  |
| POST | `/platform/demo/pharmacy/tick` | `PlatformAdminGuard` |  |
| GET | `/platform/demo/pharmacy/status` | `PlatformAdminGuard` |  |

### `api/src/modules/demo/supermarket.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| POST | `/platform/demo/supermarket/reset` | `PlatformAdminGuard` |  |
| POST | `/platform/demo/supermarket/tick` | `PlatformAdminGuard` |  |
| GET | `/platform/demo/supermarket/status` | `PlatformAdminGuard` |  |

### `api/src/modules/expenses/expenses.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/expenses` | SA, Adm, Acc | plan PRO |
| GET | `/expenses/:id` | SA, Adm, Acc | plan PRO |
| POST | `/expenses` | SA, Adm, Acc | plan PRO |
| PATCH | `/expenses/bulk-recategorize` | SA, Adm, Acc | plan PRO |
| PATCH | `/expenses/:id` | SA | plan PRO |
| DELETE | `/expenses/:id` | SA, Adm | plan PRO |
| GET | `/expense-categories` | SA, Adm, Acc | plan PRO |
| POST | `/expense-categories` | SA, Adm | plan PRO |
| PATCH | `/expense-categories/:id` | SA, Adm | plan PRO |
| DELETE | `/expense-categories/:id` | SA, Adm | plan PRO |

### `api/src/modules/feed/feed.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/public/feed/sales` | Public (no sign-in) |  |

### `api/src/modules/google-sheets/google-sheets.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/google-sheets/sync-email` | Any signed-in user |  |

### `api/src/modules/group-dashboard/group-dashboard.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/group-dashboard/summary` | Any signed-in user |  |

### `api/src/modules/held-sales/held-sales.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/held-sales` | `ORDER_SELL` |  |
| POST | `/held-sales` | `ORDER_SELL` |  |
| POST | `/held-sales/:id/recall` | `ORDER_SELL` |  |
| DELETE | `/held-sales/:id` | `ORDER_SELL` |  |

### `api/src/modules/inventory/inventory.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/inventory-items` | Any signed-in user |  |
| GET | `/inventory-items/lookup` | Any signed-in user |  |
| POST | `/inventory-items` | `INVENTORY_MANAGE` |  |
| PATCH | `/inventory-items/:id` | `INVENTORY_MANAGE` |  |
| DELETE | `/inventory-items/:id` | `INVENTORY_MANAGE` |  |
| POST | `/inventory-items/:id/adjust` | `INVENTORY_ADJUST` |  |
| POST | `/inventory-items/assign-barcodes` | `INVENTORY_MANAGE` |  |
| POST | `/inventory-items/import` | `INVENTORY_MANAGE` |  |
| GET | `/inventory-items/:id/movements` | Any signed-in user |  |

### `api/src/modules/invoice-collections/invoice-collections.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/invoice-collections/policy` | SA, Adm, Acc, Stf |  |
| PUT | `/invoice-collections/policy` | SA, Adm |  |
| GET | `/invoice-collections/reminders/pending` | SA, Adm, Acc, Stf |  |
| GET | `/invoice-collections/attention` | SA, Adm, Acc, Stf |  |
| POST | `/invoice-collections/reminders/:id/approve` | SA, Adm, Acc, Stf |  |
| POST | `/invoice-collections/reminders/:id/skip` | SA, Adm, Acc, Stf |  |

### `api/src/modules/invoices/invoices.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/invoices` | Any signed-in user |  |
| GET | `/invoices/:id` | Any signed-in user |  |
| POST | `/invoices` | Any signed-in user |  |
| PATCH | `/invoices/:id` | Any signed-in user |  |
| POST | `/invoices/:id/send` | Any signed-in user |  |
| POST | `/invoices/:id/send-reminder` | Any signed-in user |  |
| POST | `/invoices/:id/send-whatsapp-reminder` | Any signed-in user |  |
| POST | `/invoices/:id/duplicate` | Any signed-in user |  |
| POST | `/invoices/:id/write-off` | SA, Adm |  |
| GET | `/invoices/:id/write-offs` | SA, Adm, Mgr, Acc |  |
| POST | `/invoices/:id/write-offs/:writeOffId/undo` | SA, Adm |  |
| POST | `/invoices/:id/cancel` | SA, Adm |  |
| DELETE | `/invoices/:id` | SA, Adm |  |
| GET | `/invoices/:id/pdf` | Any signed-in user |  |
| GET | `/invoices/:id/png` | Any signed-in user |  |
| POST | `/invoices/:id/share` | Any signed-in user |  |
| GET | `/invoices/public/shorten` | Public (no sign-in) |  |
| GET | `/invoices/public/short-links/:slug` | Public (no sign-in) |  |
| GET | `/invoices/public/:token` | Public (no sign-in) |  |
| GET | `/invoices/public/:token/pdf` | Public (no sign-in) |  |
| GET | `/invoices/public/:token/png` | Public (no sign-in) |  |
| GET | `/service-items` | SA, Adm, Acc, Stf |  |
| POST | `/service-items` | SA, Adm |  |
| PATCH | `/service-items/:id` | SA, Adm |  |
| DELETE | `/service-items/:id` | SA, Adm |  |

### `api/src/modules/leaderboard/leaderboard.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/pos-leaderboard` | `LEADERBOARD_VIEW` |  |
| GET | `/pos-leaderboard/settings` | `LEADERBOARD_CONFIGURE` |  |
| PATCH | `/pos-leaderboard/settings` | `LEADERBOARD_CONFIGURE` |  |

### `api/src/modules/loyalty/loyalty.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/loyalty/settings` | `LOYALTY_ENROL` |  |
| PUT | `/loyalty/settings` | `LOYALTY_CONFIGURE` |  |
| GET | `/loyalty/reports/summary` | `LOYALTY_REPORT` |  |
| GET | `/loyalty/reports/coverage` | `LOYALTY_REPORT` |  |
| GET | `/loyalty/members.csv` | `LOYALTY_REPORT` |  |
| GET | `/loyalty/members/:customerId` | `LOYALTY_ENROL` |  |
| GET | `/loyalty/welcome-queue` | `LOYALTY_REPORT` |  |
| POST | `/loyalty/welcome-queue/:id/resolve` | `LOYALTY_REPORT` |  |
| POST | `/loyalty/welcome-queue/:id/retry` | `LOYALTY_REPORT` |  |
| POST | `/loyalty/enrol` | `LOYALTY_ENROL` |  |

### `api/src/modules/menu/menu.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/menu-categories` | Any signed-in user |  |
| POST | `/menu-categories` | `MENU_CREATE` |  |
| PATCH | `/menu-categories/:id` | `MENU_MANAGE` |  |
| DELETE | `/menu-categories/:id` | `MENU_MANAGE` |  |
| GET | `/menu-items` | Any signed-in user |  |
| GET | `/menu-items/:id` | Any signed-in user |  |
| GET | `/menu-items/:id/history` | Any signed-in user |  |
| POST | `/menu-items` | `MENU_CREATE` |  |
| PATCH | `/menu-items/:id` | `MENU_MANAGE` |  |
| DELETE | `/menu-items/:id` | `MENU_MANAGE` |  |
| PATCH | `/menu-items/:id/ingredients` | `MENU_MANAGE` |  |

### `api/src/modules/moniepoint/moniepoint.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| POST | `/organizations/setup-moniepoint` | SA, Adm | owner only |
| POST | `/organizations/moniepoint-introspect` | SA, Adm | owner only |
| GET | `/organizations/moniepoint-missed-notifications` | SA, Adm | owner only |
| GET | `/organizations/moniepoint-status` | Any signed-in user |  |
| DELETE | `/organizations/moniepoint` | SA, Adm | owner only |
| GET | `/moniepoint-unreconciled-transfers` | `UNRECONCILED_TRANSFERS` |  |
| GET | `/moniepoint-unreconciled-transfers/suggestions` | `UNRECONCILED_TRANSFERS` |  |
| POST | `/moniepoint-unreconciled-transfers/:id/assign` | `UNRECONCILED_TRANSFERS` |  |
| POST | `/moniepoint-unreconciled-transfers/:id/resolve-wallet` | `UNRECONCILED_TRANSFERS` |  |
| POST | `/moniepoint-unreconciled-transfers/:id/ignore` | `UNRECONCILED_TRANSFERS` |  |
| POST | `/organizations/moniepoint-subscribe-webhook` | SA, Adm | owner only |
| POST | `/organizations/moniepoint-webhook-secret` | SA, Adm | owner only |
| POST | `/webhooks/moniepoint` | Public (no sign-in) |  |

### `api/src/modules/online-ordering/online-ordering.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/public/online-ordering/orders/:reference` | Public (no sign-in) |  |
| GET | `/public/online-ordering/:slug/menu` | Public (no sign-in) |  |
| POST | `/public/online-ordering/:slug/checkout` | Public (no sign-in) |  |
| GET | `/online-ordering/settings` | SA, Adm |  |
| PUT | `/online-ordering/settings` | SA, Adm |  |
| GET | `/online-ordering/orders` | `ONLINE_ORDERS_HANDLE` |  |
| GET | `/online-ordering/orders/summary` | `ONLINE_ORDERS_HANDLE` |  |
| POST | `/online-ordering/orders/:id/accept` | `ONLINE_ORDERS_HANDLE` |  |
| POST | `/online-ordering/orders/:id/ready` | `ONLINE_ORDERS_HANDLE` |  |
| POST | `/online-ordering/orders/:id/decline` | `ONLINE_ORDERS_HANDLE` |  |
| POST | `/online-ordering/orders/:id/refunded` | `ONLINE_ORDERS_REFUND` |  |

### `api/src/modules/order-types/order-types.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/order-types` | Any signed-in user |  |
| POST | `/order-types` | `POS_CONFIG_MANAGE` |  |
| PATCH | `/order-types/:id` | `POS_CONFIG_MANAGE` |  |
| DELETE | `/order-types/:id` | `POS_CONFIG_MANAGE` |  |

### `api/src/modules/orders/orders.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/orders` | Any signed-in user |  |
| GET | `/orders/:id` | Any signed-in user |  |
| POST | `/orders` | `ORDER_SELL` |  |
| POST | `/orders/:id/items` | `ORDER_SELL` |  |
| PATCH | `/orders/:id/items/:itemId/status` | Any signed-in user |  |
| PATCH | `/orders/:id/items/:itemId/assignee` | Any signed-in user |  |
| PATCH | `/orders/:id/items/:itemId` | `ORDER_SELL` |  |
| PATCH | `/orders/:id/delivery` | `ORDER_SELL` |  |
| PATCH | `/orders/:id/customer` | `ORDER_SELL` |  |
| POST | `/orders/:id/member-discount` | `LOYALTY_ENROL` |  |
| DELETE | `/orders/:id/member-discount` | `LOYALTY_ENROL` |  |
| POST | `/orders/:id/redeem-reward` | `LOYALTY_ENROL` |  |
| PATCH | `/orders/:id/waiter` | `ORDER_SELL` |  |
| PATCH | `/orders/:id/notes` | `ORDER_SELL` |  |
| PATCH | `/orders/:id/source` | `ORDER_SELL` |  |
| POST | `/orders/:id/merge` | `ORDER_MERGE` |  |
| POST | `/orders/:id/move-items` | `ORDER_MERGE_MOVE` |  |
| POST | `/orders/:id/mark-awaiting-payment` | `ORDER_MERGE_MOVE` |  |
| POST | `/orders/:id/undo` | `ORDER_SELL` |  |
| POST | `/orders/:id/cancel` | `ORDER_VOID_DISCOUNT` |  |
| PATCH | `/orders/:id/discount` | `ORDER_VOID_DISCOUNT` |  |
| POST | `/orders/verify-approver` | `PAYMENT_TAKE` |  |
| POST | `/orders/:id/close` | `PAYMENT_TAKE` |  |
| POST | `/orders/:id/reassign-payment` | `PAYMENT_REASSIGN` |  |
| GET | `/orders/:id/duplicate-candidates` | `ORDER_VOID_DUPLICATE` |  |
| POST | `/orders/:id/void-duplicate` | `ORDER_VOID_DUPLICATE` |  |
| GET | `/orders/:id/returns` | `ORDER_RETURN` |  |
| GET | `/orders/:id/returns/:returnId/receipt-data` | `ORDER_RETURN` |  |
| POST | `/orders/:id/returns/:returnId/print` | `ORDER_RETURN` |  |
| POST | `/orders/:id/returns` | `ORDER_RETURN` |  |
| POST | `/orders/:id/move-to-customer` | `ORDER_MOVE_TO_CUSTOMER` |  |
| POST | `/orders/:id/paystack-checkout` | `PAYMENT_TAKE` |  |
| POST | `/orders/print-bill-preview` | Any signed-in user |  |
| POST | `/orders/:id/print-bill` | Any signed-in user |  |
| GET | `/orders/:id/receipt-data` | Any signed-in user |  |
| GET | `/orders/:id/receipt` | Any signed-in user |  |
| POST | `/orders/:id/receipt/email` | `ORDER_SELL` |  |

### `api/src/modules/orders/pos-dashboard.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/pos-dashboard/summary` | `POS_DASHBOARD_VIEW` |  |
| GET | `/pos-dashboard/today` | `TODAY_TAKINGS_VIEW` |  |
| GET | `/pos-dashboard/trend` | `POS_DASHBOARD_VIEW` |  |

### `api/src/modules/organizations/organizations.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/organizations/current` | Any signed-in user |  |
| PATCH | `/organizations/current` | SA, Adm |  |
| POST | `/organizations/current/logo` | SA |  |
| DELETE | `/organizations/current/logo` | SA |  |
| GET | `/organizations/paystack-status` | Any signed-in user |  |
| GET | `/organizations/current/directors` | Any signed-in user |  |
| POST | `/organizations/current/directors` | SA |  |
| PATCH | `/organizations/current/directors/:directorId` | SA |  |
| DELETE | `/organizations/current/directors/:directorId` | SA |  |

### `api/src/modules/payment-types/payment-types.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/payment-types` | Any signed-in user |  |
| POST | `/payment-types` | `POS_CONFIG_MANAGE` |  |
| PATCH | `/payment-types/:id` | `POS_CONFIG_MANAGE` |  |
| DELETE | `/payment-types/:id` | `POS_CONFIG_MANAGE` |  |

### `api/src/modules/payments/payments.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/payments` | SA, Adm, Acc |  |
| GET | `/payments/pos` | `POS_PAYMENTS_VIEW` |  |
| GET | `/payments/:id` | SA, Adm, Acc |  |
| POST | `/invoices/:invoiceId/payments` | SA, Adm, Acc |  |
| PATCH | `/payments/:id` | SA |  |
| DELETE | `/payments/:id` | SA, Adm |  |
| GET | `/payments/:id/receipt` | SA, Adm, Acc |  |

### `api/src/modules/paystack/paystack.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/paystack/banks` | Any signed-in user |  |
| POST | `/paystack/verify-account` | Any signed-in user |  |
| POST | `/organizations/setup-paystack` | SA, Adm | owner only |
| POST | `/invoices/:id/generate-payment-link` | Any signed-in user |  |
| POST | `/webhooks/paystack` | Public (no sign-in) |  |
| GET | `/paystack/verify/:reference` | Public (no sign-in) |  |
| POST | `/paystack/simulate-success` | Public (no sign-in) |  |
| DELETE | `/organizations/disconnect-paystack` | SA, Adm | owner only |

### `api/src/modules/platform/org-setup.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/org-setups` | `PlatformManagerGuard` |  |
| POST | `/org-setups` | `PlatformManagerGuard` |  |
| PATCH | `/org-setups/:id/owner` | `PlatformManagerGuard` |  |
| POST | `/org-setups/:id/invite` | `PlatformManagerGuard` |  |
| POST | `/org-setups/:id/resend-invite` | `PlatformManagerGuard` |  |
| GET | `/setup-access` | SA |  |
| DELETE | `/setup-access` | SA |  |
| GET | `/platform/managers` | `PlatformAdminGuard` |  |
| POST | `/platform/managers` | `PlatformAdminGuard` |  |
| DELETE | `/platform/managers/:userId` | `PlatformAdminGuard` |  |

### `api/src/modules/platform/platform.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/platform/war-room` | `PlatformAdminGuard` |  |
| GET | `/platform/admin-activity` | `PlatformAdminGuard` |  |
| GET | `/platform/dashboard` | `PlatformAdminGuard` |  |
| GET | `/platform/pos-dashboard` | `PlatformAdminGuard` |  |
| GET | `/platform/daily-orders` | `PlatformAdminGuard` |  |
| GET | `/platform/organizations` | `PlatformAdminGuard` |  |
| GET | `/platform/organizations/:id` | `PlatformAdminGuard` |  |
| PATCH | `/platform/organizations/:id` | `PlatformAdminGuard` |  |
| PATCH | `/platform/organizations/:id/trial` | `PlatformAdminGuard` |  |
| POST | `/platform/organizations/:id/subscription-payment` | `PlatformAdminGuard` |  |
| GET | `/platform/organizations/:id/go-live/preview` | `PlatformAdminGuard` |  |
| POST | `/platform/organizations/:id/go-live` | `PlatformAdminGuard` |  |
| GET | `/platform/vendor-payouts/pending` | `PlatformAdminGuard` |  |
| PATCH | `/platform/vendor-payouts/:vendorId/activate` | `PlatformAdminGuard` |  |
| GET | `/platform/users/by-email` | `PlatformAdminGuard` |  |
| POST | `/platform/users/:userId/organizations` | `PlatformAdminGuard` |  |
| PATCH | `/platform/users/:userId/organizations/:organizationId` | `PlatformAdminGuard` |  |
| DELETE | `/platform/users/:userId/organizations/:organizationId` | `PlatformAdminGuard` |  |

### `api/src/modules/platform/version.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/system/version` | Public (no sign-in) |  |

### `api/src/modules/pos-reports/pos-reports.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/pos-reports/sales-report` | `POS_SALES_REPORT_VIEW` |  |
| GET | `/pos-reports/item-sales` | `POS_REPORTS_VIEW` |  |

### `api/src/modules/printers/platform-printing.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/platform/organizations/:organizationId/printing` | `PlatformAdminGuard` |  |
| POST | `/platform/organizations/:organizationId/printing/scan` | `PlatformAdminGuard` |  |
| POST | `/platform/organizations/:organizationId/printing/printers/:printerId/test-print` | `PlatformAdminGuard` |  |
| GET | `/platform/organizations/:organizationId/printing/jobs/:jobId` | `PlatformAdminGuard` |  |

### `api/src/modules/printers/print-agent-pairing.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| POST | `/print-agent/pair` | Public (no sign-in) |  |

### `api/src/modules/printers/print-agent.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/print-agent/jobs` | Public (no sign-in) |  |
| POST | `/print-agent/discovered` | Public (no sign-in) |  |
| PATCH | `/print-agent/jobs/:id` | Public (no sign-in) |  |
| POST | `/print-agent/logs` | Public (no sign-in) |  |

### `api/src/modules/printers/printers.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/printers` | Any signed-in user |  |
| GET | `/printers/agent-token/status` | SA, Adm |  |
| POST | `/printers/agent-token/rotate` | SA, Adm |  |
| POST | `/printers/agent-pairing-code` | SA, Adm |  |
| GET | `/printers/discovery` | SA, Adm |  |
| POST | `/printers/discovery/scan` | SA, Adm |  |
| GET | `/printers/print-jobs/:jobId` | SA, Adm |  |
| POST | `/printers/print-jobs/:jobId/retry` | `PRINT_RETRY` |  |
| GET | `/printers/:id` | Any signed-in user |  |
| POST | `/printers` | SA, Adm |  |
| PATCH | `/printers/:id` | SA, Adm |  |
| POST | `/printers/:id/test-print` | SA, Adm |  |
| PUT | `/printers/:id/categories` | SA, Adm |  |
| DELETE | `/printers/:id` | SA, Adm |  |

### `api/src/modules/reconciliation/reconciliation.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/reconciliation/days` | `RECONCILIATION_VIEW` |  |
| GET | `/reconciliation/days/:date` | `RECONCILIATION_VIEW` |  |
| GET | `/reconciliation/statements` | `RECONCILIATION_VIEW` |  |
| POST | `/reconciliation/statements` | `RECONCILIATION_MANAGE` |  |
| DELETE | `/reconciliation/statements/:id` | `RECONCILIATION_MANAGE` |  |
| PATCH | `/reconciliation/lines/:id` | `RECONCILIATION_MANAGE` |  |
| POST | `/reconciliation/lines/:id/send-to-queue` | `RECONCILIATION_MANAGE` |  |
| PUT | `/reconciliation/terminals/:terminalId` | `RECONCILIATION_MANAGE` |  |

### `api/src/modules/reports/reports.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/reports/pdf` | SA, Adm, Acc | plan PRO |
| GET | `/reports/summary` | SA, Adm, Acc | plan PRO |
| GET | `/reports/income` | SA, Adm, Acc | plan PRO |
| GET | `/reports/expenses` | SA, Adm, Acc | plan PRO |
| GET | `/reports/outstanding` | SA, Adm, Acc | plan PRO |
| GET | `/reports/cashflow` | SA, Adm, Acc | plan PRO |
| GET | `/reports/top-services` | SA, Adm, Acc | plan PRO |
| GET | `/reports/top-products` | SA, Adm, Acc | plan PRO |

### `api/src/modules/shifts/shifts.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/shifts` | Any signed-in user |  |
| GET | `/shifts/current` | Any signed-in user |  |
| GET | `/shifts/:id` | Any signed-in user |  |
| GET | `/shifts/:id/preview-close` | Any signed-in user |  |
| GET | `/shifts/:id/report` | Any signed-in user |  |
| POST | `/shifts/open` | `SHIFT_OPEN_CLOSE` |  |
| POST | `/shifts/open-backdated` | `SHIFT_BACKDATE` |  |
| POST | `/shifts/:id/close` | `SHIFT_OPEN_CLOSE` |  |

### `api/src/modules/subscription/subscription.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/subscription/current` | Any signed-in user |  |
| POST | `/subscription/subscribe` | SA, Adm, Mgr, Sup | owner only |
| GET | `/subscription/direct-debit/banks` | Any signed-in user |  |
| POST | `/subscription/direct-debit/setup` | SA, Adm | owner only |
| POST | `/subscription/direct-debit/charge` | SA, Adm | owner only |
| DELETE | `/subscription/direct-debit` | SA, Adm | owner only |
| PATCH | `/subscription/auto-renew` | SA, Adm | owner only |
| POST | `/subscription/cancel` | SA | owner only |
| POST | `/subscription/verify-payment` | Any signed-in user | owner only |
| GET | `/subscription/payment-history` | Any signed-in user |  |

### `api/src/modules/support-agent/support-agent.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| POST | `/platform/support-agent/draft` | `PlatformAdminGuard` |  |
| GET | `/platform/support-agent/turns/:turnId` | `PlatformAdminGuard` |  |
| POST | `/platform/support-agent/turns/:turnId/handover` | `PlatformAdminGuard` |  |
| PATCH | `/platform/support-agent/turns/:turnId` | `PlatformAdminGuard` |  |

### `api/src/modules/tables/tables.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/restaurant-tables` | Any signed-in user |  |
| GET | `/restaurant-tables/:id` | Any signed-in user |  |
| POST | `/restaurant-tables` | `TABLE_MANAGE` |  |
| PATCH | `/restaurant-tables/bulk-assign-order-type` | `TABLE_MANAGE` |  |
| PATCH | `/restaurant-tables/:id` | `TABLE_MANAGE` |  |
| PATCH | `/restaurant-tables/:id/status` | Any signed-in user |  |
| DELETE | `/restaurant-tables/:id` | `TABLE_MANAGE` |  |

### `api/src/modules/tax/tax.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/tax/deductible-summary` | SA, Adm, Acc | plan PRO |
| GET | `/tax/filing-pack/preview` | SA, Adm, Acc | plan PRO |
| POST | `/tax/filing-pack/download/pdf-summary` | SA, Adm, Acc | plan PRO |
| POST | `/tax/filing-pack/download/csv` | SA, Adm, Acc | plan PRO |
| GET | `/tax/report-logs` | SA, Adm | plan PRO |

### `api/src/modules/users/users.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/users` | `STAFF_MANAGE` |  |
| GET | `/users/directory` | Any signed-in user |  |
| GET | `/users/:id/waiter-history` | Any signed-in user |  |
| GET | `/users/:id` | `STAFF_MANAGE` |  |
| POST | `/users` | `STAFF_MANAGE` |  |
| PATCH | `/users/:id` | `STAFF_MANAGE` |  |
| POST | `/users/:id/resend-invite` | `STAFF_MANAGE` |  |
| POST | `/users/me/pin` | Any signed-in user |  |
| POST | `/users/:id/pin` | `STAFF_MANAGE` |  |
| DELETE | `/users/:id/pin` | `STAFF_MANAGE` |  |
| DELETE | `/users/:id` | `STAFF_MANAGE` |  |

### `api/src/modules/vendors/vendors.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/vendors` | Any signed-in user | plan PRO |
| GET | `/vendors/:id` | Any signed-in user | plan PRO |
| POST | `/vendors` | SA, Adm | plan PRO, owner only |
| PATCH | `/vendors/:id` | SA | plan PRO, owner only |
| POST | `/vendors/:id/pay` | SA, Adm | plan PRO, owner only |
| DELETE | `/vendors/:id` | SA | plan PRO, owner only |

### `api/src/modules/wallet/wallet.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/customers/:customerId/wallet` | Any signed-in user |  |
| GET | `/customers/:customerId/wallet/transactions` | Any signed-in user |  |
| POST | `/customers/:customerId/wallet/topup` | `WALLET_TOPUP` |  |
| POST | `/customers/:customerId/wallet/adjust` | `WALLET_ADJUST` |  |

### `api/src/modules/whatsapp/whatsapp.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/whatsapp/webhook` | Public (no sign-in) |  |
| POST | `/whatsapp/webhook` | Public (no sign-in) |  |

### `api/src/modules/wrapped/wrapped-platform.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/platform/wrapped/summary` | `PlatformAdminGuard` |  |
| GET | `/platform/wrapped/replies` | `PlatformAdminGuard` |  |

### `api/src/modules/wrapped/wrapped-public.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/public/wrapped/:token` | Public (no sign-in) |  |
| POST | `/public/wrapped/:token/event` | Public (no sign-in) |  |

### `api/src/modules/wrapped/wrapped.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/wrapped/settings` | `LOYALTY_CONFIGURE` |  |
| PUT | `/wrapped/settings` | `LOYALTY_CONFIGURE` |  |
| POST | `/wrapped/generate` | `LOYALTY_CONFIGURE` |  |
| GET | `/wrapped/links` | `LOYALTY_CONFIGURE` |  |
| POST | `/wrapped/customers/:customerId/revoke` | `LOYALTY_CONFIGURE` |  |
| GET | `/wrapped/send/preview` | `LOYALTY_CONFIGURE` |  |
| POST | `/wrapped/send/all` | `LOYALTY_CONFIGURE` |  |
| POST | `/wrapped/customers/:customerId/send` | `LOYALTY_CONFIGURE` |  |
| POST | `/wrapped/customers/:customerId/send-test` | `LOYALTY_CONFIGURE` |  |
| GET | `/wrapped/analytics` | `LOYALTY_CONFIGURE` |  |

### `api/src/modules/year-review/year-review.controller.ts`

| Method | Path | Who | Other gates |
|---|---|---|---|
| GET | `/year-in-review` | `YEAR_IN_REVIEW_VIEW` |  |

## NEEDS REVIEW: writes with no role check on the route

Any signed-in user of the business, whatever their role, reaches these. Many are fine (a user changing their own PIN) or are checked inside the service; each needs a person to confirm.

- POST `/auth/switch-org` (`api/src/modules/auth/auth.controller.ts`, `switchOrganization`)
- POST `/auth/organizations` (`api/src/modules/auth/auth.controller.ts`, `createOrganization`)
- POST `/auth/verify-password` (`api/src/modules/auth/auth.controller.ts`, `verifyPassword`)
- POST `/impersonation/exit` (`api/src/modules/auth/impersonation.controller.ts`, `exit`)
- POST `/clients` (`api/src/modules/clients/clients.controller.ts`, `create`)
- PATCH `/clients/:id` (`api/src/modules/clients/clients.controller.ts`, `update`)
- DELETE `/clients/:id` (`api/src/modules/clients/clients.controller.ts`, `remove`)
- POST `/customers` (`api/src/modules/customers/customers.controller.ts`, `create`)
- PATCH `/customers/:id` (`api/src/modules/customers/customers.controller.ts`, `update`)
- DELETE `/customers/:id` (`api/src/modules/customers/customers.controller.ts`, `remove`)
- POST `/invoices` (`api/src/modules/invoices/invoices.controller.ts`, `create`)
- PATCH `/invoices/:id` (`api/src/modules/invoices/invoices.controller.ts`, `update`)
- POST `/invoices/:id/send` (`api/src/modules/invoices/invoices.controller.ts`, `markAsSent`)
- POST `/invoices/:id/send-reminder` (`api/src/modules/invoices/invoices.controller.ts`, `sendReminder`)
- POST `/invoices/:id/send-whatsapp-reminder` (`api/src/modules/invoices/invoices.controller.ts`, `sendWhatsappReminder`)
- POST `/invoices/:id/duplicate` (`api/src/modules/invoices/invoices.controller.ts`, `duplicate`)
- POST `/invoices/:id/share` (`api/src/modules/invoices/invoices.controller.ts`, `generateShareToken`)
- PATCH `/orders/:id/items/:itemId/status` (`api/src/modules/orders/orders.controller.ts`, `updateItemStatus`)
- PATCH `/orders/:id/items/:itemId/assignee` (`api/src/modules/orders/orders.controller.ts`, `updateItemAssignee`)
- POST `/orders/print-bill-preview` (`api/src/modules/orders/orders.controller.ts`, `printBillPreview`)
- POST `/orders/:id/print-bill` (`api/src/modules/orders/orders.controller.ts`, `printBill`)
- POST `/paystack/verify-account` (`api/src/modules/paystack/paystack.controller.ts`, `verifyAccount`)
- POST `/invoices/:id/generate-payment-link` (`api/src/modules/paystack/paystack.controller.ts`, `generatePaymentLink`)
- POST `/subscription/verify-payment` (`api/src/modules/subscription/subscription.controller.ts`, `verifyPayment`)
- PATCH `/restaurant-tables/:id/status` (`api/src/modules/tables/tables.controller.ts`, `updateStatus`)
- POST `/users/me/pin` (`api/src/modules/users/users.controller.ts`, `setOwnPin`)
</article>

<article path="generated/screens-and-access.md">
# Screens and what gates them

<!-- Generated by scripts/kb/generate-kb.mjs. Do not edit by hand: change the code or docs/kb/explanations/*.json, then run `node scripts/kb/generate-kb.mjs`. -->

Source: `client/src/App.tsx` (routes and their gates) and the menus in `client/src/components/layout/Sidebar.tsx` and `AppLayout.tsx` (labels).

Gates stack: a screen is reachable only when every gate passes. Roles in a gate are abbreviated as in `roles-and-permissions.md`; a permission name means the roles in that row of the matrix. Users of a gated-off screen are usually redirected, so "I can't open X" often means a gate failed.

| Path | Menu label | Page | Gates |
|---|---|---|---|
| `/login` |  | `LoginPage` | public; signed-out only |
| `/register` |  | `RegisterPage` | public; signed-out only |
| `/pin` |  | `PinLoginPage` | public |
| `/check-email` |  | `CheckEmailPage` | public |
| `/verify-email` |  | `VerifyEmailPage` | public |
| `/set-password` |  | `SetPasswordPage` | public |
| `/forgot-password` |  | `ForgotPasswordPage` | public |
| `/reset-password` |  | `ResetPasswordPage` | public |
| `/auth/google/callback` |  | `GoogleCallbackPage` | public |
| `/payment/callback` |  | `PaymentCallbackPage` | public |
| `/i/:token` |  | `PublicInvoicePage` | public |
| `/wrapped/:token` |  | `WrappedStoryPage` | public |
| `/order/:slug` |  | `OrderPage` | public |
| `/order-status/:reference` |  | `OrderStatusPage` | public |
| `/p/:slug` |  | `ShortLinkRedirectPage` | public |
| `/debug-sentry` |  | `DebugSentryPage` | public |
| `/dashboard` | Dashboard / Overview | `DashboardPage` | plan PRO+ |
| `/vendors` | Vendors | `VendorsListPage` | plan PRO+ |
| `/vendors/:id` |  | `VendorDetailPage` | plan PRO+ |
| `/expenses` | Expenses | `ExpensesListPage` | plan PRO+ |
| `/expenses/new` |  | `NewExpensePage` | plan PRO+; hidden when the subscription is read-only |
| `/expenses/bulk-recategorize` |  | `BulkRecategorizePage` | plan PRO+; hidden when the subscription is read-only |
| `/insights` |  | `InsightsPage` | plan PRO+ |
| `/reports` | Reports | `ReportsPage` | plan PRO+; module INVOICING |
| `/tax` | Tax | `TaxFilingPackPage` | plan PRO+; module INVOICING |
| `/ai-chat` | AI Chat | `AiChatPage` | plan PRO+; module INVOICING |
| `/clients` | Clients | `ClientsListPage` | module INVOICING |
| `/clients/new` |  | `NewClientPage` | module INVOICING; hidden when the subscription is read-only |
| `/clients/:id/edit` |  | `EditClientPage` | module INVOICING; hidden when the subscription is read-only |
| `/clients/:id` |  | `ClientDetailPage` | module INVOICING |
| `/vendors/new` |  | `NewVendorPage` | plan PRO+; hidden when the subscription is read-only; SA, Adm |
| `/vendors/:id/edit` |  | `EditVendorPage` | plan PRO+; hidden when the subscription is read-only; SA |
| `/invoices` | Invoices | `InvoicesListPage` | module INVOICING |
| `/invoices/new` |  | `NewInvoicePage` | module INVOICING; hidden when the subscription is read-only |
| `/invoices/:id` |  | `InvoiceDetailPage` | module INVOICING |
| `/payments` | Payments | `PaymentsListPage` | module INVOICING |
| `/payments/:id/edit` |  | `EditPaymentPage` | hidden when the subscription is read-only; SA |
| `/expenses/:id/edit` |  | `EditExpensePage` | plan PRO+; hidden when the subscription is read-only; SA |
| `/inventory` | (inventoryLabel) / Inventory | `InventoryPage` | plan PRO+ |
| `/pos/dashboard` | Dashboard | `PosDashboardPage` | module POS; `POS_DASHBOARD_VIEW` |
| `/pos/payment-types` | Payment Types | `PaymentTypesPage` | module POS |
| `/pos/waiters/:id` |  | `WaiterDetailPage` | module POS |
| `/pos/order/new` | Sell | `PosCheckoutRoute` | module POS |
| `/pos/orders` | (ordersLabel) / Orders | `OrdersListPage` | module POS |
| `/pos/orders/:id` |  | `OrderDetailPage` | module POS |
| `/pos/online-orders` |  | `OnlineOrdersPage` | module POS; `ONLINE_ORDERS_HANDLE` |
| `/pos/shift` | Shift | `ShiftPage` | module POS |
| `/pos/customers` | Customers | `CustomersListPage` | module POS |
| `/pos/customers/:id` |  | `CustomerDetailPage` | module POS |
| `/pos/menu` | Menu | `MenuManagementPage` | module POS; RESTAURANT mode |
| `/pos/menu/:id` |  | `MenuItemDetailPage` | module POS; RESTAURANT mode |
| `/pos/categories` | Categories | `MenuCategoriesPage` | module POS; RESTAURANT mode |
| `/pos/order-types` | Order Types | `OrderTypesPage` | module POS; RESTAURANT mode |
| `/pos/tables` | Tables | `TablesFloorPage` | module POS; RESTAURANT mode |
| `/pos/kitchen` | Kitchen | `KitchenTicketsPage` | module POS; RESTAURANT mode; Pass, Run, Kit, Mgr, Sup, Adm, SA |
| `/pos/drinks` | Drinks | `DrinksTicketsPage` | module POS; RESTAURANT mode; Pass, Run, Kit, Mgr, Sup, Adm, SA |
| `/pos/reports` | POS Reports / Reports | `PosReportsPage` | module POS; `POS_REPORTS_VIEW` |
| `/pos/leaderboard` | Leaderboard | `LeaderboardPage` | module POS; `LEADERBOARD_VIEW` |
| `/pos/loyalty` | Loyalty | `LoyaltyReportPage` | module POS; `LOYALTY_REPORT` |
| `/pos/payments` | Payments | `PosPaymentsPage` | module POS; `POS_PAYMENTS_VIEW` |
| `/pos/reconciliation` | Daily Reconciliation | `ReconciliationPage` | module POS; `RECONCILIATION_VIEW` |
| `/pos/unreconciled-transfers` | Unreconciled Transfers | `UnreconciledTransfersPage` | module POS; `UNRECONCILED_TRANSFERS` |
| `/pos/ai-chat` | AI Chat | `PosAiChatPage` | module POS; plan PRO+; Adm, SA |
| `/admin` |  | `AdminDashboardPage` |  |
| `/setups` |  | `BusinessSetupsPage` |  |
| `/businesses` |  | `AllBusinessesPage` |  |
| `/settings` | Settings | `SettingsPage` |  |
| `/settings/organization` |  | `OrganizationPage` |  |
| `/settings/directors` |  | `DirectorsPage` |  |
| `/settings/users` | Users | `UsersPage` | `STAFF_MANAGE` |
| `/settings/billing` | Billing & Plans | `BillingPage` |  |
| `/settings/paystack` |  | `PaystackPage` |  |
| `/settings/collections` |  | `CollectionsPage` | SA, Adm, Acc, Stf |
| `/settings/categories` |  | `CategoriesPage` |  |
| `/settings/services` | Services | `ServiceItemsPage` |  |
| `/settings/printers` |  | `PrintersPage` | SA, Adm |
| `/settings/moniepoint` |  | `MoniepointPage` | SA, Adm |
| `/settings/loyalty` |  | `LoyaltyPage` | SA, Adm |
| `/settings/online-ordering` |  | `OnlineOrderingPage` | SA, Adm |
| `/settings/delivery-areas` |  | `DeliveryAreasPage` | SA, Adm |
| `/settings/year-in-review` |  | `WrappedSettingsPage` | SA, Adm |
| `/year-in-review` |  | `OwnerYearReviewPage` | SA, Adm |
| `/settings/changelog` |  | `ChangelogPage` |  |
| `/` |  | `HomeRedirect` | public |
| `*` |  | `Navigate` | public |
</article>

<article path="generated/status-glossary.md">
# Status and option glossary

<!-- Generated by scripts/kb/generate-kb.mjs. Do not edit by hand: change the code or docs/kb/explanations/*.json, then run `node scripts/kb/generate-kb.mjs`. -->

Every fixed set of values in `api/prisma/schema.prisma` (statuses, types, modes). "Meaning" is the plain-language explanation from `docs/kb/explanations/statuses.json`, keyed `Enum.VALUE`; "Code note" is the developer comment in the schema.

25 of 183 values have a plain-language meaning.

## UserRole

Enums

| Value | Meaning | Code note |
|---|---|---|
| `SUPER_ADMIN` |  |  |
| `ADMIN` |  |  |
| `ACCOUNTANT` |  |  |
| `STAFF` |  |  |
| `MANAGER` |  | POS-only-org roles — STAFF/ACCOUNTANT don't apply there; see api/src/common/decorators/roles.decorator.ts. |
| `SUPERVISOR` |  |  |
| `CASHIER` |  |  |
| `WAITER` |  |  |
| `PASS` |  |  |
| `RUNNER` |  |  |
| `KITCHEN` |  | The person actually making the food/drink — assignable to an order item once it's picked up, distinct from PASS/RUNNER (who ferry tickets/food, not necessarily the maker). |
| `STOREKEEPER` |  | Counts, receives and writes off stock in the back room — no selling, no till. Retail and restaurant. |

## OrgModule

Which feature modules an organization has access to. Distinct from `businessType` (a free-text personalization category) — this is the switch that gates the POS and Invoicing nav groups/routes.

| Value | Meaning | Code note |
|---|---|---|
| `POS` |  |  |
| `INVOICING` |  |  |
| `BOTH` |  |  |

## InvoiceStatus

| Value | Meaning | Code note |
|---|---|---|
| `DRAFT` |  |  |
| `SENT` |  |  |
| `PAID` |  |  |
| `PARTIALLY_PAID` |  |  |
| `OVERDUE` |  |  |
| `CANCELLED` |  |  |

## PaymentMethod

| Value | Meaning | Code note |
|---|---|---|
| `CASH` |  |  |
| `BANK_TRANSFER` |  |  |
| `CARD` |  |  |
| `PAYSTACK` |  |  |
| `WALLET` |  |  |
| `OTHER` |  |  |

## WalletTransactionType

| Value | Meaning | Code note |
|---|---|---|
| `TOPUP` |  |  |
| `ORDER_DEBIT` |  |  |
| `REFUND` |  |  |
| `ADJUSTMENT` |  |  |

## WhatsappMessageStatus

| Value | Meaning | Code note |
|---|---|---|
| `PENDING` |  |  |
| `SENT` |  |  |
| `DELIVERED` |  |  |
| `READ` |  |  |
| `FAILED` |  |  |

## InvoiceCollectionState

| Value | Meaning | Code note |
|---|---|---|
| `SCHEDULED` |  |  |
| `REMINDING` |  |  |
| `PROMISED` |  |  |
| `PAID` |  |  |
| `CLOSED` |  |  |
| `OWNER_ATTENTION` |  |  |

## InvoiceCollectionMode

| Value | Meaning | Code note |
|---|---|---|
| `APPROVE` |  |  |
| `AUTO` |  |  |

## InvoiceCollectionReminderStatus

| Value | Meaning | Code note |
|---|---|---|
| `PENDING_APPROVAL` |  |  |
| `SENDING` |  |  |
| `SENT` |  |  |
| `FAILED` |  |  |
| `SKIPPED` |  |  |

## TokenType

| Value | Meaning | Code note |
|---|---|---|
| `EMAIL_VERIFICATION` |  |  |
| `PASSWORD_SETUP` |  |  |
| `PASSWORD_RESET` |  |  |

## StockMovementType

| Value | Meaning | Code note |
|---|---|---|
| `RESTOCK` |  |  |
| `ADJUSTMENT` |  |  |
| `INVOICE_RESERVED` |  |  |
| `INVOICE_DEDUCTED` |  |  |
| `RESERVATION_RELEASED` |  |  |
| `ORDER_DEDUCTED` |  |  |
| `SALE_RETURNED` |  | Goods a shopper brought back that went back on the shelf, and ones that did not (zero quantity, kept so the write-off shows in the item's history). |
| `RETURN_WRITTEN_OFF` |  |  |

## PosMode

Which checkout flow and catalog shape an organization uses — gates whether the client routes to the menu/table/kitchen-ticket flow or the barcode-scan retail checkout, and whether OrderItem.inventoryItemId (direct SKU sale) is accepted instead of menuItemId.

| Value | Meaning | Code note |
|---|---|---|
| `RESTAURANT` |  |  |
| `RETAIL` |  |  |

## VatCategory

Per-product VAT treatment for retail SKUs (e.g. zero-rated groceries vs. standard-rated goods) — distinct from the restaurant side's single org-level vatEnabled/vatApplied flags, since a supermarket's basket mixes rates within one order.

| Value | Meaning | Code note |
|---|---|---|
| `STANDARD` |  |  |
| `ZERO_RATED` |  |  |
| `EXEMPT` |  |  |

## PlanTier

| Value | Meaning | Code note |
|---|---|---|
| `FREE` |  |  |
| `STARTER` |  |  |
| `PRO` |  |  |
| `BUSINESS` |  |  |

## SubscriptionStatus

| Value | Meaning | Code note |
|---|---|---|
| `TRIALING` | On the free trial. When the trial ends without payment, the business goes read-only. |  |
| `ACTIVE` | Paid and current. |  |
| `PAST_DUE` | Not used: nothing in the app sets it. A renewal that fails leaves the subscription active until its end date, then it expires. |  |
| `CANCELLED` | Won't renew. Everything works until the paid period ends; then it expires and the business goes read-only. |  |
| `EXPIRED` | The paid period or trial ended without payment. The whole business is read-only, including taking orders, until an admin renews. A bank debit that is still settling gets a short grace period first. |  |

## BillingPeriod

| Value | Meaning | Code note |
|---|---|---|
| `MONTHLY` |  |  |
| `QUARTERLY` |  |  |
| `BIANNUAL` |  |  |
| `ANNUAL` |  |  |

## TaxCategory

| Value | Meaning | Code note |
|---|---|---|
| `RENT` |  |  |
| `SALARIES` |  |  |
| `UTILITIES` |  |  |
| `MARKETING` |  |  |
| `TRANSPORT` |  |  |
| `PROFESSIONAL_FEES` |  |  |
| `LOAN_INTEREST` |  |  |
| `CAPITAL_ASSETS` |  |  |
| `NON_DEDUCTIBLE` |  |  |
| `UNCATEGORIZED` |  |  |

## DirectDebitStatus

| Value | Meaning | Code note |
|---|---|---|
| `PENDING` |  |  |
| `ACTIVE` |  |  |
| `REVOKED` |  |  |

## PaystackSubaccountStatus

| Value | Meaning | Code note |
|---|---|---|
| `PENDING` |  |  |
| `ACTIVE` |  |  |
| `FAILED` |  |  |

## TableStatus

| Value | Meaning | Code note |
|---|---|---|
| `AVAILABLE` | Free for new guests. |  |
| `OCCUPIED` | Has an open order. |  |
| `RESERVED` | Held for a booking. |  |
| `NEEDS_CLEANING` | The guests have paid and left; the table needs clearing before it's free again. |  |

## HeldSaleStatus

| Value | Meaning | Code note |
|---|---|---|
| `HELD` |  |  |
| `RECALLED` |  | Picked back up at a till — the cart was loaded for checkout. |
| `DISCARDED` |  | Thrown away by staff, with the audit trail kept (who, when). |
| `EXPIRED` |  | Left parked past the retention window and swept away by the system. |

## OrderStatus

Where an order is in its life, from being taken to being paid or cancelled.

| Value | Meaning | Code note |
|---|---|---|
| `DRAFT` | Not used any more. A few old orders still have it. | No longer written by any app code (the draft-order feature was reverted) — kept here only because real rows with this status already exist in the database from when it was briefly live, and Prisma errors deserializing a status value it doesn't know about. |
| `OPEN` | Taken and being served. Items can still be added. |  |
| `IN_KITCHEN` | Sent to the kitchen. Items can still be added. |  |
| `READY` | The kitchen has finished it. Still open for more items. |  |
| `CLOSED_PAID` | Fully paid. It can't be voided or changed. |  |
| `CLOSED_UNPAID` | Waiting for payment: a waiter marked it ready for payment, or part of the bill has been paid. It can still be paid or voided. |  |
| `CANCELLED` | Voided by a cashier or above, or taken back by the waiter within the undo window. |  |
| `MERGED` | Its items were moved onto another bill. Not a void, and not counted as one in reports. | Folded into another order (merge, or move-all-items) — not a void. Kept distinct from CANCELLED so voids/cancellation reporting and the accounting feed don't count merges. |

## OrderItemStatus

| Value | Meaning | Code note |
|---|---|---|
| `PENDING` | Ordered; the kitchen hasn't started it. It can still be edited. |  |
| `ON_IT` | The kitchen or bar has started it. It can no longer be edited. |  |
| `PASS` | Made and waiting at the pass to be taken to the table. |  |
| `SERVED` | Taken to the table. Its status can't change any more. |  |

## ShiftStatus

| Value | Meaning | Code note |
|---|---|---|
| `OPEN` |  |  |
| `CLOSED` |  |  |

## MenuCategoryKind

| Value | Meaning | Code note |
|---|---|---|
| `FOOD` |  |  |
| `DRINK` |  |  |
| `OTHER` |  |  |

## PrinterConnectionType

| Value | Meaning | Code note |
|---|---|---|
| `NETWORK` |  |  |
| `USB` |  |  |
| `BLUETOOTH` |  |  |

## PrintJobStatus

| Value | Meaning | Code note |
|---|---|---|
| `PENDING` | Waiting for the print agent to collect it. |  |
| `DISPATCHED` | Collected by the print agent and being sent to the printer. |  |
| `SENT` | The print agent sent it to the printer. Tarione can't tell whether paper came out. |  |
| `FAILED` | Didn't print: the printer couldn't be reached, or the print agent was offline for more than 10 minutes. |  |

## PhoneCreditSource

| Value | Meaning | Code note |
|---|---|---|
| `ORDER` |  |  |
| `PAY` |  |  |
| `QUICK_ADD` |  |  |
| `CUSTOMER_FORM` |  |  |

## CollectionPeriodStatus

| Value | Meaning | Code note |
|---|---|---|
| `OPEN` |  |  |
| `LOCKED` |  |  |

## CollectionZone

| Value | Meaning | Code note |
|---|---|---|
| `RED` |  |  |
| `NORMAL` |  |  |
| `GREEN` |  |  |

## SheetSyncTab

| Value | Meaning | Code note |
|---|---|---|
| `ORDER_ITEMS` |  |  |
| `WALLET_TRANSACTIONS` |  |  |

## InvoiceWriteOffReason

| Value | Meaning | Code note |
|---|---|---|
| `DISPUTED` |  |  |
| `GOODWILL` |  |  |
| `BAD_DEBT` |  |  |
| `OTHER` |  |  |

## MoniepointUnreconciledTransferSource

| Value | Meaning | Code note |
|---|---|---|
| `TRANSFER` |  |  |
| `CARD` |  |  |

## MoniepointUnreconciledTransferStatus

| Value | Meaning | Code note |
|---|---|---|
| `PENDING_REVIEW` |  |  |
| `RESOLVED` |  |  |
| `IGNORED` |  |  |

## UnreconciledTransferResolutionType

How a transfer was actually accounted for — distinct from `status` (PENDING_REVIEW is always null here; RESOLVED splits into ORDER vs WALLET_TOPUP; IGNORED is always OTHER). Lets the UI show "Applied to Table 4" vs "Credited to Jane's wallet" vs a plain dismissal instead of just a generic "Resolved"/"Ignored" badge.

| Value | Meaning | Code note |
|---|---|---|
| `ORDER` |  |  |
| `WALLET_TOPUP` |  |  |
| `OTHER` |  |  |

## UnitOfMeasure

| Value | Meaning | Code note |
|---|---|---|
| `KG` |  |  |
| `G` |  |  |
| `L` |  |  |
| `ML` |  |  |
| `UNIT` |  |  |

## ChatContext

| Value | Meaning | Code note |
|---|---|---|
| `INVOICING` |  |  |
| `POS` |  |  |

## WrappedSendStatus

| Value | Meaning | Code note |
|---|---|---|
| `PENDING` |  |  |
| `SENT` |  |  |
| `FAILED` |  |  |
| `SKIPPED` |  |  |

## OnlineOrderStatus

| Value | Meaning | Code note |
|---|---|---|
| `AWAITING_PAYMENT` |  | Checkout started; no money confirmed. Nothing about it is visible to the kitchen. |
| `PAID` |  | Money confirmed and a real Order exists (orderId). |
| `EXPIRED` |  | The payment window passed with no payment. |
| `NEEDS_REVIEW` |  | Money arrived that the restaurant is not fulfilling as ordered (late or short payment, or the order was voided). Someone has to refund or sort it out; see reviewReason. |

## OnlineFulfilment

| Value | Meaning | Code note |
|---|---|---|
| `PICKUP` |  |  |
| `DELIVERY` |  |  |

## LoyaltyEnrolSource

| Value | Meaning | Code note |
|---|---|---|
| `ORDER` |  |  |
| `PAY` |  |  |
| `QUICK_ADD` |  |  |
| `CUSTOMER_FORM` |  |  |

## LoyaltyLedgerType

| Value | Meaning | Code note |
|---|---|---|
| `SPEND` |  |  |
| `ADJUSTMENT` |  |  |
| `REVERSAL` |  |  |

## LoyaltyRewardStatus

| Value | Meaning | Code note |
|---|---|---|
| `AVAILABLE` |  |  |
| `REDEEMED` |  |  |
| `EXPIRED` |  |  |
| `CANCELLED` |  |  |

## LoyaltyMessageKind

| Value | Meaning | Code note |
|---|---|---|
| `WELCOME` |  |  |
| `REWARD_EARNED` |  |  |

## LoyaltyMessageStatus

| Value | Meaning | Code note |
|---|---|---|
| `PENDING` |  |  |
| `SENT` |  |  |
| `FAILED` |  |  |
| `SKIPPED` |  |  |
</article>
