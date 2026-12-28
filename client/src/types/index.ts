// Which feature modules an organization has access to (distinct from
// `businessType`, a free-text personalization category) — gates the POS
// and Invoicing nav groups/routes.
export type OrgModule = 'POS' | 'INVOICING' | 'BOTH'

// Which checkout flow and catalog shape a POS-module org uses — gates whether the client
// routes to the menu/table/kitchen-ticket flow or the barcode-scan retail checkout.
export type PosMode = 'RESTAURANT' | 'RETAIL'

// Plan types
export type PlanTier = 'FREE' | 'STARTER' | 'PRO' | 'BUSINESS'
export type SubscriptionStatus = 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'EXPIRED'
export type BillingPeriod = 'MONTHLY' | 'QUARTERLY' | 'BIANNUAL' | 'ANNUAL'

export interface PlanInfo {
  planTier: PlanTier
  subscriptionStatus: SubscriptionStatus
  trialEndDate?: string
  isGrandfathered: boolean
}

export interface SubscriptionDetails {
  planTier: PlanTier
  effectivePlan: PlanTier
  subscriptionStatus: SubscriptionStatus
  billingPeriod?: BillingPeriod
  trialEndDate?: string
  trialDaysRemaining: number | null
  subscriptionStartDate?: string
  subscriptionEndDate?: string
  isGrandfathered: boolean
  autoRenew: boolean
  // Platform-admin test accounts are charged this token amount (naira) for any plan.
  isTestAccount?: boolean
  testAccountPrice?: number | null
  paymentMethods?: {
    card: { type: string | null; last4: string | null } | null
    directDebit: { status: 'PENDING' | 'ACTIVE' | 'REVOKED'; bankName: string | null; last4: string | null } | null
    // Largest renewal (naira) charged to a bank account; bigger ones stay on the card.
    directDebitMaxAmount: number
    // Whether the Upgrade page may offer paying the first plan from a bank account.
    bankFirstPaymentEnabled?: boolean
    renewalPending: boolean
    // Pilot: pay from a bank account and create the renewal mandate in one step.
    directDebitChargeEnabled?: boolean
  }
  limits: {
    // The API's Infinity (BUSINESS plan, or users during a live trial) arrives as null once
    // JSON-serialized — null means unlimited.
    maxUsers: number | null
    maxInvoicesPerMonth: number | null
    restrictedPages: string[]
  }
  usage: {
    invoicesThisMonth: number
    activeUsers: number
  }
}

export interface SubscriptionPaymentRecord {
  id: string
  amount: number
  currency: string
  billingPeriod: BillingPeriod
  planTier: PlanTier
  paystackReference: string
  status: string
  paidAt: string
  periodStart: string
  periodEnd: string
  createdAt: string
}

// Auth types
export interface ImpersonationInfo {
  sessionId: string
  expiresAt: string
  readOnly: boolean
}

export interface User {
  id: string
  email: string
  firstName: string
  lastName: string
  roles: UserRole[]
  organizationId: string
  organizationName: string
  isEmailVerified?: boolean
  isPlatformAdmin?: boolean
  // Our own staff who set up businesses for their owners (the Business setups page).
  isPlatformManager?: boolean
  // Present only on a platform admin's read-only "View as Super Admin" session.
  impersonation?: ImpersonationInfo
  plan?: PlanInfo
  businessRole?: string
  organization?: {
    id: string
    name: string
    slug: string
    isPaystackVerified: boolean
    businessType?: string
    organizationSize?: string
    enabledModules?: OrgModule
    posMode?: PosMode
    vatEnabled?: boolean
    taxRate?: number
    entertainmentTaxEnabled?: boolean
    entertainmentTaxRate?: number
    serviceChargeEnabled?: boolean
    serviceChargeRate?: number
    logo?: string
    email?: string
    phone?: string
    address?: string
    paymentTerms?: string
    defaultNotes?: string
  }
}

export type UserRole =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'ACCOUNTANT'
  | 'STAFF'
  // POS-only-org roles
  | 'MANAGER'
  | 'SUPERVISOR'
  | 'CASHIER'
  | 'WAITER'
  | 'PASS'
  | 'RUNNER'
  | 'STOREKEEPER'
  | 'KITCHEN'

export interface AuthResponse {
  accessToken: string
  user: User
}

export interface OrganizationMembership {
  organizationId: string
  organizationName: string
  organizationSlug: string
  roles: UserRole[]
  isDefault: boolean
  // Belongs in the "All businesses" view: has a sales dashboard this user's role there can open
  hasSalesDashboard?: boolean
}

export interface RegisterResponse {
  message: string
  email: string
}

export interface TokenValidation {
  valid: boolean
  email?: string
  firstName?: string
}

export interface LoginCredentials {
  email: string
  password: string
}

export interface RegisterData {
  organizationName: string
  email: string
  firstName: string
  lastName: string
  password: string
  // Set from a `?type=restaurant|retail` query param on the landing page/register link that
  // referred this signup — see pages/auth/Register.tsx. Omitted defaults to RESTAURANT server-side.
  posMode?: PosMode
  // Honeypot field, always empty for real people. See pages/auth/Register.tsx.
  _hp?: string
}

// Organization
export interface Organization {
  id: string
  name: string
  slug: string
  email?: string
  phone?: string
  address?: string
  logo?: string
  invoicePrefix: string
  currency: string
  taxRate: number
  vatEnabled: boolean
  entertainmentTaxRate: number
  entertainmentTaxEnabled: boolean
  serviceChargeRate: number
  serviceChargeEnabled: boolean
  showQrCode: boolean
  showTakingsStrip: boolean
  waitersOwnTablesOnly: boolean
  /** A few minutes after a POS or transfer closes an order, the waiter can add the customer with no supervisor */
  attachCustomerAfterAutoClose?: boolean
  createCustomersFromTransfers?: boolean
  /** Credit sales need a supervisor or manager to approve them */
  creditSaleApproval?: boolean
  itemUndoWindowSeconds?: number
  shiftStartTime: string
  shiftEndTime: string
  paymentTerms?: string
  defaultNotes?: string
  isPaystackVerified: boolean
  bankAccountName?: string
  bankAccountNumber?: string
  settlementBank?: string
  receiptBankName?: string
  receiptBankAccountNumber?: string
  receiptBankAccountName?: string
  receiptFooterMessage?: string
  ownerWhatsappPhone?: string
  ownerReportEmail?: string
  businessType?: string
  organizationSize?: string
  enabledModules?: OrgModule
  posMode?: PosMode
  rcNumber?: string
  tin?: string
  googleSheetId?: string
  createdAt?: string
  // Set by the API for analytics: demo orgs (DEMO_ORG_IDS), internal test accounts, and orgs that have gone live.
  isDemo?: boolean
  isTestAccount?: boolean
  wentLiveAt?: string | null
}

// Client types
export interface Client {
  id: string
  name: string
  email?: string
  phone?: string
  address?: string
  notes?: string
  isActive: boolean
  clientType?: 'individual' | 'business' | string
  whatsappOptIn?: boolean
  whatsappOptInAt?: string
  whatsappOptInSource?: string | null
  /** Set when the customer replied STOP on WhatsApp. They stay opted out until re-consent. */
  whatsappOptedOutAt?: string | null
  createdAt: string
  _count?: {
    invoices: number
  }
}

// POS diner profiles — distinct from Client (invoicing customers)
export interface Customer {
  id: string
  name: string
  phone?: string
  email?: string
  notes?: string
  isActive: boolean
  walletBalance: number
  creditLimit: number
  /** Who set the credit limit and when, newest first. Only on a single customer. */
  creditChanges?: CustomerCreditChange[]
  /** Loyalty member: enrolled on purpose, separate from having a phone number */
  isMember?: boolean
  /** Set when TariOne added them itself from repeat transfers */
  autoAddedAt?: string | null
  enrolledAt?: string | null
  /** When staff recorded that they agreed to WhatsApp messages; null if not */
  messageConsentAt?: string | null
  lifetimeSpend?: number | string
  createdAt: string
  _count?: {
    orders: number
  }
}

export interface CustomerCreditChange {
  id: string
  previousLimit: number | string
  newLimit: number | string
  createdAt: string
  changedBy?: { firstName: string; lastName: string } | null
}

export type WalletTransactionType = 'TOPUP' | 'ORDER_DEBIT' | 'REFUND' | 'ADJUSTMENT'

export interface WalletTransaction {
  id: string
  customerId: string
  type: WalletTransactionType
  amount: number
  balanceBefore: number
  balanceAfter: number
  orderId?: string
  paymentId?: string
  reference?: string
  notes?: string
  createdAt: string
  createdBy?: {
    id: string
    firstName: string
    lastName: string
  }
  approvedBy?: {
    id: string
    firstName: string
    lastName: string
  } | null
}

// Invoice types
export type InvoiceStatus = 
  | 'DRAFT' 
  | 'SENT' 
  | 'PAID' 
  | 'PARTIALLY_PAID' 
  | 'OVERDUE' 
  | 'CANCELLED'

export interface InvoiceItem {
  id?: string
  serviceItemId?: string
  inventoryItemId?: string
  menuItemId?: string
  description: string
  quantity: number
  unitPrice: number
  /** Optional discount on this line; null/absent when there is none (see lib/invoiceTotals.ts) */
  discountType?: 'PERCENTAGE' | 'FIXED' | null
  discountValue?: number
  discountAmount?: number
  amount: number
}

export interface PaymentInstallment {
  id: string
  label: string
  sequence: number
  percentage: number
  amount: number
  isPaid: boolean
  paymentUrl?: string
}

export interface Invoice {
  id: string
  invoiceNumber: string
  status: InvoiceStatus
  issueDate: string
  dueDate: string
  subtotal: number
  discountType?: 'PERCENTAGE' | 'FIXED'
  discountPercent?: number
  discountAmount?: number
  taxRate?: number
  taxAmount: number
  total: number
  amountPaid: number
  /** Balance agreed not to collect. `total` is already reduced by it; the amount originally invoiced is total + this. */
  writtenOffAmount?: number
  notes?: string
  terms?: string
  paymentUrl?: string
  shareToken?: string
  client: Client
  items: InvoiceItem[]
  installments?: PaymentInstallment[]
  payments?: Payment[]
  createdBy?: {
    id: string
    firstName: string
    lastName: string
  }
  createdAt: string
  whatsappMessages?: WhatsappMessage[]
}

export type WhatsappMessageStatus = 'PENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED'

export interface WhatsappMessage {
  id: string
  status: WhatsappMessageStatus
  errorMessage?: string | null
  sentAt?: string | null
  createdAt: string
}

// Payment types
// Name of a per-org PaymentType (e.g. "CASH", "BANK_TRANSFER", or a custom one), or the
// reserved "PAYSTACK"/"WALLET" — a free-form per-org string, not a fixed set. See PaymentType below.
export type PaymentMethod = string

export interface Payment {
  id: string
  amount: number
  paymentMethod: PaymentMethod
  paymentDate: string
  reference?: string
  notes?: string
  isAutoRecorded: boolean
  paystackFees?: number
  platformFees?: number
  netAmount?: number
  moniepointReference?: string
  // What the cashier picked, when Moniepoint's confirmation showed the money came in another way
  originalPaymentMethod?: string
  invoice?: {
    id: string
    invoiceNumber: string
    total: number
    client?: {
      id: string
      name: string
    }
  }
  order?: {
    id: string
    source: string
    status: string
    total: number
    table?: { id: string; name: string } | null
    customer?: { id: string; name: string } | null
  }
  recordedBy?: {
    id: string
    firstName: string
    lastName: string
  }
  createdAt: string
}

// Vendor types
export type PaystackSubaccountStatus = 'PENDING' | 'ACTIVE' | 'FAILED'

export interface Vendor {
  id: string
  name: string
  serviceDescription?: string
  contactPerson?: string
  phone?: string
  email?: string
  bankAccountNumber?: string
  bankName?: string
  bankCode?: string
  isBankVerified?: boolean
  paystackSubaccountCode?: string
  paystackSubaccountStatus?: PaystackSubaccountStatus
  isActive: boolean
  createdAt: string
  updatedAt: string
}

// Service item types
export interface ServiceItem {
  id: string
  name: string
  description?: string
  unitPrice: number
  isActive: boolean
}

// Inventory types
export type StockMovementType =
  | 'RESTOCK'
  | 'ADJUSTMENT'
  | 'INVOICE_RESERVED'
  | 'INVOICE_DEDUCTED'
  | 'RESERVATION_RELEASED'

export type UnitOfMeasure = 'KG' | 'G' | 'L' | 'ML' | 'UNIT'

export type VatCategory = 'STANDARD' | 'ZERO_RATED' | 'EXEMPT'

export interface InventoryItem {
  id: string
  name: string
  description?: string
  unitPrice: number
  onHandQuantity: number
  reservedQuantity: number
  availableQuantity: number
  reorderLevel: number
  unitOfMeasure: UnitOfMeasure
  sku?: string
  isActive: boolean
  // Retail catalog fields — only set for items sold directly in a RETAIL posMode org.
  barcode?: string
  sellPrice?: number | null
  department?: string
  vatCategory: VatCategory
  createdAt: string
  updatedAt: string
}

export interface StockMovement {
  id: string
  organizationId: string
  inventoryItemId: string
  invoiceId?: string
  type: StockMovementType
  quantity: number
  onHandBefore: number
  onHandAfter: number
  notes?: string
  createdById?: string
  createdAt: string
}

// Restaurant POS types
export type TableStatus = 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'NEEDS_CLEANING'
// The name of an org's OrderType (e.g. "Dine In", "Takeaway", or a custom type like "Hotel Room
// Service") — a free-form per-org string, not a fixed set. See OrderType below.
export type OrderSource = string
export type OrderStatus = 'OPEN' | 'IN_KITCHEN' | 'READY' | 'CLOSED_PAID' | 'CLOSED_UNPAID' | 'CANCELLED' | 'MERGED'
export type OrderItemStatus = 'PENDING' | 'ON_IT' | 'PASS' | 'SERVED'
export type ShiftStatus = 'OPEN' | 'CLOSED'

export type MenuCategoryKind = 'FOOD' | 'DRINK' | 'OTHER'

export interface MenuCategory {
  id: string
  name: string
  sortOrder: number
  isActive: boolean
  /** Whether its dishes are on the online ordering page */
  showOnline: boolean
  kind: MenuCategoryKind
}

export interface OrderType {
  id: string
  name: string
  sortOrder: number
  isActive: boolean
  requiresTable: boolean
}

export interface PaymentType {
  id: string
  name: string
  sortOrder: number
  isActive: boolean
  // A comp: counts as settled but is kept out of sales and shown on its own line
  isComplimentary: boolean
}

export interface MenuItemIngredient {
  inventoryItemId: string
  name: string
  sku?: string
  unitOfMeasure: UnitOfMeasure
  quantityPerUnit: number
  // Ingredient's current cost per unit of measure, and quantityPerUnit × that
  unitCost: number
  lineCost: number
}

export interface MenuItem {
  id: string
  name: string
  description?: string
  price: number
  /** Set instead of a naira price for an item charged in US dollars; price is then 0 */
  usdPrice?: number | string | null
  categories: { id: string; name: string }[]
  inventoryItemId?: string
  imageUrl?: string
  isAvailable: boolean
  durationMinutes?: number
  // Online orders add this pack (another menu item) per portion; null adds none
  takeoutPackId?: string | null
  ingredients: MenuItemIngredient[]
  // Ingredient cost of one serving at today's inventory costs; null when there's no recipe
  plateCost: number | null
}

export interface RestaurantTable {
  id: string
  name: string
  section?: string
  capacity: number
  status: TableStatus
  isActive: boolean
  sortOrder: number
  orderTypeId?: string | null
  orderType?: { id: string; name: string } | null
}

export interface OrderItem {
  id: string
  menuItemId: string | null
  menuItem: {
    id: string
    name: string
    durationMinutes?: number
    categories: { category: { name: string; kind: MenuCategoryKind } }[]
  } | null
  // Set instead of menuItemId for a retail (posMode RETAIL) sale of a catalog item directly.
  inventoryItemId?: string | null
  itemName: string
  quantity: number
  unitPrice: number
  amount: number
  /** Dollar price of one, for an item priced in US dollars; unitPrice and amount are then 0 */
  usdUnitPrice?: number | string | null
  notes?: string
  /** Set when this line is a redeemed loyalty reward (₦0) */
  loyaltyRewardId?: string | null
  /** Who punched this line in; with the org's undo window, lets them take it back off without a PIN */
  addedById?: string | null
  createdAt?: string
  status: OrderItemStatus
  assignedToId?: string | null
  assignedTo?: { id: string; firstName: string; lastName: string } | null
  // Stamped when the item enters each status — null until reached. PENDING has no field of its
  // own (that's just the item's createdAt on the Order). Used to freeze the kitchen board's
  // countdown timer once an item is actually Served, and for future prep-time reporting.
  onItAt?: string | null
  passedAt?: string | null
  servedAt?: string | null
}

export interface OrderPayment {
  id: string
  amount: number
  paymentMethod: string
  // Date-only in the DB (no time component) — use `createdAt` instead when time-of-day matters,
  // e.g. in a list showing when a payment was actually taken.
  paymentDate: string
  createdAt: string
  /** Recorded by a Moniepoint POS or transfer match, not by a person */
  isAutoRecorded?: boolean
  /** For a wallet payment: who approved putting the customer into debt */
  walletTransactions?: { approvedBy?: { firstName: string; lastName: string } | null }[]
}

/** What paying an order earned its loyalty member (sent back with the closing payment) */
export interface LoyaltyEarned {
  customerId: string
  amount: number
  lifetimeSpend: number
  rewards: { ruleId: string; name: string; count: number }[]
}

export interface Order {
  id: string
  organizationId: string
  loyalty?: LoyaltyEarned
  /** The part of the discount that is a loyalty member discount */
  memberDiscountAmount?: number | string
  tableId?: string
  table?: { id: string; name: string; section?: string } | null
  customerId?: string
  customer?: { id: string; name: string; phone?: string; email?: string | null; isMember?: boolean; autoAddedAt?: string | null } | null
  waiterId?: string
  waiter?: { id: string; firstName: string; lastName: string; phone?: string } | null
  createdById: string
  createdBy?: { id: string; firstName: string; lastName: string }
  source: OrderSource
  status: OrderStatus
  subtotal: number
  taxAmount: number
  vatApplied: boolean
  entertainmentTaxApplied: boolean
  serviceChargeApplied: boolean
  deliveryFee?: number
  deliveryAreaName?: string | null
  vatAmount: number
  entertainmentTaxAmount: number
  serviceChargeAmount: number
  discountType: 'PERCENTAGE' | 'FIXED'
  discountPercent: number
  discountAmount: number
  discountReason?: string
  cancelReason?: string | null
  /** Set on an order voided because it was entered twice: the order that stands. */
  duplicateOfId?: string | null
  /** Orders voided as second entries of this one. */
  duplicates?: { id: string }[]
  cancelledBy?: { id: string; firstName: string; lastName: string } | null
  total: number
  amountPaid: number
  notes?: string
  closedAt?: string
  createdAt: string
  updatedAt: string
  // Set only when a waiter adds/edits/removes an item after the order was placed — distinct from
  // `updatedAt`, which also bumps on the kitchen's own per-item status taps. Used by the kitchen
  // board to float a genuinely-modified order back to the top without reshuffling on every tap.
  itemsModifiedAt?: string | null
  items: OrderItem[]
  payments: OrderPayment[]
}

export interface ShiftPaymentBreakdown {
  id: string
  paymentMethod: string
  expectedAmount: number
  countedAmount: number
  variance: number
}

export interface Shift {
  id: string
  status: ShiftStatus
  openingFloat: number
  expectedCash?: number
  countedCash?: number
  variance?: number
  notes?: string
  openedAt: string
  closedAt?: string
  openedBy?: { id: string; firstName: string; lastName: string }
  closedBy?: { id: string; firstName: string; lastName: string }
  breakdowns?: ShiftPaymentBreakdown[]
}

// Tax types
export type TaxCategory =
  | 'RENT'
  | 'SALARIES'
  | 'UTILITIES'
  | 'MARKETING'
  | 'TRANSPORT'
  | 'PROFESSIONAL_FEES'
  | 'LOAN_INTEREST'
  | 'CAPITAL_ASSETS'
  | 'NON_DEDUCTIBLE'
  | 'UNCATEGORIZED'

export const TAX_CATEGORY_LABELS: Record<TaxCategory, string> = {
  RENT: 'Rent',
  SALARIES: 'Salaries & Wages',
  UTILITIES: 'Utilities',
  MARKETING: 'Marketing & Advertising',
  TRANSPORT: 'Transport & Travel',
  PROFESSIONAL_FEES: 'Professional Fees',
  LOAN_INTEREST: 'Loan Interest',
  CAPITAL_ASSETS: 'Capital Assets',
  NON_DEDUCTIBLE: 'Non-Deductible',
  UNCATEGORIZED: 'Uncategorized',
}

export const TAX_CATEGORIES: TaxCategory[] = [
  'RENT', 'SALARIES', 'UTILITIES', 'MARKETING', 'TRANSPORT',
  'PROFESSIONAL_FEES', 'LOAN_INTEREST', 'CAPITAL_ASSETS',
  'NON_DEDUCTIBLE', 'UNCATEGORIZED',
]

export interface TaxReportLog {
  id: string
  organizationId: string
  userId: string
  periodStart: string
  periodEnd: string
  generatedAt: string
  user: { firstName: string; lastName: string; email: string }
}

export interface DeductibleSummary {
  year: number
  total: number
  byCategory: Array<{ category: TaxCategory; label: string; total: number; count: number }>
}

export interface TaxComplianceItem {
  id: string
  label: string
  status: 'ok' | 'warn' | 'error'
  hint: string
}

export interface TaxFilingPreview {
  period: { startDate: string; endDate: string }
  organization: { name: string; email?: string; address?: string } | null
  revenue: {
    totalRevenue: number
    totalCollected: number
    totalOutstanding: number
    vatCollected: number
    invoiceCount: number
    paidInvoiceCount: number
  }
  expenses: {
    deductible: {
      total: number
      byCategory: Array<{ category: TaxCategory; label: string; total: number; count: number }>
    }
    nonDeductible: { total: number; count: number }
  }
  tax: {
    taxableProfit: number
    citStatus: string
    citAmount: number
    vatCollected: number
    vatPaidOnExpenses: number
    netVatLiability: number
  }
  compliance: TaxComplianceItem[]
}

// Expense types
export interface ExpenseCategory {
  id: string
  name: string
  description?: string
  isActive: boolean
}

export interface Expense {
  id: string
  description: string
  amount: number
  expenseDate: string
  recipient?: string
  vendorId?: string
  vendor?: { id: string; name: string }
  paymentMethod: PaymentMethod
  reference?: string
  notes?: string
  taxCategory: TaxCategory
  isDeductible: boolean
  category?: ExpenseCategory
  recordedBy?: {
    id: string
    firstName: string
    lastName: string
  }
  createdAt: string
}

// Report types
export interface FinancialSummary {
  period: { startDate: string; endDate: string }
  income: { total: number; paymentCount: number; change?: number }
  expenses: { total: number; expenseCount: number; change?: number }
  profit: number
  profitChange?: number
  profitMargin: number | string
  cumulativeCash?: number
  runwayMonths?: number | null
  invoices: Record<string, { count: number; total: number }>
  insights?: Array<{
    id: string
    type: 'info' | 'warning' | 'critical'
    title: string
    message: string
  }>
}

export interface CashflowReport {
  period: { startDate: string; endDate: string }
  monthly: Array<{
    month: string
    income: number
    expenses: number
    net: number
  }>
  totals: {
    income: number
    expenses: number
    net: number
  }
}

// Pagination
export interface PaginatedResponse<T> {
  data: T[]
  meta: {
    total: number
    page: number
    limit: number
    totalPages: number
    totalAmount?: number
  }
}

// API Response wrapper
export interface ApiResponse<T> {
  success: boolean
  data: T
}

// Platform admin types
export type PlatformPeriod = 'current_month' | 'last_30_days' | 'last_90_days' | 'ytd'

export interface PlatformDashboard {
  organizations: {
    total: number
    newThisWeek: number
    newThisMonth: number
    active: number
    inactive: number
    lastMonth: number
    changePct: number | null
  }
  users: {
    total: number
  }
  revenue: {
    gmv: number
    gmvCurrentMonth: number
    gmvPreviousMonth: number
    gmvChangePct: number | null
    platformFees: number
    platformFeesCurrentMonth: number
    platformFeesPreviousMonth: number
    platformFeesChangePct: number | null
  }
  subscriptions: {
    byPlan: { FREE: number; STARTER: number; PRO: number; BUSINESS: number }
    payingByPlan: { FREE: number; STARTER: number; PRO: number; BUSINESS: number }
    byStatus: { TRIALING: number; ACTIVE: number; CANCELLED: number; EXPIRED: number }
    byPlanStatus: Record<string, { TRIALING: number; ACTIVE: number; CANCELLED: number; EXPIRED: number }>
    grandfathered: number
    revenue: number
    revenueCurrentMonth: number
    revenuePreviousMonth: number
    revenueChangePct: number | null
  }
  health: {
    trialConversionRate: number
    monthlyActiveTenants: number
    monthlyActiveTenantsRate: number
    trialsExpiringThisWeek: number
    trialsExpiringThisMonth: number
    churnedOrgs: number
    collectedGmv: number
    collectedGmvCurrentMonth: number
    collectedGmvPreviousMonth: number
    collectedGmvChangePct: number | null
    trialsExpiringSoon: Array<{
      id: string
      name: string
      slug: string
      planTier: PlanTier
      trialEndDate: string | null
      daysRemaining: number | null
      userCount: number
      invoiceCount: number
    }>
  }
  invoices: Record<string, { count: number; total: number }>
  recentSignups: Array<{
    id: string
    name: string
    slug: string
    userCount: number
    invoiceCount: number
    createdAt: string
    planTier: PlanTier
    subscriptionStatus: SubscriptionStatus
    isGrandfathered: boolean
    trialEndDate: string | null
  }>
  topOrganizations: Array<{
    id: string
    name: string
    slug: string
    userCount: number
    invoiceCount: number
    volume: number
    createdAt: string
    planTier: PlanTier
    subscriptionStatus: SubscriptionStatus
    isGrandfathered: boolean
  }>
  trends: Array<{
    month: string
    mrr: number
    collectedGmv: number
    payingTenants: number
    trialingTenants: number
  }>
}

export interface WarRoomVenue {
  id: string
  name: string
  planTier: string
  subscriptionStatus: string
  isGrandfathered: boolean
  isPaying: boolean
  monthlyRevenue: number
  planEndsAt: string | null
  today: { orders: number; sales: number }
  sameTimeLastWeek: { orders: number; sales: number }
  week: { orders: number; sales: number }
  /** Percent against the venue's own recent weekly average; null when there isn't enough history. */
  changeFromUsual: number | null
  /** Orders per business day, oldest first; the last entry is today. */
  sparkline: number[]
  firstOrderAt: string | null
  lastOrderAt: string | null
  printAgent: 'NONE' | 'ONLINE' | 'OFFLINE'
  failedPrintsWeek: number
}

export interface PlatformWarRoom {
  generatedAt: string
  dataStart: string
  summary: {
    ordersToday: number
    ordersSameTimeLastWeek: number
    salesToday: number
    salesSameTimeLastWeek: number
    venuesTradingNow: number
    venuesOrderedToday: number
    venuesActiveWeek: number
    mrr: number
    payingCount: number
    usingWithoutPayingCount: number
  }
  attention: Array<{
    organizationId: string
    name: string
    kind: string
    severity: 'critical' | 'warning' | 'info'
    reason: string
  }>
  venues: WarRoomVenue[]
}

export interface PlatformAdminActivity {
  organizations: Array<{
    id: string
    name: string
    /** The latest of its admins' activity; null when none has been seen since tracking began. */
    lastSeenAt: string | null
    admins: Array<{
      id: string
      name: string
      email: string | null
      role: 'SUPER_ADMIN' | 'ADMIN'
      lastSeenAt: string | null
      lastLoginAt: string | null
    }>
  }>
}

export interface PlatformDailyOrders {
  /** YYYY-MM-DD in Africa/Lagos, oldest first. The last entry is today. */
  days: string[]
  totals: number[]
  organizations: Array<{ id: string; name: string; counts: number[] }>
}

export interface PlatformPosDashboard {
  organizations: {
    total: number
    newThisWeek: number
    newThisMonth: number
    active: number
    inactive: number
    /** Active paid subscriptions (not grandfathered, not test accounts). */
    paying: { total: number; byPlan: { STARTER: number; PRO: number; BUSINESS: number } }
    lastMonth: number
    changePct: number | null
  }
  revenue: {
    gmv: number
    gmvCurrentMonth: number
    gmvPreviousMonth: number
    gmvChangePct: number | null
    collectedGmv: number
    collectedGmvCurrentMonth: number
    collectedGmvPreviousMonth: number
    collectedGmvChangePct: number | null
  }
  orders: {
    byStatus: Record<string, { count: number; total: number }>
    bySource: Record<string, number>
  }
  health: {
    monthlyActiveTenants: number
    monthlyActiveTenantsRate: number
    printerAdoption: number
    printerAdoptionRate: number
    tableAdoption: number
    tableAdoptionRate: number
  }
  recentSignups: Array<{
    id: string
    name: string
    slug: string
    userCount: number
    orderCount: number
    createdAt: string
    planTier: PlanTier
    subscriptionStatus: SubscriptionStatus
    isGrandfathered: boolean
  }>
  topOrganizations: Array<{
    id: string
    name: string
    slug: string
    userCount: number
    orderCount: number
    volume: number
    createdAt: string
    planTier: PlanTier
    subscriptionStatus: SubscriptionStatus
    isGrandfathered: boolean
  }>
  trends: Array<{
    month: string
    collectedGmv: number
    orderCount: number
    activeTenants: number
  }>
}

export interface PlatformOrganization {
  id: string
  name: string
  slug: string
  email: string | null
  phone: string | null
  planTier: PlanTier
  subscriptionStatus: SubscriptionStatus
  isGrandfathered: boolean
  isTestAccount: boolean
  isAccountingFeedEnabled: boolean
  supportChatEnabled?: boolean
  platformFeePercent: number
  enabledModules: OrgModule
  posMode: PosMode
  createdAt: string
  userCount: number
  invoiceCount: number
  orderCount: number
  trialStartDate: string | null
  trialEndDate: string | null
  subscriptionStartDate: string | null
  subscriptionEndDate: string | null
  daysInTrial: number | null
  trialDaysRemaining: number | null
  lastInvoiceAt: string | null
  lastActiveAt: string | null
}

export interface PlatformOrganizationsResponse {
  items: PlatformOrganization[]
  meta: {
    total: number
    page: number
    limit: number
    totalPages: number
  }
}

export interface PendingVendorPayout {
  id: string
  name: string
  bankName: string | null
  bankAccountNumber: string | null
  paystackSubaccountCode: string | null
  paystackSubaccountStatus: PaystackSubaccountStatus
  createdAt: string
  organization: {
    id: string
    name: string
    slug: string
  }
}

export interface GoLiveCounts {
  orders: number
  payments: number
  shifts: number
  invoices: number
  expenses: number
  walletTransactions: number
  unreconciledTransfers: number
  whatsappMessages: number
  stockMovements: number
  stockItemsRestored: number
  customers: number
  customersWithWalletBalance: number
}

export interface GoLivePreview {
  organization: { id: string; name: string; wentLiveAt: string | null }
  counts: GoLiveCounts
  firstActivityAt: string | null
  lastActivityAt: string | null
}

export interface GoLiveSummary {
  ranBy: { id: string; email: string }
  deleteCustomers: boolean
  counts: GoLiveCounts
}

export interface PlatformOrganizationDetails extends PlatformOrganization {
  wentLiveAt: string | null
  goLiveSummary: GoLiveSummary | null
  clientCount: number
  paymentCount: number
  totalGmv: number
  totalPayments: number
  users: Array<{
    id: string
    email: string
    firstName: string
    lastName: string
    roles: string[]
    isActive: boolean
    createdAt: string
  }>
}

export interface PlatformUserLookup {
  id: string
  email: string
  firstName: string
  lastName: string
  organizationId: string
  organization: { id: string; name: string; slug: string }
  organizationMemberships: Array<{
    organizationId: string
    roles: UserRole[]
    isDefault: boolean
    organization: { id: string; name: string; slug: string }
  }>
}

export interface GrantedOrgAccess {
  organizationId: string
  organizationName: string
  roles: UserRole[]
  isDefault: boolean
}


/** Goods a shopper brought back after a paid retail sale. */
export interface SaleReturn {
  id: string
  reason: string
  /** A payment method name, or WALLET for store credit. */
  refundMethod: string
  refundAmount: number
  createdAt: string
  createdBy: string | null
  approvedBy: string | null
  lines: Array<{
    id: string
    orderItemId: string
    itemName: string
    quantity: number
    refundAmount: number
    restocked: boolean
  }>
}

export interface DuplicateCandidates {
  /** Why this order can't be voided as a duplicate, or null. */
  blocked: string | null
  orders: {
    id: string
    tableName: string | null
    source: string
    total: number
    createdAt: string
    staffName: string | null
    paymentMethods: string[]
    items: { name: string; quantity: number }[]
  }[]
}
