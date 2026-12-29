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

**US dollar items** (such as a lounge pass, see `menu-and-categories.md`) show in dollars with their own **US dollar
total**. **Amount Due** in the Close & Pay window shows the dollars too ("$14", or "₦5,000 + $14"). Only the
naira total is paid here: for a bill with only dollar items, Tarione takes no payment and **Close Order** just closes
it.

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
