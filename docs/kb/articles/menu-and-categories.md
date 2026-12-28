---
sources:
  - api/src/modules/menu/**
  - client/src/pages/pos/MenuManagementPage.tsx
  - client/src/pages/pos/MenuCategoriesPage.tsx
  - client/src/pages/pos/MenuItemDetailPage.tsx
  - client/src/pages/settings/CategoriesPage.tsx
---

# Menu and categories

Status: live, restaurant mode only (retail shops sell products from Inventory; see `inventory.md`).
Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## What it does

The **Menu** is everything a restaurant sells: each item has a name, price, optional description, prep
time and one or more **categories**. Categories group the menu on the Sell screen, and they also decide:

- which **printer** an item's docket goes to (set per printer; see `printing.md`)
- whether an item shows on the **Kitchen** or the **Drinks** board (the category's **Type**)
- food vs drink figures in reports and customers' year in review

## Who can do what

| Action | Who |
|---|---|
| Add a menu item or category, import a CSV | Cashier and up |
| Edit prices or details, delete items or categories, edit recipes | Manager and up |

## Categories (Categories in the menu)

Each category has a name, a **sort order** (its position on the Sell screen) and a **Type**: Food, Drink or
Other.

**The Type decides the board.** An item shows on the **Drinks** board only if at least one of its
categories has Type **Drink**. Everything else goes to the **Kitchen** board. This is separate from printer
routing: an item can print at the bar printer and still appear on the Kitchen board if its category isn't
marked Drink.

**Online ordering.** Which categories guests can order from is set in Settings → Online ordering (**Online
menu**), not here. See `online-ordering.md`.

**Deleting a category hides it; it isn't erased.** It disappears from the category list and the Sell
screen's category tabs, and its tag no longer shows on items. But:

- items keep it, and still appear under "All" on the Sell screen
- printers that route it keep printing those items
- **its name can't be used again**: creating a category with the same name says "A menu category with this
  name already exists", even though it isn't visible. Use a slightly different name.

## Menu items (Menu in the menu)

- **Add** an item with name, price, categories, description and prep time (minutes). Names must be unique:
  "A menu item with this name already exists".
- The description is optional. An item without one can be edited and saved with the description left empty.
- An item can be in several categories (for example "Starters" and "Mains").
- **Available / unavailable**: an unavailable item disappears from the Sell screen, and anyone trying to
  add it gets "(item) is currently unavailable". Use this for something that's run out today instead of
  deleting it.
- **Prep time** drives the countdown on the kitchen boards. Items without one aren't timed.
- **Takeout pack**: for online orders, a pack item (for example "Takeout Mid Pack") can be added
  automatically for each portion of a dish.
- **Deleting an item** removes it for good. Past orders and receipts keep its name and price.

### Items priced in US dollars

For something charged at a flat dollar fee that someone else pays you for later, such as an airport lounge pass:
edit the item, change the currency beside **Price** from **₦ Naira** to **$ US dollars** and enter the amount.

- An item is priced in naira **or** in dollars, not both. TariOne doesn't convert between them; there's no exchange
  rate.
- The Sell screen, bill and receipt show it in dollars. If the bill also has naira items, it shows two totals: the
  naira **Total** and a **US dollar total**.
- **Nothing is collected for it at the till.** Only the naira total is paid. A bill with only dollar items closes with
  no payment taken. TariOne doesn't record a guest paying in dollars, or whether the pass company has paid you.
- VAT, service charge and discounts don't apply to it.
- The **Sales report** counts and totals dollar items on their own (see `reports-dashboard-business-day.md`), and so
  does the shift email. They're in no naira figure. The Dashboard, the WhatsApp shift report and the Orders list show
  naira only.
- Each sale keeps the dollar price it was sold at. Sales made before the dollar price was set aren't counted in
  dollars.
- It can't be ordered online.

### Item detail page

Opening an item shows how it's selling (times ordered, revenue, last ordered, recent orders) and its price
history. If a **recipe** is set, it also shows plate cost, gross profit and margin.

### Recipes

**Edit Recipe** links the item to stock items from Inventory (Pro), with how much of each is used per
portion. The plate cost is worked out from the stock prices.

**Recipe stock is deducted when the item is marked Served** on the kitchen board or the order, not when
the bill is paid. If the kitchen never marks items Served, recipe stock never goes down. Stock stops at
zero rather than blocking service.

(An older menu item linked directly to one stock item, without a recipe, is deducted when the bill is fully
paid instead. No screen sets that link.)
Quantities are in the stock item's own unit; there's no conversion between units.

## Importing a menu from a spreadsheet

**Menu** → **Import CSV**. Columns: **Name** (required), **Description**, **Price** (required),
**Categories**.

- Prices can be written as "1,200.00" or "₦1,200". Write a US dollar price as "$20".
- Several categories go in one cell separated by `;` or `/` (for example `Starters;Mains`).
- Categories that don't exist yet are created.
- Import only adds items. It doesn't update existing ones; a row whose name already exists fails.
- A sample file can be downloaded from the import window.

## Troubleshooting

**An item isn't on the Sell screen**
1. Is it marked unavailable?
2. Is the Sell screen filtered to a category the item isn't in? Check "All".
3. Was it deleted?

**An item is on the wrong board (Kitchen instead of Drinks, or the other way round)**
Check the Type of the item's categories under **Categories**. Any category with Type Drink sends it to
Drinks.

**Can't create a category: "already exists", but it isn't in the list**
A category with that name was deleted earlier. Use a different name.

**An item printed at the wrong printer**
Printer routing is set per printer, not here. See `printing.md`.

**A red box says "N menu items don't print anywhere"**
Those items' categories aren't selected on any kitchen or bar printer, so orders for them print nowhere.
It usually follows creating a new category. Fix it in Settings → Printers → **Manage routing** (the box
has a **Fix in Printers** link). See `printing.md`.

**Can't change a price**
Editing needs Manager and up. Cashiers can only add new items.

**Import failed on some rows**
Missing name or price, a price that isn't a number, or a name that's already on the menu.

## Internal notes (not for customers)

- Dollar items: `MenuItem.usdPrice` with `price` 0, copied to `OrderItem.usdUnitPrice` when the line is added; the
  line's `amount` stays 0. Helpers: `api/src/modules/orders/usd-amount.ts`, `client/src/lib/usd.ts`.
- `api/src/modules/menu/menu.service.ts`: category delete sets `isActive: false`
  (`removeCategory`); item delete is a hard delete (`removeItem`); `findAllCategories` filters
  `isActive: true`; `createCategory` checks the unique name including inactive rows.
- Board split: `client/src/pages/kitchen/StationTicketsPage.tsx` `itemStation` (any category with kind
  `DRINK`).
- Stock: recipe items deduct in `OrdersService.updateItemStatus` on the first move to `SERVED`
  (`InventoryService.deductRecipeForOrderItem`); directly linked items and retail sales deduct at final
  payment (`deductForOrder`).
- CSV import runs in the browser, one API call per row: `client/src/pages/pos/MenuManagementPage.tsx`.
- Inactive categories keep their `MenuCategoryPrinter` rows, and routing in `printing.service.ts` doesn't
  look at `isActive`.
