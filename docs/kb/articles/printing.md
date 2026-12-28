---
sources:
  - api/src/modules/printers/**
  - client/src/pages/settings/PrintersPage.tsx
  - client/src/components/pos/UnprintedItemsNotice.tsx
  - client/src/lib/printRouting.ts
  - client/src/lib/localBillPrinting.ts
  - client/src/lib/sendBill.ts
  - print-agent/agent.js
---

# Printing: kitchen dockets, bills and the print agent

Status: live. Restaurant mode. Verified against code; screens checked on the demo businesses
(12 Dec 2026).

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

An item none of whose categories is selected on any docket printer **prints nowhere**, and nothing
appears at the till. This usually happens when a new category is created and nobody adds it to a
printer. When it happens, the **Menu** screen (for anyone who can manage the menu) and **Settings →
Printers** show a red box: "N menu items don't print anywhere". It lists the categories to add and, under
**Show items**, the items themselves. It doesn't show when a printer prints every order (broadcast), or when
the business has no docket printer at all. Items that are switched off (unavailable) are not counted.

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

Items priced in US dollars print in dollars, with a **US dollar total** under the naira total.

The closing line on bills and receipts can be changed under Settings → Organization → **Receipt Message**
(see `organization-settings.md`).

When a staff member prints a bill or receipt:

- If a printer is set to **print bills** and the agent is online, the bill goes to that printer (to
  every active bill printer, if there are several). The staff member sees "Bill sent to (printer)".
- A retail **return receipt** (Print return receipt under a return on the order) goes the same way as a bill.
- If no printer is set to print bills, the device's own print dialog opens instead. That dialog only shows
  printers installed on that device.
- If a bill printer is set up but the agent is offline, they see "The print agent is offline … Printing
  from this device instead", and the device's print dialog opens.
- If that computer has **Print bills on this computer's own printer** switched on, its own print dialog
  always opens, whatever the printers above are set to (see below).

### A till with its own printer

Which printer gets a bill is a setting for the whole business, not for each computer. A till that has its own
printer plugged in can be set apart: on that computer, go to Settings → Printers and tick **Print bills on
this computer's own printer**. Pressing Print bill or Print receipt on it then opens its print dialog, and the
person picks that printer (set it as the Windows default to save a step). The tick is saved in that browser
only, so other phones, tablets and computers keep sending bills to the bill printer, and dockets are not
affected. Untick it to go back. It is on only on the computer where it was ticked, and clearing the browser's
data switches it off.

## Troubleshooting

**An item didn't print anywhere (kitchen says it never got it)**

1. Look for the red "menu items don't print anywhere" box on Menu or Settings → Printers. If the item is
   listed, its category isn't on any printer.
2. Fix: Settings → Printers → **Manage routing** on the right printer (usually KITCHEN), tick the category
   shown in the box, Save Routing. Orders placed from then on print; ones already placed don't reprint, so
   tell staff to check the kitchen has them.
3. If the item is not listed, check the print agent is online and the printer works (Test print).

**An item printed at the wrong printer, or at two printers**

Ask which item, and which printer(s) it came out at. Then check:

1. Which categories the item is in (Menu → the item). An item in two categories prints at both
   categories' printers.
2. The routing on the printer it wrongly printed at (Settings → Printers, the card's "Routes:" line).
   If it says "Prints every order (broadcast)", it prints everything, and needs categories selected under
   Manage routing.
3. Fix: change the item's categories, or the printer's routing.

**The same docket printed twice at the same printer**

1. Check it isn't a **VOID** slip. When an item or order is cancelled, a slip marked
   "\*\*\* CANCELLED \*\*\*" with "VOID 1 x (item)" prints at the same printer. Cancelling old orders
   (from an earlier shift) prints these too, which staff can read as the item printing again.
2. Check the two slips are for the same order and time (both show the order number and time). Two orders
   for the same item print two slips.
3. Otherwise **escalate**. Tarione gives each docket to one print agent only, even if the agent is
   installed twice or on two computers, so a true double print needs support to look. An extra agent is
   still worth removing: on the bar or kitchen computer, look in Task Manager for two "Tarione Print
   Agent" (or "node") entries, and check whether the agent is installed on another computer too.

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

**A docket sometimes prints a few seconds late**

When the agent can't reach a printer (for example the printer briefly drops off the network), Tarione
tries that docket again, up to 3 tries in all, about 15 seconds apart. If it still can't reach the printer,
or more than 10 minutes have passed since the order, the docket is marked failed and the kitchen needs to be
told by hand. If dockets keep failing for one printer, its network connection is the usual cause: use a
network cable instead of Wi-Fi, and keep the printer close to the router.

**The bill opens a print dialog instead of printing**

No printer is set to print bills, or the agent is offline, or that computer has **Print bills on this
computer's own printer** ticked on the Printers page. Switch on "Print customer bills and receipts
here" on the cashier's printer, check the agent is online, and untick the computer's own-printer setting
if it should use the bill printer.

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
- Automatic retry (`reportJobResult`): a failed NEW/CANCELLED docket (not a test print or bill) goes back to
  PENDING while `attempts < MAX_DOCKET_ATTEMPTS` (3) and the job is under 10 minutes old.
  `claimPendingJobs` holds a retried job back until `updatedAt` is `DOCKET_RETRY_DELAY_MS` (15 s) old. The
  last error text stays on the row while it waits. The manual retry endpoint resets `attempts` to 0. A job
  stuck in DISPATCHED (agent claimed it but never reported) is still never retried or failed out.
- `POST /printers/print-jobs/:jobId/retry` exists but no screen calls it.
- When no printer matches, the API only logs a warning; the customer sees nothing.
- Claiming jobs (`claimPendingJobs`): each job is marked DISPATCHED with a conditional update on
  `status = 'PENDING'`, and only the jobs this poll claimed are returned. Before Dec 2026 it was read-then-
  mark, and two agents on one org printed about 1 docket in 18 twice (seen at one bar, 8–13 Dec 2026, about
  195 jobs; the duplicates show as `attempts = 2`). Two agents still both poll; `printAgentHostname` only
  keeps the last one, so it can't show both.
- Platform admins can see agent version, PC name, recent jobs and the agent's log in the admin dashboard
  (organization → Printers).
