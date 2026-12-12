---
sources:
  - client/src/pages/kitchen/**
  - api/src/modules/orders/orders.service.ts
  - api/src/modules/orders/orders.controller.ts
---

# Kitchen and Drinks boards

Status: live, restaurant mode only. Verified against code; not yet clicked through in the app.

## What it does

The **Kitchen** and **Drinks** boards are screens for the kitchen and bar, usually on a tablet. They show a
ticket for every open order with the items that station has to make, and let staff move each item along:

**Pending → On it → Pass → Served**

They work alongside printed dockets (see `printing.md`), not instead of them.

## Who can open them

Pass, Runner, Kitchen, Supervisor, Manager, Admin and Super Admin. **Waiters and Cashiers can't open the
boards** (waiters can still mark items on the order screen).

## Which items go where

- An item goes to the **Drinks** board if any of its menu categories has kind **Drink**.
- **Everything else goes to Kitchen**, including items with no category.

Set the kind under **Categories** (see `menu-and-categories.md`). This is separate from which printer an item
prints at.

## Using the board

1. New tickets appear at the top. The board refreshes every 5 seconds.
2. Tap **On it** to start an item. The first time, it asks **"Who's making this?"**: pick the cook or
   bartender. Only staff with the **Kitchen** role are listed. Tap the name later to **Reassign**.
3. Tap **Pass** when it's ready to go out, and **Served** when it reaches the table.
4. **Served is final**; the item can't be moved back.

A ticket that a waiter changed after sending (added, edited or removed items) is marked **Updated** and moves
back to the top.

### Timers

Each ticket has one countdown, using the **longest prep time** of its items (set on the menu item), counted
from when the order was placed. Items added later don't restart it. It turns amber in the last 3 minutes and
red when it's late. A ticket where no item has a prep time shows **No timer set**. When every item is
served, the timer stops.

### Sound

The board can chime when a new order arrives. Browsers only allow sound after someone taps the screen, so
after the tablet reloads, tap the prompt to turn sound on. **Sound on / Sound off** mutes it for that board.

## When a ticket leaves the board

A ticket stays while its order is open, in the kitchen or ready. It leaves when the order is **marked ready
for payment, paid (fully or in part), voided or merged**, even if items weren't marked Served.

## Why Served matters

Marking an item **Served** is what deducts its **recipe stock** (see `menu-and-categories.md`). If the
kitchen never taps Served, recipe stock never goes down. Served also stops the ticket's timer and is used
in staff reports.

## Troubleshooting

**"No kitchen staff found. Add the Kitchen role to a staff member in Settings → Users."**
Nobody has the Kitchen role, so items can't be started. Give the cooks and bartenders the Kitchen role on
the Users page.

**An item is on the wrong board**
Check the kind of its categories (Drink or not).

**An order disappeared from the board before it was made**
The order was marked ready for payment, paid or voided. Check the order on the Orders page.

**No sound for new orders**
Tap **Enable sound** after every reload; check Sound isn't off and the tablet volume is up.

**A waiter or cashier can't see the board**
That's intended. Give them a kitchen-track role (Pass, Runner or Kitchen) if they need it.

**Stock for dishes isn't going down**
Items aren't being marked Served.

## Limits

- Only two boards: Kitchen and Drinks. Board placement can't be set per item, and there are no extra
  stations (grill, pastry) on screen. Printers can still split dockets by category.
- The board shows up to 100 active orders.

## Internal notes (not for customers)

- `client/src/pages/kitchen/StationTicketsPage.tsx`: `itemStation` (DRINK kind), active statuses
  `OPEN, IN_KITCHEN, READY`, 5 s polling, 100-order limit, assignment modal (`ASSIGNABLE_ROLES`, Kitchen
  only), urgent threshold 3 min.
- Route gate in `client/src/App.tsx` (Pass, Runner, Kitchen, Supervisor and up). The item-status API has no
  role check.
- Recipe deduction on Served: `OrdersService.updateItemStatus`.
