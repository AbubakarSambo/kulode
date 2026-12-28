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
  order on the order screen, or for a single sale on a shop's **Sell** page.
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
