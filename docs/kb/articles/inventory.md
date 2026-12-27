---
sources:
  - api/src/modules/inventory/**
  - client/src/pages/inventory/**
---

# Inventory (Catalog for shops)

Status: live. Called **Inventory** for restaurants and **Catalog** for retail businesses. The menu link shows
on the **Pro** plan and up. Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## What it does

Keeps a list of stock items (ingredients, drinks, products) with how many are **on hand**, how many are
**reserved** for unpaid invoices, and how many are **available** (on hand minus reserved). Stock goes down
when things are sold, and up when it's received. Every change is recorded as a **stock movement**.

## Who can do what

| Action | Who |
|---|---|
| See stock and movements | Everyone signed in (the page itself needs Pro and up) |
| **Adjust Stock**: Restock or Write-off | Admin and up, Manager, Storekeeper |
| Add, edit, delete, import items; assign barcodes | Admin and up, Storekeeper |

## Items

Each item has a name, unit (for example UNIT, KG, L), **Unit Price** (cost), **Sell Price** (shops), an
optional barcode, SKU and department, and a **Reorder Level**. **Initial Stock** sets the starting count.

- Names and barcodes must be unique: "An inventory item with this name already exists", "… with this barcode
  already exists".
- An item with stock reserved for an unpaid invoice can't be deleted: "Cannot delete an inventory item with
  active reservations. Cancel the related invoices first."

**Low Stock** (the filter): available quantity is at or below the reorder level.

### Import CSV

Columns: `name` (required), `barcode`, `sellPrice`, `unitPrice`, `department`, `unitOfMeasure`,
`reorderLevel`, `initialStock`, `sku`. Each row is loaded on its own: a bad row (duplicate barcode, missing
name) is reported and the rest still load.

### Barcodes and labels (shops)

Items without a barcode can be given the shop's **next in-store code** in one go (Admin and up, Storekeeper),
then printed with **Print Labels**. This is deliberately manual: import any existing codes first so a new
number doesn't clash with labels already on the shelf.

## Adjusting stock (Adjust Stock)

- **Restock**: adds the quantity (deliveries).
- **Write-off**: removes it (spoilage, breakage, count corrections). It can't take stock below zero: "Cannot
  reduce stock below 0. Current stock: (n)".

A note can be added. Both appear in the item's movement history with who did it.

## How sales take stock off

| What was sold | When stock goes down |
|---|---|
| A **menu item with a recipe** (ingredients) | When the item is marked **Served** on the kitchen board, once per item. Stops at zero rather than going negative. |
| A **retail product**, or an older menu item **linked directly** to one stock item | When the order is **fully paid**. No screen sets a direct link; restaurants use recipes. |
| An **invoice** line | **Reserved** when the invoice is created; taken off when the invoice is paid; released if it's cancelled. |

**Selling is never blocked by stock.** An item can be sold with nothing on hand. With recipes the count stops
at zero; for directly linked items and retail products it can go below zero, which shows a stock count is
needed.

So for restaurants: if dishes are never marked **Served**, recipe stock never goes down.

## Troubleshooting

**Stock isn't going down when dishes are sold** (restaurants). Check in this order; the first one that's true is the cause:
1. Is there anything in **Inventory**? A menu on its own has no stock. Add the stock items with how much is on
   hand.
2. Does the dish have a **recipe**? Without one, selling it takes nothing off. Open the menu item → **Edit
   Recipe** → choose the stock items it uses and how much per portion. Start with the best sellers.
3. Is the dish being marked **Served** on the kitchen board or the order? Recipe stock comes off then, not when
   the bill is paid.
4. Is the stock item already at **zero**? Recipes never take it below zero. Count it and **Restock**.
5. Does the recipe use the right stock item?

**Stock isn't going down when products are sold** (shops)
A product comes off when the sale is **fully paid**. Check the sale was paid in full.

**Stock is negative**
Directly linked items and retail products were sold with nothing on hand. Count the stock and Restock (or
Write-off) to correct it.

**"Available" is lower than "On Hand"**
Stock is reserved for unpaid invoices.

**Inventory isn't in the menu**
It needs the Pro plan. A retail shop sees it as **Catalog**.

**Can't delete an item**
It has stock reserved by an invoice; cancel or pay the invoice first.

## Internal notes (not for customers)

- `api/src/modules/inventory/inventory.service.ts`: `deductRecipeForOrderItem` (on SERVED, clamps at 0),
  `deductForOrder` (on final payment, no clamp), invoice `reserveForInvoice` / `deductOnPayment` /
  `releaseReservation`.
- The Pro requirement is enforced in the client only (route gate), not on the API; see `PLAN.md` parked
  findings.
- `MenuItem.inventoryItemId` (the direct link) is still accepted by the API but no screen sets it.
- The support agent checks the list above with `diagnose_stock_deduction`.
- Low stock is a client-side filter (`availableQuantity <= reorderLevel`); there are no low-stock alerts.
