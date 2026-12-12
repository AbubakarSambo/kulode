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
   business's settings).
3. Choose a payment method and charge. **One method per sale** (no split payment at the retail till).
4. "Sale complete", and the receipt prints.

Messages while scanning:

| Message | Meaning |
|---|---|
| "No item found for (code)" | The barcode isn't in Catalog, or was mistyped |
| "Several items match (code) — pick one from the list" | Choose the right product |
| "(item) has no sell price set — add one in Catalog before selling it" | Add a Sell Price in Catalog |

Out-of-stock products can still be sold; stock goes below zero (see `inventory.md`).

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
VAT or service charge is switched on for the business; they apply to every sale.

## Internal notes (not for customers)

- `client/src/pages/pos/RetailCheckoutPage.tsx` (route `/pos/order/new` picks it when `isRetail`); creates an
  order with source "Retail Sale" then closes it with one payment method.
- `api/src/modules/held-sales/held-sales.service.ts`: `HELD_SALE_TTL_HOURS` 16 (swept when the list is
  opened), `MAX_HELD_PER_ORG` 50, HELD → RECALLED conditional update.
- VAT is org-wide: there's no per-product VAT exemption.
