---
sources:
  - api/src/modules/printers/**
  - client/src/pages/settings/PrintersPage.tsx
  - print-agent/agent.js
---

# Printing: kitchen dockets, bills and the print agent

Status: live. Restaurant mode. Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## Tips on bills and receipts

A card or transfer tip prints as its own **Tip** line with **TOTAL CHARGED** below it, and **Paid** includes
it (see `tips.md`).

## What it does

Tarione prints two kinds of paper:

- **Dockets**: tickets for the kitchen or bar, printed automatically when items are ordered.
- **Bills and receipts**: printed when a staff member presses print on an order.

Tarione runs on the internet and can't reach a printer on the restaurant's own network directly. A small
Windows program, the **print agent**, runs on a computer at the restaurant on the same network as the
printers. It checks Tarione for print jobs every few seconds and sends them to the printers.

## Who can do what

- Set up printers, routing and the print agent: **Admin and Super Admin** (Settings → Printers).
- Dockets and bills print for anyone who places orders or presses print.

## Setting up

1. Settings → Printers → **Download for Windows**, and install it on a computer at the restaurant that
   stays on during service. Windows may warn about the installer; choose "More info", then "Run anyway".
   No administrator rights are needed, and it starts by itself when the person signs in to Windows.
2. On the Printers page, press **Connect a computer** to get a pairing code ("Type this code into the
   installer"). A code works once and only for a short time; **Get a new code** makes another. Type it into the
   installer.
3. The page shows **Agent online**.
4. **Add Printer**: name, station (e.g. Kitchen, Bar) and connection. **Paper width** (80mm or 58mm) only
   appears once **Print customer bills and receipts here** is ticked.
   - **Network** printers need an IP address (port 9100 by default). "Printers on your network" lists
     printers the agent has found, so you can pick one.
   - **USB or Bluetooth** printers are plugged into the agent's computer and need the **Windows share
     name** of the printer.
5. Press **Test print** on each printer.
6. Choose what each printer does: **Print kitchen/bar dockets here** and/or **Print customer bills and
   receipts here**.
7. Press **Manage routing** to choose which menu categories each docket printer prints.

## How Tarione decides where a docket prints

Routing is set **on each printer**, not on each category.

- A docket printer with **no categories selected** prints **every item** of every order. The printer card
  says "Prints every order (broadcast)".
- A printer with categories selected prints **only items in those categories** ("Routes: Food, Grills").
- An item can be in **more than one category**. It prints at every printer that has any of its
  categories.
- A printer with "kitchen/bar dockets" switched off never prints dockets ("No kitchen/bar dockets").
- Inactive printers print nothing.

One order can produce several dockets: each printer gets only its own items.

### When dockets print

- When an order is placed: all its items.
- When items are added to an order: only the new items.
- When delivery is added to an order after it was sent.
- When a loyalty reward item is redeemed on an order.
- When an item's quantity is reduced, or an order is voided: a **CANCELLED** docket for what was taken
  off, so the station stops making it. (A voided online order that was never accepted prints nothing,
  because the kitchen never got it.)

Moving items between orders or merging bills does not print new dockets.

## How bills print

When a staff member prints a bill or receipt:

- If a printer is set to **print bills** and the agent is online, the bill goes to that printer (to
  every active bill printer, if there are several). The staff member sees "Bill sent to (printer)".
- If no printer is set to print bills, the device's own print dialog opens instead. That dialog only shows
  printers installed on that device.
- If a bill printer is set up but the agent is offline, they see "The print agent is offline … Printing
  from this device instead", and the device's print dialog opens.

## Troubleshooting

**An item printed at the wrong printer, or at two printers**

Ask which item, and which printer(s) it came out at. Then check:

1. Which categories the item is in (Menu → the item). An item in two categories prints at both
   categories' printers.
2. The routing on the printer it wrongly printed at (Settings → Printers, the card's "Routes:" line).
   If it says "Prints every order (broadcast)", it prints everything, and needs categories selected under
   Manage routing.
3. Fix: change the item's categories, or the printer's routing.

**An item didn't print at all**

1. Did anything from that order print? If nothing printed anywhere, see "Nothing prints".
2. If other items printed: the item's categories are probably not selected on any printer. This happens
   when every docket printer has routing set and none includes that category. Add the category to a
   printer under Manage routing, or leave one printer with nothing selected so it catches everything.
3. Check the item has a category at all. An item with no category only prints at broadcast printers.

**Nothing prints**

1. Settings → Printers: does it say **Agent online**? The agent counts as offline if it hasn't checked in
   for 90 seconds.
   - Offline: the agent's computer is off, asleep, signed out of Windows, or has no internet. Turn it
     on and sign in; the agent starts by itself.
2. Is there at least one active printer with dockets switched on?
3. Press **Test print** on the printer.
   - Test print fails on a network printer: check the printer is on, has paper, and is on the same
     network as the agent's computer. If its IP address changed, the agent usually finds it again on its
     next network scan; you can also look under "Printers on your network".
   - Test print fails on a USB/Bluetooth printer: check the Windows share name matches the printer's
     share name on that computer.

**Old orders printed late, or a docket never came**

If the agent was offline for more than 10 minutes, jobs waiting longer than that are marked failed and
never print. This stops a pile of old dockets printing at once when the agent comes back. Customers can't
reprint a failed docket from the app (see Limits); the kitchen needs to be told by hand.

**The bill opens a print dialog instead of printing**

No printer is set to print bills, or the agent is offline. Switch on "Print customer bills and receipts
here" on the cashier's printer and check the agent is online.

## Limits

- The print agent runs on **Windows only**.
- There is **no reprint button for kitchen dockets**. Bills and receipts can be printed again from the
  order.
- Tarione doesn't know whether a printer has paper or is jammed. It only knows whether the agent sent the
  job.
- Routing is by category only. There is no routing by order type, table or individual item.

## Internal notes (not for customers)

- Routing: `api/src/modules/printers/printing.service.ts` `dispatchDockets`. The schema comment on
  `MenuCategoryPrinter` says a category with no printers goes to every printer; that is **wrong**. Routing
  is per printer, as above.
- Docket triggers: `orders.service.ts` (`dispatchPrintDockets`, `dispatchCancellationDocket`) and
  `online-order-desk.service.ts` (on accept).
- Stale cutoff 10 min (`STALE_JOB_MS`); agent online window 90 s (`AGENT_ONLINE_WINDOW_MS`).
- `POST /printers/print-jobs/:jobId/retry` exists but no screen calls it.
- When no printer matches, the API only logs a warning; the customer sees nothing.
- Platform admins can see agent version, PC name, recent jobs and the agent's log in the admin dashboard
  (organization → Printers).
