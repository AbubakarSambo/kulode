---
sources:
  - api/src/modules/tips/*
  - api/src/common/tip-rules.ts
  - client/src/components/pos/TipSection.tsx
  - client/src/pages/pos/TipsPage.tsx
  - client/src/lib/tips.ts
---

# Tips on card and transfer payments

Status: off unless an Admin turns it on. Restaurant mode. Verified against code, not yet on screen.

## What it does

A guest can add a tip when paying by **card or transfer**. The tip is held for the order's waiter. It is not
part of the bill, VAT, service charge or sales figures. Cash tips are not recorded, and tips can't be added
to wallet, Paystack or other payments.

## Turning it on

**Tips** in the menu, then the settings button (Admin): switch on **Let guests add a tip at checkout** and set
the quick-pick amounts (up to 6 whole-Naira amounts; ₦1,000, ₦3,000 and ₦5,000 to start with).

## Adding a tip

1. Press **Close & Pay** and choose a card or transfer method.
2. Tap **Add tip**, then a quick-pick amount, **Custom** or **No tip**. **Hand to guest** shows a full screen
   with only the tip choice.
3. Charge the guest the amount under **Charge the guest** (bill plus tip), then confirm.

A tip over ₦20,000, or over half the bill, asks you to confirm it with the guest.

**Guest pays on the Moniepoint terminal or by transfer** (Moniepoint connected): add the tip and tap **Guest
pays on the terminal or by transfer — save tip**. Charge bill plus tip. When that exact total arrives, the
order closes and the tip is recorded. **Clear** on the order removes a saved tip.

**The guest sent more than the bill** and no tip was saved: in **Unreconciled Transfers**, apply the payment
to the order and tick **Record the extra as a tip**.

## Seeing and paying out tips

**Tips** (Cashier and up) shows, per waiter, what was brought in, earned, paid out and is still owed. Tips on an
order with no waiter show as **Unassigned**. Unpaid amounts carry over to the next day.

To pay a waiter, choose the amount and **Paid from**: **Cash from the till** or **Bank / transfer**. A cashier
needs a supervisor's or manager's PIN. You can't pay more than is owed. Cash paid from the till lowers the
cash expected when the shift closes.

Cancelling an order removes its tips from what's owed.

## Errors staff may see

| Message | Meaning and fix |
|---|---|
| "Tipping is not turned on for this organization" | An Admin has to switch it on. |
| "Tips can only be added to card or transfer payments" | Change the payment method, or take the payment without a tip. |
| "This is an unusually large tip — confirm it with the guest first" | Check the amount with the guest and confirm. |
| "There is nothing to pay on this order, so no tip can be added" | The order is free or already paid. |
| "Payout exceeds the balance owed" | Enter no more than the amount owed. |

## Internal notes (not for customers)

- `api/src/modules/tips/`, `api/src/common/tip-rules.ts`; matching in `moniepoint.service.ts`.
- Not built: splitting a tip between waiters, editing a tip after payment.
