---
sources:
  - api/src/modules/delivery-areas/**
  - client/src/pages/settings/DeliveryAreasPage.tsx
  - client/src/components/pos/DeliveryTiles.tsx
  - client/src/components/pos/DeliveryRow.tsx
  - client/src/lib/deliveryAreaName.ts
---

# Delivery areas and delivery fees

Status: live. Verified against code (14 Dec 2026). Restaurant screens.

## What it does

A restaurant lists the places it delivers to, each with its own **price**. The one list is used at the till
and on the online ordering link. The fee is kept apart from food: it has its own line on the bill and its
own total in reports.

## Setting up areas (Settings → Delivery areas)

Admin and Super Admin.

- Type the **Area** (for example "Wuse 2") and **Price (₦)**, then **Add**. Names are up to 60 characters and
  must be different from each other (capitals don't count): "You already have an area with that name".
- To change a name or price, edit it and press **Save**. The bin icon removes an area.
- Changing or removing an area doesn't change orders already made: each keeps the area name and fee it had.

**Already selling delivery as menu items?** The same page shows **Selling delivery as a menu item?** Tick the
items, check the area names and press **Move … to delivery areas**. The items are marked unavailable, not
deleted, so past orders and reports stay as they are. Where one name has two prices, choose one; an area that
already exists keeps its price.

## Delivery at the till

**New order:** areas show as buttons under **Delivery** (and under "All"). Tap one to add it, tap it again or
use the remove button on the bill to take it off. An order has one delivery area.

**An existing order:** use **Add delivery** or **Change** in the order's totals, or pick an area while adding
items.

| Change | Who |
|---|---|
| Add delivery, or move to a dearer area | Anyone who can sell |
| Move to a cheaper area, or remove delivery | Supervisor and up, or with a Supervisor's or Manager's PIN |

Adding or changing the area on an existing order prints a delivery docket.

Delivery can't be changed once any payment is recorded on the order ("This order already has a payment
recorded — cannot change its delivery"). While offline, delivery can't be added to an existing order: "Add the
delivery once you are back online".

## Delivery on the online ordering link

With areas set up, the guest **must choose one** and pays its price. The single **Delivery fee (₦)** under
Settings → Online ordering is used only when there are no areas. Delivery also has to be switched on there
(**Offer delivery**). See `online-ordering.md`.

## Money, bills and reports

- **No VAT, entertainment tax or service charge** is added to delivery.
- Discounts don't reduce it. A final total below the fee is refused: "The final total cannot be lower than the
  delivery fee".
- The printed bill and receipt show a **Delivery - (area)** line.
- The **sales report** has a **Delivery fees** section (orders and amount per area) for closed, paid orders.
  It isn't part of item sales, so it shows what is owed to riders.
- The **shift report** shows a **Delivery fees** line.

## Splitting and merging

- When a bill is split, the delivery fee stays on the original order.
- An order with a delivery fee can't be merged into another, or have all its items moved off. Remove the
  delivery first.

## Troubleshooting

**No Delivery button on the till**
No areas are set up. An Admin adds them under Settings → Delivery areas.

**The "Delivery" menu category disappeared from the till**
Once areas exist, an empty category whose name starts with "Deliver" is hidden so there aren't two.

**A cashier can't remove delivery**
It needs a supervisor's or manager's PIN.

## Internal notes (not for customers)

- `api/src/modules/delivery-areas/`: CRUD and `importFromMenu`. The API allows Manager and up
  (`MENU_MANAGE`), but the settings page is Admin only.
- Fee on orders: `OrdersService.setDelivery` and order creation; `deliveryFee` and `deliveryAreaName` are
  copied onto the order.
