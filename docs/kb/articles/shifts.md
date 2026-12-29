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

If any menu items priced in US dollars were sold, the shift email lists them under **US dollar items (not in the
figures above)**. The downloaded shift report (PDF) lists them under **US Dollar Items**. The WhatsApp message
shows naira only.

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
