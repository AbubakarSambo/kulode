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
