---
sources:
  - api/src/modules/moniepoint/**
  - client/src/pages/settings/MoniepointPage.tsx
  - client/src/pages/pos/UnreconciledTransfersPage.tsx
  - client/src/pages/pos/PosPaymentsPage.tsx
---

# Moniepoint POS and unreconciled payments

Status: live. Verified against code and `docs/moniepoint-onboarding.md`; screens checked on the demo businesses
(12 Dec 2026). Money topic: the agent explains and checks, and escalates anything about missing or wrong money.

## What it does

A business with a **Moniepoint** account can connect it to Tarione. When a card is paid on the business's
Moniepoint terminal, or a transfer lands in its Moniepoint account, Moniepoint tells Tarione, and Tarione
**closes the matching open order by itself**. Nobody picks the order on the terminal.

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
  order closes and the table goes to Needs Cleaning, as with any payment.
- **No** order owes that amount, or **more than one** does: nothing is closed. The payment goes to
  **Unreconciled Transfers** with the reason ("No matching order", or "Ambiguous — multiple matching
  orders" and which ones).

Matching is **by amount only**. If two tables owe the same amount, Tarione won't guess. If only one order
happens to owe that amount but the payment was really for something else, it can be matched to the wrong
order.

### Tips for fewer unmatched payments

- Have the guest pay the **exact** bill amount. Rounding up by more than ₦50 won't match. Where tipping is on, save
  the tip on the order first so bill plus tip matches (see `tips.md`).
- For split bills, use **Split to New Bill** so each guest's bill owes exactly what they pay.
- Avoid having several open bills for the same amount at the same moment, where possible.

## Sorting out unmatched payments (Unreconciled Transfers)

Each payment shows amount, time, why it didn't match, and for transfers the sender's name, bank and
narration where Moniepoint sent them. Choose:

- **Apply to Order**: record it on the order it was for. Works like a normal payment: a part payment
  leaves the rest owing. Where tipping is on and the guest sent more than the bill, you can record the
  extra as a tip.
- **Wallet Top-up**: put it on a customer's wallet (a deposit, or paying off credit).
- **Other / Ignore**: it doesn't belong to any order in Tarione (for example a supplier refund). A note
  can be added.

Each payment can only be resolved once.

## Adding the customer after an automatic close

With **Add the customer after a card or transfer payment** switched on (Settings → Organization), the waiter
has **5 minutes** after Moniepoint closes an order to attach the customer, with no reason or supervisor
PIN, and sees a reminder. Useful for loyalty.

## Troubleshooting

**A card payment or transfer didn't close the order**
1. Look in **Unreconciled Transfers**. If it's there, the reason says why; apply it to the order.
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

- `api/src/modules/moniepoint/moniepoint.service.ts`: `AMOUNT_MATCH_TOLERANCE_KOBO` = ₦50, candidates are
  orders in `PAYABLE_STATUSES` (open, in kitchen, ready, closed unpaid) by outstanding balance;
  `closeOrderForAutoMatch` accumulates `amountPaid` and uses `resolvePayment` (sub-₦1 write-off).
- Webhook signature is checked and logged but **not enforced** (`TODO(security)` in the controller).
- Full onboarding and webhook troubleshooting with curl: `docs/moniepoint-onboarding.md` (parts of its
  route-gating notes are older than the permission ladder: the pages are Cashier and up now).
- Attach window: `AUTO_CLOSE_ATTACH_WINDOW_MS` (5 min) in `orders.service.ts`.
- The POS TRANSFER / TRANSFER pattern is an observation, not code: seen on one account on 2026-10-30, all 12
  event types subscribed (`docs/moniepoint-onboarding.md`, Troubleshooting). Cause unknown; question open
  with Moniepoint support. Don't present it to customers as a fixed rule.
