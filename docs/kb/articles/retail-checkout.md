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
   business's settings). If the business charges VAT, there's a **VAT** tick box above the total: untick it to
   leave VAT off this sale.
3. Choose a payment method and charge. To take two methods on one sale, see "Splitting a payment" below.
4. "Sale complete", and the receipt prints.

Messages while scanning:

| Message | Meaning |
|---|---|
| "No item found for (code)" | The barcode isn't in Catalog, or was mistyped |
| "Several items match (code) — pick one from the list" | Choose the right product |
| "(item) has no sell price set — add one in Catalog before selling it" | Add a Sell Price in Catalog |

Out-of-stock products can still be sold; stock goes below zero (see `inventory.md`).

## Splitting a payment

For a customer who pays part in one way and the balance in another, such as cash and then transfer or card:

1. Choose the first payment method.
2. Tick **Split payment**.
3. Enter the amount paid by that method, then choose the method for the **Balance**.
4. Charge. The sale is recorded with both payments.

- Two methods per sale. **Customer Wallet** can't be one of them.
- Needs a connection.
- If the first part saves but the second fails, the order opens so the balance can be taken there. Don't ring
  the sale up again.

## Leaving VAT off a sale

- Untick **VAT** above the total. It shows once there's something in the cart, and only if **Enable VAT** is on in
  Settings → Organization. Anyone who can sell can untick it.
- It covers the **whole sale**, not one product. For a mix of products with and without VAT, ring them up as two
  sales. There's no per-product VAT setting.
- It's for that sale only: the next sale has VAT on again.
- A held sale remembers it: recalled at any till, VAT is still off.
- It can't be changed after charging.
- To stop charging VAT on every sale, an admin turns off **Enable VAT** in Settings → Organization.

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
VAT or service charge is switched on for the business. VAT can be unticked for one sale; service charge applies to
every sale in a shop.

## Internal notes (not for customers)

- `client/src/pages/pos/RetailCheckoutPage.tsx` (route `/pos/order/new` picks it when `isRetail`); creates an
  order with source "Retail Sale" then closes it with one payment method.
- `api/src/modules/held-sales/held-sales.service.ts`: `HELD_SALE_TTL_HOURS` 16 (swept when the list is
  opened), `MAX_HELD_PER_ORG` 50, HELD → RECALLED conditional update.
- VAT is per sale (`applyVat` on the order and on `held_sales`). `InventoryItem.vatCategory` exists but nothing reads it
  at checkout, and no screen sets it (the inventory API and the demo data do).
