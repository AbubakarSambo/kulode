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
