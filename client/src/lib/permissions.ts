// Mirror of api/src/common/permissions.ts — the single who-can-do-what matrix for the POS. Don't
// edit one without the other: permissions.test.ts imports the API file and fails on any drift.
//
// The floor roles form a ladder — WAITER → CASHIER → SUPERVISOR → MANAGER → ADMIN → SUPER_ADMIN —
// where each step can do everything the one below can, plus more. PASS/RUNNER/KITCHEN are a
// separate kitchen track. STAFF/ACCOUNTANT are invoicing-org roles; they're listed only where
// they already had access before the ladder existed, so legacy accounts keep working.

export type RoleName =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'ACCOUNTANT'
  | 'STAFF'
  | 'MANAGER'
  | 'SUPERVISOR'
  | 'CASHIER'
  | 'WAITER'
  | 'PASS'
  | 'RUNNER'
  | 'KITCHEN'
  | 'STOREKEEPER'

const KITCHEN_TRACK: RoleName[] = ['PASS', 'RUNNER', 'KITCHEN']
// Off the floor ladder: looks after stock (a shop's shelves or a restaurant's store), never sells.
const STOREKEEPER: RoleName[] = ['STOREKEEPER']
const LEGACY: RoleName[] = ['STAFF', 'ACCOUNTANT']
const ADMINS: RoleName[] = ['ADMIN', 'SUPER_ADMIN']
const MANAGER_UP: RoleName[] = ['MANAGER', ...ADMINS]
const SUPERVISOR_UP: RoleName[] = ['SUPERVISOR', ...MANAGER_UP]
const CASHIER_UP: RoleName[] = ['CASHIER', ...SUPERVISOR_UP]
const WAITER_UP: RoleName[] = ['WAITER', ...CASHIER_UP]
const EVERYONE: RoleName[] = [...WAITER_UP, ...KITCHEN_TRACK, ...STOREKEEPER, ...LEGACY]

export const PERMISSIONS = {
  // Sell: create orders, add/edit items, set customer/waiter/notes/order type
  ORDER_SELL: [...WAITER_UP, ...LEGACY],
  // Move items between orders (split a bill) and mark an order ready for payment
  ORDER_MERGE_MOVE: WAITER_UP,
  // Fold another open order into this one. Cashier and up: a waiter could otherwise pull another
  // waiter's table onto their own bill. Matches the "Merge Another Order In" button.
  ORDER_MERGE: CASHIER_UP,
  // When the org turns on "waiters keep to their own tables" (Organization.waitersOwnTablesOnly):
  // who may still work any waiter's order, move a table and change an order's waiter. Anyone
  // without it (a waiter-only account) is held to orders they own. No effect while the setting is off.
  ORDER_ANY_TABLE: [...CASHIER_UP, ...LEGACY],
  // Void an order or apply a discount. Roles below ORDER_APPROVE (i.e. CASHIER) must include an
  // approver's PIN — a cashier voiding/discounting their own sales unsupervised is the classic
  // till-theft pattern.
  ORDER_VOID_DISCOUNT: [...CASHIER_UP, ...LEGACY],
  ORDER_APPROVE: [...SUPERVISOR_UP, ...LEGACY],
  // Close an order and take payment (incl. Paystack checkout)
  PAYMENT_TAKE: [...CASHIER_UP, ...LEGACY],
  // Move a payment that landed on the wrong customer — a correction, so it sits above the cashier
  PAYMENT_REASSIGN: [...SUPERVISOR_UP, 'ACCOUNTANT'],
  // Move items of a paid wallet order onto another customer's account (moves debt between people).
  ORDER_MOVE_TO_CUSTOMER: MANAGER_UP,
  // Void a paid order that was entered twice. It takes a recorded payment off the books, so owner only.
  ORDER_VOID_DUPLICATE: ADMINS,
  // Take goods back on a paid retail sale and refund them. A cashier needs a supervisor's PIN.
  ORDER_RETURN: [...CASHIER_UP, ...LEGACY],
  // Fold a customer added from a transfer into the real one.
  CUSTOMER_LINK: SUPERVISOR_UP,
  // Online orders: see, accept, decline before accepting, mark ready. Cancelling an accepted one needs ORDER_APPROVE.
  ONLINE_ORDERS_HANDLE: [...CASHIER_UP, ...LEGACY],
  // Record that a declined or held payment has been refunded
  ONLINE_ORDERS_REFUND: MANAGER_UP,
  // POS payments list
  POS_PAYMENTS_VIEW: CASHIER_UP,
  // Unreconciled Moniepoint transfers: list, assign, resolve to wallet, ignore
  UNRECONCILED_TRANSFERS: CASHIER_UP,
  // Daily reconciliation against the Moniepoint statement: see it / upload and resolve. ACCOUNTANT is
  // listed for legacy accounts; POS businesses can't hand that role out yet.
  RECONCILIATION_VIEW: [...MANAGER_UP, 'ACCOUNTANT'],
  RECONCILIATION_MANAGE: [...MANAGER_UP, 'ACCOUNTANT'],
  // Open/close a shift (the cash-up)
  SHIFT_OPEN_CLOSE: [...CASHIER_UP, ...LEGACY],
  SHIFT_BACKDATE: MANAGER_UP,
  // Customer wallet
  WALLET_TOPUP: [...CASHIER_UP, 'ACCOUNTANT'],
  // A manual balance edit with no money behind it — the riskiest thing on the till
  WALLET_ADJUST: MANAGER_UP,
  // Grant/limit customer credit — a lending decision
  CUSTOMER_CREDIT: MANAGER_UP,
  // Floor set-up: tables, menu items/categories/recipes, order types, payment types
  TABLE_MANAGE: MANAGER_UP,
  MENU_MANAGE: MANAGER_UP,
  // Add a new menu item or category (incl. CSV import, which only creates). At a small counter the
  // cashier is often the one adding stock; editing prices and deleting stay with MENU_MANAGE.
  MENU_CREATE: CASHIER_UP,
  POS_CONFIG_MANAGE: MANAGER_UP,
  // Re-queue a failed print job — the kitchen is standing next to the jammed printer
  PRINT_RETRY: [...KITCHEN_TRACK, ...CASHIER_UP],
  // Item-sales report. WAITER only ever sees their own orders (see POS_REPORTS_ALL).
  POS_REPORTS_VIEW: [...WAITER_UP, ...LEGACY],
  POS_REPORTS_ALL: [...CASHIER_UP, ...LEGACY],
  // The redesigned Sales report (departments, dayparts, staff, controls) — manager-and-up view
  POS_SALES_REPORT_VIEW: MANAGER_UP,
  POS_DASHBOARD_VIEW: [...SUPERVISOR_UP, ...LEGACY],
  // Staff leaderboard (revenue / average check). Everyone on the floor can see the ranking; only
  // MANAGER and up see other people's actual figures (an org can open that to all — see
  // LeaderboardSettings.showAmountsToAll); only ADMIN configures it.
  LEADERBOARD_VIEW: WAITER_UP,
  LEADERBOARD_AMOUNTS_ALL: MANAGER_UP,
  LEADERBOARD_CONFIGURE: ADMINS,
  // Phone-number collection. Anyone on the floor can save a number (and earns the credit); only a
  // supervisor+ can key in paper/QR-form numbers on someone else's behalf ("Collected by"); a
  // manager+ can revoke a credit; only an admin sets up collection periods and targets.
  PHONE_CAPTURE: WAITER_UP,
  PHONE_QUICK_ADD: SUPERVISOR_UP,
  // Downloading the whole customer list as a file.
  CUSTOMER_EXPORT: MANAGER_UP,
  PHONE_CREDIT_REVOKE: MANAGER_UP,
  COLLECTION_VIEW: WAITER_UP,
  COLLECTION_CONFIGURE: ADMINS,
  // Period outcome (who earned the incentive, who faces a deduction) and its payroll CSV — money-adjacent, so manager+
  COLLECTION_OUTCOME: MANAGER_UP,
  // Loyalty programme. Anyone on the floor can enrol a member; only an admin changes the programme's rules.
  LOYALTY_ENROL: WAITER_UP,
  LOYALTY_CONFIGURE: ADMINS,
  // The restaurant's own year in review: sales, best month, top dishes, customers and the team's order counts.
  YEAR_IN_REVIEW_VIEW: ADMINS,
  // Support chat: ask Tarione support a question from inside the app. Off for a business until Tarione switches it on.
  SUPPORT_CHAT: EVERYONE,
  // Loyalty reports and the Welcome queue (members whose welcome message failed) — manager and above
  LOYALTY_REPORT: MANAGER_UP,
  // Today's running takings (paid + still-open) for the branch — the strip above the POS pages
  TODAY_TAKINGS_VIEW: WAITER_UP,
  // Stock counts/restocks vs. creating/editing/deleting/importing inventory items
  // The storekeeper runs the stock room end to end: counts and receives stock (ADJUST) and
  // creates, edits, reprices, deletes and imports items (MANAGE) — but never sells.
  INVENTORY_ADJUST: [...STOREKEEPER, ...MANAGER_UP],
  INVENTORY_MANAGE: [...STOREKEEPER, ...ADMINS],
  // Staff roster. MANAGER may only touch FLOOR_STAFF_ROLES accounts (enforced in UsersService)
  // ADMIN may touch anyone but admins; SUPER_ADMIN anyone.
  STAFF_MANAGE: MANAGER_UP,
} as const satisfies Record<string, readonly RoleName[]>

export type Permission = keyof typeof PERMISSIONS

// Accounts a MANAGER may create, edit, remove, or set a PIN for.
export const FLOOR_STAFF_ROLES: RoleName[] = ['WAITER', 'CASHIER', 'SUPERVISOR', ...KITCHEN_TRACK, ...STOREKEEPER]

// Roles that can sign in with a shared-terminal PIN instead of email+password. MANAGER and above
// keep email+password only (they have remote access and touch sensitive settings).
export const PIN_LOGIN_ROLES: RoleName[] = ['WAITER', 'CASHIER', 'SUPERVISOR', ...KITCHEN_TRACK, ...STOREKEEPER]

// Roles whose PIN can approve a cashier's void/discount at the till. MANAGER/ADMIN/SUPER_ADMIN
// can hold an approval-only PIN — it never works for sign-in (see PIN_LOGIN_ROLES).
export const APPROVAL_PIN_ROLES: RoleName[] = SUPERVISOR_UP

export function hasPermission(roles: readonly string[] | undefined, permission: Permission): boolean {
  const allowed = PERMISSIONS[permission] as readonly string[]
  return !!roles?.some((r) => allowed.includes(r))
}

// Convenience for components: `can(user, 'PAYMENT_TAKE')`.
export function can(user: { roles?: readonly string[] } | null | undefined, permission: Permission): boolean {
  return hasPermission(user?.roles, permission)
}

// A sign-in PIN needs every role PIN-eligible; an approval-only PIN just needs one approver role.
export function canHoldPin(roles: readonly string[] | undefined | null): boolean {
  if (!roles || roles.length === 0) return false
  return (
    roles.every((r) => (PIN_LOGIN_ROLES as readonly string[]).includes(r)) ||
    roles.some((r) => (APPROVAL_PIN_ROLES as readonly string[]).includes(r))
  )
}
