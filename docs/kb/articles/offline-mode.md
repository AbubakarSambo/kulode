---
sources:
  - client/src/lib/offlineOrderQueue.ts
  - client/src/hooks/useOfflineQueue.ts
  - client/src/components/pos/OfflineQueueBanner.tsx
  - client/src/api/orders.ts
---

# Offline mode (selling when the internet drops)

Status: live, POS businesses. Verified against code; not yet tested with the internet off.

## What it does

If the connection drops while the till is open, staff can keep **taking orders, adding items and taking
payment**. These are saved on the device and **sent automatically** when the connection comes back. A
banner shows how many are waiting.

## What works offline

| Works offline | Message |
|---|---|
| Open a new order | "No connection — order saved and will sync automatically" |
| Add items to an order | "No connection — items queued and will sync automatically" |
| Close and pay (cash, transfer, card, other) | "No connection — close queued and will sync automatically" / "payment queued" |
| Retail sale | "No connection — sale queued and will sync automatically" |

## What needs a connection

- **Paystack** checkout: "This order hasn't synced yet — Paystack checkout needs a connection first".
- **Customer Wallet** payments: the balance has to be checked at the moment of sale.
- **Held sales** (shops): holding and recalling.
- **Kitchen board** status changes (On it, Ready, Served).
- Everything else: settings, reports, customers, splitting and merging bills, voids, retail returns, loyalty.

**The app has to be already open.** Tarione doesn't keep a copy of itself on the device: reloading the page
or opening it fresh with no internet won't load it. Keep the till open when the connection is unreliable.

## Syncing

- Saved actions are sent in the order they were made, as soon as the device is back online and every 30
  seconds after that.
- Each is sent with its own ID, so retries never add items twice, create a duplicate order or take a
  double payment. This includes a request that reached Tarione but whose reply was lost on a weak
  connection.
- The banner shows "(n) actions waiting to sync — will send automatically once…".
- If the server rejects one (for example the item was removed from the menu, or the order was already closed
  on another device), the banner shows "(action) (table · total · when it was saved) failed to sync: (reason)"
  with **Retry** and **Discard**. For an order that never reached the server it shows the number of items
  instead of the total. The banner shows on every screen, so check which table it names; it may not be the one
  that is open.
  Discarding a failed new order also discards the items and payment that depended on it.

Kitchen dockets for an order taken offline print once it syncs.

## Troubleshooting

**Orders taken offline aren't showing on other devices**
They show once this device is back online and has synced. Check the banner on the device that took them.

**"(action) failed to sync"**
Read the reason. Retry if it was temporary; otherwise discard and redo it online. **Escalate** if money was
taken for an order that failed to sync.

**Items showed up twice on a bill or docket**
Before version 1.15.3, a weak connection could add the same items twice. Check the order and remove the
extra line. **Escalate** if the guest has already paid for it. If it still happens after the till has
been reloaded, escalate.

**The app won't open without internet**
That's expected: it must be open before the connection drops.

**Wallet or Paystack payment won't work offline**
These need a connection. Take another payment method or wait.

## Internal notes (not for customers)

- `client/src/lib/offlineOrderQueue.ts` (IndexedDB queue: CREATE_ORDER, ADD_ITEMS, CLOSE_ORDER; flush on
  `online` and every 30 s; local ids `local:…` mapped to server ids), server idempotency `runIdempotent` in
  `orders.service.ts`.
- No service worker or persisted query cache; React Query keeps data in memory only (staleTime 5 min).
- Phone capture isn't queued offline (owner decided against it for now).
