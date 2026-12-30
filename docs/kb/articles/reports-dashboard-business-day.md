---
sources:
  - api/src/common/shift-hours.ts
  - api/src/modules/orders/pos-dashboard.service.ts
  - api/src/modules/pos-reports/**
  - client/src/pages/pos/PosDashboardPage.tsx
  - api/src/modules/group-dashboard/**
  - client/src/pages/group/**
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

- **Top Selling Items** are the ten that brought in the most money in the period: menu items in a restaurant,
  products in a shop. For the full list use the item sales report.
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
- **US dollar items** (menu items priced in dollars) are never added to a naira figure. The **Sales** card shows
  their total on its own line under the naira sales, and the total at the bottom of the card shows naira and
  dollars side by side. The WhatsApp summary lists them too. The **All businesses** page does the same, for the group total and
  for each business.
- **Average order value** is naira sales divided by closed orders, leaving out orders charged only in dollars.
  The dollar average, over orders with dollar items, is shown under it.

## Sales report (Manager and up)

Gross and net sales with a comparison, a breakdown by department, category and item, best and worst sellers,
dayparts, order types, payments, staff, and a **controls** block with voids and discounts (and, for retail, returns: goods taken back that period, counted on the day they came back and taken off net sales and VAT). Can be downloaded
as CSV or printed (**Print / PDF**).

- **US dollar items**: menu items priced in dollars get their own section (quantity and dollar total), shown only when
  some were sold. They're in the CSV too. They still count as orders and items sold, but add
  nothing to naira sales.
- Each sale counts once. If an item is in several categories, it's counted under the **most specific** one
  (the category with the fewest items).
- The comparison: a month is compared with the same dates last month; a day or a week with the same
  weekdays a week earlier; anything else with the equally long period just before.

## Item sales report

How many of each item sold over a date range, optionally between two times of day. Menu items priced in US
dollars also get their own **US Dollar Items** section, in dollars; they add nothing to the naira amounts. Waiters see only their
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
