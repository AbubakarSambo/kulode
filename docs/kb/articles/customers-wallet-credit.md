---
sources:
  - api/src/modules/customers/**
  - api/src/modules/wallet/**
  - api/src/common/phone.ts
  - client/src/pages/pos/CustomersListPage.tsx
  - client/src/pages/pos/CustomerDetailPage.tsx
  - client/src/components/pos/CreditHistory.tsx
---

# Customers, wallet and credit

Status: live, every POS business. Verified against code; screens checked on the demo businesses
(12 Dec 2026). Money topic:
escalate disputes about balances.

## What it does

**Customers** keeps a profile for each guest: name, phone, email, notes, their orders, top dishes and drinks,
and a **wallet**.

The wallet is a running balance:

- **Positive**: the customer has paid in advance (a deposit) and can spend it.
- **Negative**: the customer **owes** the business ("on account"). This is only allowed up to the
  customer's **credit limit**.

Loyalty membership and message consent are covered in `loyalty.md`; collecting phone numbers in
`leaderboard-and-phone-collection.md`.

## Who can do what

| Action | Who |
|---|---|
| Add a customer, attach a customer to an order, pay from the wallet | Everyone who takes orders |
| **Top Up** on the customer's Wallet card (money in) | Cashier and up, Accountant |
| **Adjust** on the Wallet card (a manual change with no money behind it) | Manager and up |
| Set a **credit limit** | Manager and up |
| Move a wallet payment to the right customer | Supervisor and up, Accountant |

## Adding customers

- **New Customer** on the Customers page, or from the Sell screen / order.
- **Import Customers** from a spreadsheet.
- A phone number can belong to only one customer ("Customer already exists"). Numbers typed without a
  country code are read as the business's country (Nigeria by default).
- Numbers that look made up are refused: "That number looks made up (repeated digits)" or "(digits in
  sequence)", "That is not a valid phone number", or "That number is not allowed" (the business blocked it).

## The wallet

### Top up (money in)

**Top Up** (on the customer's page, Wallet card): amount and **Payment Method** (cash, bank transfer, card, other). It shows in the shift
cash-up under that method (cash top-ups are expected in the drawer). A Moniepoint payment that wasn't for an
order can also be put on a wallet from Unreconciled Transfers.

If the customer owes money, a top-up pays off the debt first.

### Paying from the wallet

At **Close & Pay**, choose **Customer Wallet** (the customer must be attached to the order). The screen shows the
current balance and the balance after payment.

- If the payment takes the balance below zero, it's **credit**. It's refused beyond the credit limit:
  "This customer does not have enough wallet balance or approved credit to cover this payment".
- If the business switched on **credit-sale approval**, any wallet payment that puts the customer into
  debt also needs a supervisor's or manager's PIN.

### Adjusting (Manager and up)

**Adjust** (Wallet card) changes the balance by a signed amount (positive adds, negative takes away) and
needs a **Reason**. Use it for corrections, never for money actually received (use Top Up for that).

### Credit limit (Manager and up)

How far below zero this customer may go. 0 means no credit. Every change records who made it and the old
and new limits. **View who's owing** lists customers with a negative balance.

### History

The customer's page lists every top-up, wallet payment, adjustment and refund with the balance after each.

## Wrong customer on a wallet payment

If a wallet payment was taken from the wrong customer, a Supervisor and up can **Reassign Payment** from the
order: it's refunded to the first customer's wallet and charged to the right one, in one step. If the right
customer doesn't have enough balance or credit, nothing changes. This only works for an order paid entirely
from one wallet; anything mixed needs to be fixed by hand (escalate). A paid order's customer
can only be changed on the **same business day**, with a reason.

The order keeps its one wallet payment, on the day it was first paid; only who paid it changes. Sales and
payment figures count the order once. (Before December 2026 a reassigned order showed a second wallet
payment and was counted twice in wallet sales; those orders have been corrected. A shift that was already
closed keeps the figures it was closed with.)

To move **one item** of a paid order to another customer, there is no button: a manager uses wallet
**Adjust** twice, adding the item's price back to the first customer and taking it from the second, with
the same reason (naming the order and item) on both.

## Deleting a customer

**Delete** hides the customer; their past orders keep them. (Anyone signed in can currently do this; see
the parked permission findings in `PLAN.md`.)

## Troubleshooting

**"This customer does not have enough wallet balance or approved credit to cover this payment"**
The balance plus credit limit doesn't cover the bill. Top up, raise the credit limit (Manager and up), or
take another payment method for the rest.

**"A supervisor or manager needs to approve this with their PIN" when paying from the wallet**
Credit-sale approval is on, and this payment puts the customer into debt.

**"A customer must be attached to the order to pay from their wallet"**
Attach the customer first.

**"Customer already exists" when adding**
That number is already saved on another customer. Press **Open customer** on the message to go to them.

**The balance looks wrong**
Check the customer's wallet history. **Escalate** if the customer disputes it.

**A wallet top-up isn't in the shift's cash**
It's counted under the method chosen when topping up. A top-up recorded as transfer won't be expected in
the drawer.

## Internal notes (not for customers)

- `api/src/modules/wallet/wallet.service.ts`: top-up (`TOPUP`, methods CASH/BANK_TRANSFER/CARD/OTHER),
  adjust (signed, reason required), charge with credit-limit check and optional approval.
- Credit approval decision: `OrdersService` (around `creditSaleApproval`).
- Reassign (`OrdersService.reassignPayment`): REFUND to the old customer and ORDER_DEBIT to the new one both
  point at the order's original WALLET `Payment`, which gets the reason appended to its notes. Until Dec
  2026 it created a second Payment row, so payment sums doubled the order; migration
  `20261216090000_merge_reassigned_wallet_payments` merged the 26 existing ones (3 businesses, ₦3.89M).
  Stored `ShiftPaymentBreakdown` rows of shifts closed before the fix were not rewritten.
- Credit limit changes are logged in `CustomerCreditChange`. The schema comment on `Customer.creditLimit`
  says Admin only; the permission (`CUSTOMER_CREDIT`) is Manager and up.
- Phone rules: `api/src/common/phone.ts`; duplicates `PHONE_EXISTS` in `phone-capture.service.ts`.
