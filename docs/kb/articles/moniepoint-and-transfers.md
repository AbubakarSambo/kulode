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
