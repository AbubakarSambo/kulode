import type { UserRole } from '@/types'

// Single source of truth for which POS routes a restricted role can reach — shared by Sidebar.tsx
// (desktop nav) and AppLayout.tsx (mobile bottom dock) so the two can't drift apart. They used to
// each keep their own copy of these arrays "in lockstep" by convention; that convention broke
// twice over — AppLayout's icon lookup was missing '/pos/payments'/'/pos/unreconciled-transfers'
// entries that its own CASHIER/SUPERVISOR lists required (crashed any cashier/supervisor landing
// on a POS page), and separately AppLayout's CASHIER_ALLOWED_HREFS had silently fallen out of
// sync with Sidebar's broader one (missing '/pos/order/new', '/pos/menu', '/pos/categories').
// Consuming this module instead of a local copy makes both impossible: there is only one array to
// edit, and AppLayout's icon map is typed to require an entry for every href used here (see
// `AllowedHref` below), so a missing icon is a compile error rather than a runtime crash.

// Waiters handle selling, order tracking, customer lookup, and the table list
export const WAITER_ALLOWED_HREFS = ['/pos/order/new', '/pos/orders', '/pos/customers', '/pos/tables', '/pos/reports', '/pos/leaderboard'] as const

// Pass/Runner/Kitchen are kitchen-only roles — the ticket boards are the only pages they can see
// (no sales reports: the org's takings aren't kitchen business)
export const KITCHEN_ALLOWED_HREFS = ['/pos/kitchen', '/pos/drinks'] as const

// Cashiers can also sell, close out orders and take payment, view tables, and add (but not edit
// or delete) menu items and categories — no staff management or analytics beyond reports
export const CASHIER_ALLOWED_HREFS = [
  '/pos/order/new',
  '/pos/orders',
  '/pos/customers',
  '/pos/shift',
  '/pos/tables',
  '/pos/reports',
  '/pos/leaderboard',
  '/pos/menu',
  '/pos/categories',
  '/pos/unreconciled-transfers',
  '/pos/payments',
] as const

// Supervisors run the floor: everything a cashier can reach, plus the kitchen boards and the POS
// dashboard — but not floor set-up or the staff roster (both Manager+).
export const SUPERVISOR_ALLOWED_HREFS = [
  ...CASHIER_ALLOWED_HREFS,
  '/pos/kitchen',
  '/pos/drinks',
  '/pos/dashboard',
] as const

// Storekeepers look after stock — the inventory/catalogue page is all they need, and all they see
export const STOREKEEPER_ALLOWED_HREFS = ['/inventory'] as const

// Every href any of the arrays above can produce — AppLayout's icon lookup is typed as
// `Record<AllowedHref, ...>`, so adding a new href to any array above without also adding an icon
// for it there is a compile error, not a silent `undefined` icon at runtime.
export type AllowedHref =
  | (typeof WAITER_ALLOWED_HREFS)[number]
  | (typeof KITCHEN_ALLOWED_HREFS)[number]
  | (typeof CASHIER_ALLOWED_HREFS)[number]
  | (typeof SUPERVISOR_ALLOWED_HREFS)[number]
  | (typeof STOREKEEPER_ALLOWED_HREFS)[number]

// Roles that get a tight nav allowlist rather than the broader access every other role has.
// A user with multiple roles sees the UNION of what each individually unlocks — e.g. a
// Waiter+Pass user sees Sell/Orders/Customers AND the kitchen board. But if ANY assigned role
// is unrestricted (not in this map), that's already a superset of these allowlists, so the
// tight filtering is skipped entirely in favor of the normal broader rules.
export const RESTRICTED_ROLE_HREFS: Partial<Record<UserRole, readonly AllowedHref[]>> = {
  WAITER: WAITER_ALLOWED_HREFS,
  PASS: KITCHEN_ALLOWED_HREFS,
  RUNNER: KITCHEN_ALLOWED_HREFS,
  KITCHEN: KITCHEN_ALLOWED_HREFS,
  CASHIER: CASHIER_ALLOWED_HREFS,
  SUPERVISOR: SUPERVISOR_ALLOWED_HREFS,
  STOREKEEPER: STOREKEEPER_ALLOWED_HREFS,
}

// The mobile/tablet bottom dock holds at most this many links, plus "More". It used to show every
// href a role could reach: a cashier who also works the pass got 12 buttons in a ~450px bar, the
// labels crushed and "More" pushed off the edge. Everything else is still in the More drawer,
// which lists every page the role can open.
export const DOCK_MAX = 4

// Most-used first: the till, then the floor, then the kitchen boards, then the rest.
const DOCK_PRIORITY: readonly AllowedHref[] = [
  '/pos/order/new',
  '/pos/orders',
  '/pos/tables',
  '/pos/kitchen',
  '/pos/drinks',
  '/inventory',
  '/pos/customers',
  '/pos/shift',
  '/pos/payments',
  '/pos/dashboard',
  '/pos/reports',
  '/pos/leaderboard',
  '/pos/unreconciled-transfers',
  '/pos/menu',
  '/pos/categories',
]

/** The hrefs a restricted user gets in the bottom dock: their top DOCK_MAX by DOCK_PRIORITY. */
export function dockHrefs(allowed: readonly AllowedHref[]): AllowedHref[] {
  return DOCK_PRIORITY.filter((href) => allowed.includes(href)).slice(0, DOCK_MAX)
}

/** Null means "unrestricted" — at least one of the user's roles isn't in RESTRICTED_ROLE_HREFS. */
export function getRestrictedHrefsUnion(userRoles: UserRole[]): AllowedHref[] | null {
  const hasUnrestrictedRole = userRoles.some((r) => !(r in RESTRICTED_ROLE_HREFS))
  if (hasUnrestrictedRole) return null
  return Array.from(new Set(userRoles.flatMap((r) => RESTRICTED_ROLE_HREFS[r] ?? [])))
}
