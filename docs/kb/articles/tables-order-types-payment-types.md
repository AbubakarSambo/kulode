---
sources:
  - api/src/modules/tables/**
  - api/src/modules/order-types/**
  - api/src/modules/payment-types/**
  - client/src/pages/pos/TablesFloorPage.tsx
  - client/src/pages/pos/OrderTypesPage.tsx
  - client/src/pages/pos/PaymentTypesPage.tsx
---

# Tables, order types and payment types

Status: live. Tables and order types are restaurant mode only; payment types are for every POS business.
Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## Who can do what

- Set up tables, order types and payment types: **Manager and up**.
- Use the floor (tap tables, start orders): everyone who takes orders.

## Tables (Tables in the menu)

The floor shows every table with its status:

| Status | Meaning |
|---|---|
| Available | Free |
| Occupied | Has an open order |
| Reserved | Held for a booking |
| Needs Cleaning | The bill was fully paid; the table needs clearing |

**How the status changes**

- Starting an order on a table makes it **Occupied**.
- Taking the **final** payment makes it **Needs Cleaning** (a part payment doesn't).
- **Tapping a Needs Cleaning table** marks it cleaned and **Available**.
- Voiding the order, or moving the order to another table, frees the table.

**Tapping a table**

- One open bill: opens it.
- More than one bill (after **Split to New Bill**): shows a picker. The table shows how many bills it has
  and their combined total.
- No open order: starts a new one.
- Another waiter's table, when "waiters keep to their own tables" is on: "This is (name)'s table. Ask
  (name) or a supervisor."

**Setting up tables** (Manager and up): name (unique), section, capacity and **sort order** (the position on
the floor grid, so it can match the room). Each table can have a default **order type**, so tapping it
skips the order type question. To give a whole section the same order type at once, press
**Order type: … · Change** above that section on the Tables page, choose it and press **Apply**.

**Adding and editing**: **Add Table** on the Tables page. To change one, press the **pencil icon** on its card
(tapping the card itself starts or opens an order).

**Sections** group the tables on the Tables page. When adding or editing, tap one of the section buttons above
the **Section** box, or type a new name. Capital letters and spaces at the ends don't matter; a different
spelling makes a separate section. A table with no section shows under **Unassigned**, at the bottom. **Sort
order** only sets the position inside a section, never which section a table is in.

**A new table isn't under its section**: look under **Unassigned**, press its pencil icon, tap the section,
then **Save Changes**.

**Deleting a table** hides it; past orders keep it. A table with an open order can't be deleted: "Cannot
delete a table with an open order".

## Order types (Order Types in the menu)

How the order is being served. A new restaurant starts with **Dine In** (requires a table), **Takeaway**,
**Delivery** and **Third Party**; a retail shop starts with **Retail Sale**.

- Add your own (for example "Hotel Room Service"), set the order and whether it **Requires a table**.
- Orders store the order type's **name**, which appears on dockets, bills and reports.
- Deleting an order type hides it; past orders keep the name.
- Names must be unique (ignoring capitals): "An order type with this name already exists".

## Payment types (Payment Types in the menu)

The ways a guest can pay, offered at **Close & Pay**. A new business starts with **CASH**, **BANK_TRANSFER**,
**CARD** and **OTHER**.

- Add your own (for example "POS - Moniepoint" or "Transfer to owner"), set the order, or hide one.
- **Complimentary** payment types are for comps (on the house): they settle the bill, but reports keep
  them out of sales and show them on their own line.
- Renaming a payment type renames it on past payments too, so reports stay together.
- **Paystack** and **Wallet** are built in and can't be used as names for your own types.
- Shift cash-up counts payments per type; only **CASH** is counted against the float (see `shifts.md`).

## Troubleshooting

**A table shows Occupied but has no order**
Tapping it shows "No active order found": its order was probably merged into a bill on another table.
**Release** it if the guests have left, or start a new order.

**A table is stuck on Needs Cleaning**
Tap it; that marks it cleaned.

**An order type doesn't ask for a table (or always does)**
Check **Requires a table** on that order type.

**Tapping a table asks for an order type every time**
Give the table a default order type under Tables.

**A payment method is missing at Close & Pay**
It may be hidden or deleted under Payment Types. Wallet only shows when a customer is attached; Paystack
only where it's set up.

**Comps are showing as sales**
The payment type isn't marked complimentary.

**"A table / order type / payment type with this name already exists", but it isn't in the list**
One with that name was deleted earlier; deleted ones keep their name. Use a slightly different name.

## Internal notes (not for customers)

- Table status changes: `api/src/modules/orders/orders.service.ts` (create, move, cancel, close; final
  payment sets `NEEDS_CLEANING`). Tapping a Needs Cleaning table calls the status endpoint, which has no role
  check.
- Defaults are created the first time the business's list is read: `order-types.service.ts`
  `seedDefaults`, `payment-types.service.ts` `seedDefaults`. Reserved payment names: `PAYSTACK`, `WALLET`.
- Deletes are soft (`isActive: false`) for tables, order types and payment types, and the name checks
  include deleted rows, so a deleted name can't be reused.
