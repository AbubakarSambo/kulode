---
sources:
  - api/src/config/configuration.ts
  - client/src/App.tsx
  - client/src/components/layout/**
---

# Tarione feature inventory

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
- **Retail checkout** (`Sell`, retail mode): scan or search, checkout. VAT can be left off a whole sale;
  there's no per-product VAT.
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
- **How a docket picks its printer**: routing is set **per printer**.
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
- **Support chat** (everyone, where Tarione has switched it on): the **Help** button. Ask Tarione support how to
  do something or what's wrong. See [support-chat.md](support-chat.md).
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

## Internal notes (not for customers)

Source: the code at `main` (9e24ba1), read on 2026-12-12. Taken from routes, menus, permissions, the
database schema and API endpoints. Nothing here has been clicked through in the app yet.
