import apiClient from './client'
import type { ApiResponse, Order, OrderStatus, OrderItemStatus, PaginatedResponse, SaleReturn, DuplicateCandidates } from '@/types'
import {
  enqueueCreateOrder,
  enqueueAddItems,
  enqueueCloseOrder,
  flushOfflineQueue,
  LOCAL_ORDER_PREFIX,
} from '@/lib/offlineOrderQueue'

export interface CreateOrderItemData {
  // Exactly one of menuItemId/inventoryItemId — menuItemId for a restaurant order, inventoryItemId
  // for a retail (scan-to-cart) sale of a catalog item directly.
  menuItemId?: string
  inventoryItemId?: string
  quantity: number
  notes?: string
}

export interface CreateOrderData {
  tableId?: string
  customerId?: string
  waiterId?: string
  source?: string
  items: CreateOrderItemData[]
  notes?: string
  applyVat?: boolean
  applyEntertainmentTax?: boolean
  applyServiceCharge?: boolean
  deliveryAreaId?: string
}

export interface CloseOrderData {
  /** Supervisor's or manager's PIN for a credit sale that needs approval */
  approverPin?: string
  paymentMethod: string
  amount?: number
  customerEmail?: string
  reference?: string
  notes?: string
}

export interface OrderFilter {
  page?: number
  limit?: number
  status?: OrderStatus
  statuses?: OrderStatus[]
  tableId?: string
  customerId?: string
  waiterId?: string
  search?: string
}

/** Lightweight projection returned by `ordersApi.listSummary` — see `?summary=true` on the API. */
export interface OrderSummary {
  id: string
  tableId?: string
  table?: { id: string; name: string; section?: string } | null
  customer?: { id: string; name: string; phone?: string; isMember?: boolean } | null
  status: OrderStatus
  total: number
  amountPaid: number
  source: Order['source']
  createdAt: string
  waiter?: { id: string; firstName: string; lastName: string }
  createdBy?: { id: string; firstName: string; lastName: string }
  _count: { items: number }
}

/** Marker so the UI can tell a locally-queued (not-yet-synced) order apart from a real one. */
export interface PendingOrder {
  __offlinePending: true
  localOrderId: string
  tableId?: string
  items: { menuItemId?: string; inventoryItemId?: string; quantity: number; notes?: string }[]
}

/** Marker for a mutation (add-items/close) that got queued rather than applied immediately. */
export interface QueuedResult {
  __offlinePending: true
}

function isNoResponseError(err: unknown): boolean {
  const axiosErr = err as { response?: unknown }
  return !axiosErr.response
}

export interface ReturnReceiptData {
  returnNumber: string
  receiptNumber: string
  createdAt: string
  customer?: { name: string; phone?: string | null } | null
  handledBy?: string | null
  approvedBy?: string | null
  reason: string
  /** A payment method name, or WALLET for store credit. */
  refundMethod: string
  lines: Array<{ name: string; quantity: number; amount: number; restocked: boolean }>
  refundAmount: number
  vatAmount: number
  organization: { name: string; email?: string | null; phone?: string | null; address?: string | null }
}

export const ordersApi = {
  list: async (filter?: OrderFilter): Promise<PaginatedResponse<Order>> => {
    const response = await apiClient.get<ApiResponse<PaginatedResponse<Order>>>('/orders', {
      params: filter,
      // Axios defaults array params to `statuses[]=a&statuses[]=b`, but this API's query parser
      // only turns repeated bare keys (`statuses=a&statuses=b`) into an array — bracket notation
      // arrives as a literal `"statuses[]"` property and fails DTO validation.
      paramsSerializer: { indexes: null },
    })
    return response.data.data
  },
  get: async (id: string): Promise<Order> => {
    const response = await apiClient.get<ApiResponse<Order>>(`/orders/${id}`)
    return response.data.data
  },

  /**
   * Same filtering as `list`, but the server returns a lightweight projection (id, tableId,
   * status, total, waiter/createdBy names) instead of the full order graph — for views like the
   * table floor board that render a couple of fields per order but not items/menuItem/payments/
   * customer, which `list` would fetch and discard on every poll.
   */
  listSummary: async (filter?: OrderFilter): Promise<PaginatedResponse<OrderSummary>> => {
    const response = await apiClient.get<ApiResponse<PaginatedResponse<OrderSummary>>>('/orders', {
      params: { ...filter, summary: true },
      paramsSerializer: { indexes: null },
    })
    return response.data.data
  },

  /**
   * Creates an order. If the network is unreachable, queues it in IndexedDB instead of failing
   * and returns a PendingOrder placeholder — see src/lib/offlineOrderQueue.ts for sync behavior.
   * Always sends a clientRequestId, generated once and reused if the online attempt fails over
   * to the offline queue, so a lost response can never turn into a duplicate order.
   */
  create: async (data: CreateOrderData): Promise<Order | PendingOrder> => {
    if (!navigator.onLine) {
      const { localOrderId } = await enqueueCreateOrder(data)
      return { __offlinePending: true, localOrderId, tableId: data.tableId, items: data.items }
    }
    const clientRequestId = crypto.randomUUID()
    try {
      const response = await apiClient.post<ApiResponse<Order>>('/orders', { ...data, clientRequestId })
      return response.data.data
    } catch (err: unknown) {
      if (isNoResponseError(err)) {
        const { localOrderId } = await enqueueCreateOrder(data, clientRequestId)
        return { __offlinePending: true, localOrderId, tableId: data.tableId, items: data.items }
      }
      throw err
    }
  },

  /**
   * Adds items to an order. `id` may be a real server id or a `local:` id for an order that
   * hasn't synced yet — in the latter case this always queues (there's nothing to call yet) and
   * the queue resolves the real id once the parent CREATE_ORDER syncs.
   */
  addItems: async (id: string, items: CreateOrderItemData[]): Promise<Order | QueuedResult> => {
    if (id.startsWith(LOCAL_ORDER_PREFIX) || !navigator.onLine) {
      await enqueueAddItems(id, items)
      return { __offlinePending: true }
    }
    const clientRequestId = crypto.randomUUID()
    try {
      const response = await apiClient.post<ApiResponse<Order>>(`/orders/${id}/items`, { items, clientRequestId })
      return response.data.data
    } catch (err: unknown) {
      if (isNoResponseError(err)) {
        await enqueueAddItems(id, items, clientRequestId)
        return { __offlinePending: true }
      }
      throw err
    }
  },

  updateItemStatus: async (orderId: string, itemId: string, status: OrderItemStatus): Promise<Order> => {
    const response = await apiClient.patch<ApiResponse<Order>>(`/orders/${orderId}/items/${itemId}/status`, { status })
    return response.data.data
  },

  updateItemAssignee: async (orderId: string, itemId: string, assignedToId: string | null): Promise<Order> => {
    const response = await apiClient.patch<ApiResponse<Order>>(`/orders/${orderId}/items/${itemId}/assignee`, {
      assignedToId,
    })
    return response.data.data
  },

  /**
   * Edits a PENDING item's quantity and/or notes. Quantity 0 removes it (cancelling the order if
   * it was the last item). Omit notes to leave it unchanged. Reducing or removing needs a
   * supervisor's/manager's `approverPin` for roles below supervisor — it's already on a docket.
   */
  updateItem: async (
    orderId: string,
    itemId: string,
    data: { quantity: number; notes?: string; reason?: string; approverPin?: string },
  ): Promise<Order> => {
    const response = await apiClient.patch<ApiResponse<Order>>(`/orders/${orderId}/items/${itemId}`, data)
    return response.data.data
  },

  /** On a paid order (loyalty on) the server also needs a reason, and a supervisor PIN from anyone below supervisor. */
  setCustomer: async (id: string, customerId: string | null, approval?: { reason: string; approverPin?: string }): Promise<Order> => {
    const response = await apiClient.patch<ApiResponse<Order>>(`/orders/${id}/customer`, { customerId, ...approval })
    return response.data.data
  },

  /** No areaId takes delivery off the order. */
  setDelivery: async (id: string, body: { areaId?: string; approverPin?: string }): Promise<Order> => {
    const response = await apiClient.patch<ApiResponse<Order>>(`/orders/${id}/delivery`, body)
    return response.data.data
  },

  /** Takes the loyalty member's preset discount off the qualifying lines. A supervisor PIN is only needed to stack it on another discount. */
  applyMemberDiscount: async (id: string, approverPin?: string): Promise<Order> => {
    const response = await apiClient.post<ApiResponse<Order>>(`/orders/${id}/member-discount`, approverPin ? { approverPin } : {})
    return response.data.data
  },
  removeMemberDiscount: async (id: string): Promise<Order> => {
    const response = await apiClient.delete<ApiResponse<Order>>(`/orders/${id}/member-discount`)
    return response.data.data
  },

  /** Put a member's earned reward on the order as a ₦0 item. Needs a connection — a reward can only be claimed once. */
  redeemReward: async (id: string, data: { rewardId: string; menuItemId: string }): Promise<Order> => {
    const response = await apiClient.post<ApiResponse<Order>>(`/orders/${id}/redeem-reward`, data)
    return response.data.data
  },

  setWaiter: async (id: string, waiterId: string | null): Promise<Order> => {
    const response = await apiClient.patch<ApiResponse<Order>>(`/orders/${id}/waiter`, { waiterId })
    return response.data.data
  },

  setNotes: async (id: string, notes: string): Promise<Order> => {
    const response = await apiClient.patch<ApiResponse<Order>>(`/orders/${id}/notes`, { notes })
    return response.data.data
  },

  /** Folds another still-open, unpaid order's items into this one; the source order is cancelled. */
  merge: async (id: string, sourceOrderId: string): Promise<Order> => {
    const response = await apiClient.post<ApiResponse<Order>>(`/orders/${id}/merge`, { sourceOrderId })
    return response.data.data
  },

  /** Reclassifies an order (e.g. dine-in -> takeaway). tableId is required when switching to an order type that requiresTable. */
  setSource: async (id: string, source: Order['source'], tableId?: string): Promise<Order> => {
    const response = await apiClient.patch<ApiResponse<Order>>(`/orders/${id}/source`, { source, tableId })
    return response.data.data
  },

  /**
   * Moves specific items (or a partial quantity of a line — the rest stays behind, split into a
   * new item on the destination) off this order onto another one — an existing open order
   * (`destinationOrderId`), or a fresh order (defaults to this order's own table/type if
   * `tableId`/`source` aren't given). Returns the destination order.
   */
  moveItems: async (
    id: string,
    data: {
      items: Array<{ itemId: string; quantity?: number }>
      destinationOrderId?: string
      tableId?: string
      source?: Order['source']
    },
  ): Promise<Order> => {
    const response = await apiClient.post<ApiResponse<Order>>(`/orders/${id}/move-items`, data)
    return response.data.data
  },

  /** Voids the order with a required reason. A cashier must pass a supervisor's/manager's PIN as `approverPin`. */
  cancel: async (id: string, reason: string, approverPin?: string): Promise<{ message: string }> => {
    const response = await apiClient.post<ApiResponse<{ message: string }>>(`/orders/${id}/cancel`, {
      reason,
      ...(approverPin && { approverPin }),
    })
    return response.data.data
  },

  /** The waiter who punched the order in takes it back, no PIN, inside the org's undo window. */
  undo: async (id: string): Promise<{ message: string }> => {
    const response = await apiClient.post<ApiResponse<{ message: string }>>(`/orders/${id}/undo`)
    return response.data.data
  },

  /** Marks an order ready for payment without collecting it — for roles that can't accept payment (e.g. waiters). */
  markAwaitingPayment: async (id: string): Promise<Order> => {
    const response = await apiClient.post<ApiResponse<Order>>(`/orders/${id}/mark-awaiting-payment`)
    return response.data.data
  },

  /**
   * Applies (value > 0) or clears (value 0) a pre-tax discount. `TARGET_TOTAL` takes the final amount the
   * guest should pay (VAT, service charge and delivery included) and saves the matching fixed discount. Requires a reason for audit, and a
   * supervisor's/manager's `approverPin` when a cashier applies it.
   */
  applyDiscount: async (
    id: string,
    data: { discountType: 'PERCENTAGE' | 'FIXED' | 'TARGET_TOTAL'; value: number; reason: string; approverPin?: string },
  ): Promise<Order> => {
    const response = await apiClient.patch<ApiResponse<Order>>(`/orders/${id}/discount`, data)
    return response.data.data
  },

  /**
   * Corrects an order that was paid from the wrong customer's wallet: reverses the erroneous
   * charge, re-attributes the order, and charges the right customer instead — all atomically.
   * Requires a reason for audit.
   */
  reassignPayment: async (id: string, data: { toCustomerId: string; reason: string; approverPin?: string }): Promise<Order> => {
    const clientRequestId = crypto.randomUUID()
    const response = await apiClient.post<ApiResponse<Order>>(`/orders/${id}/reassign-payment`, {
      ...data,
      clientRequestId,
    })
    return response.data.data
  },

  /** Paid orders a given order could be a second entry of, or why it can't be voided as one. */
  duplicateCandidates: async (id: string): Promise<DuplicateCandidates> => {
    const response = await apiClient.get<ApiResponse<DuplicateCandidates>>(`/orders/${id}/duplicate-candidates`)
    return response.data.data
  },

  /** Voids a paid order that was entered twice. Owner and Admin only. */
  voidDuplicate: async (id: string, data: { originalOrderId: string; reason: string }): Promise<void> => {
    await apiClient.post(`/orders/${id}/void-duplicate`, data)
  },

  /**
   * Moves some items of a paid wallet order onto a new paid order for another customer: the
   * first customer is refunded their value and the second charged it. Manager and up.
   */
  moveItemsToCustomer: async (
    id: string,
    data: { items: { itemId: string; quantity?: number }[]; toCustomerId: string; reason: string; approverPin?: string },
  ): Promise<Order> => {
    const clientRequestId = crypto.randomUUID()
    const response = await apiClient.post<ApiResponse<Order>>(`/orders/${id}/move-to-customer`, { ...data, clientRequestId })
    return response.data.data
  },

  /** What a return receipt shows. */
  getReturnReceiptData: async (id: string, returnId: string): Promise<ReturnReceiptData> => {
    const response = await apiClient.get<ApiResponse<ReturnReceiptData>>(`/orders/${id}/returns/${returnId}/receipt-data`)
    return response.data.data
  },

  /** Sends a return receipt to the bill printer(s). `queued: false` means print it in the browser. */
  printReturnReceipt: async (id: string, returnId: string): Promise<BillPrintResult> => {
    const response = await apiClient.post<ApiResponse<BillPrintResult>>(`/orders/${id}/returns/${returnId}/print`, undefined, {
      timeout: BILL_PRINT_TIMEOUT_MS,
    })
    return response.data.data
  },

  /** Returns already made on a paid retail sale, newest first. */
  listReturns: async (id: string): Promise<SaleReturn[]> => {
    const response = await apiClient.get<ApiResponse<SaleReturn[]>>(`/orders/${id}/returns`)
    return response.data.data
  },

  /**
   * Takes goods back on a paid retail sale. refundMethod is a payment method name (e.g. CASH) or
   * WALLET for store credit. A cashier must include a supervisor's or manager's PIN.
   */
  returnItems: async (
    id: string,
    data: {
      items: { itemId: string; quantity: number; restock: boolean }[]
      reason: string
      refundMethod: string
      approverPin?: string
    },
  ): Promise<{ id: string; refundAmount: number; refundMethod: string }> => {
    const clientRequestId = crypto.randomUUID()
    const response = await apiClient.post<ApiResponse<{ id: string; refundAmount: number; refundMethod: string }>>(
      `/orders/${id}/returns`,
      { ...data, clientRequestId },
    )
    return response.data.data
  },

  /** Throws unless the PIN belongs to a supervisor or manager. */
  verifyApprover: async (approverPin: string): Promise<void> => {
    await apiClient.post('/orders/verify-approver', { approverPin })
  },

  /**
   * Closes an order against an immediate (non-PAYSTACK) payment method — those queue offline the
   * same way addItems does. PAYSTACK never queues (it needs a live checkout redirect); calling it
   * against a `local:` id or while offline throws immediately with a clear message rather than
   * silently failing later.
   */
  close: async (id: string, data: CloseOrderData): Promise<Order | QueuedResult> => {
    if (data.paymentMethod === 'PAYSTACK') {
      if (id.startsWith(LOCAL_ORDER_PREFIX)) {
        throw new Error('This order hasn’t synced yet — Paystack checkout needs a connection first');
      }
      const response = await apiClient.post<ApiResponse<Order>>(`/orders/${id}/close`, data)
      return response.data.data
    }

    // A queued payment is stored on the device, and a supervisor's PIN must never be.
    const offlineWithPin = () => new Error('A sale that needs approval can’t be taken offline')

    if (id.startsWith(LOCAL_ORDER_PREFIX) || !navigator.onLine) {
      if (data.approverPin) throw offlineWithPin()
      await enqueueCloseOrder(id, data)
      return { __offlinePending: true }
    }
    const clientRequestId = crypto.randomUUID()
    try {
      const response = await apiClient.post<ApiResponse<Order>>(`/orders/${id}/close`, { ...data, clientRequestId })
      return response.data.data
    } catch (err: unknown) {
      if (isNoResponseError(err)) {
        if (data.approverPin) throw offlineWithPin()
        await enqueueCloseOrder(id, data, clientRequestId)
        return { __offlinePending: true }
      }
      throw err
    }
  },

  paystackCheckout: async (
    id: string,
    data: CloseOrderData,
  ): Promise<{ paymentUrl: string; reference: string; accessCode?: string }> => {
    const response = await apiClient.post<ApiResponse<{ paymentUrl: string; reference: string; accessCode?: string }>>(
      `/orders/${id}/paystack-checkout`,
      data,
    )
    return response.data.data
  },

  receiptUrl: (id: string): string => {
    const base = apiClient.defaults.baseURL || ''
    return `${base}/orders/${id}/receipt`
  },

  downloadReceipt: async (id: string): Promise<Blob> => {
    const response = await apiClient.get(`/orders/${id}/receipt`, { responseType: 'blob' })
    return response.data
  },

  /** Emails the paid order's receipt (PDF attached) to the given address. */
  emailReceipt: async (id: string, email: string): Promise<void> => {
    await apiClient.post(`/orders/${id}/receipt/email`, { email })
  },

  /** Same data the PDF receipt is built from, as JSON — used to render the print-only bill/receipt. */
  getReceiptData: async (id: string): Promise<ReceiptData> => {
    const response = await apiClient.get<ApiResponse<ReceiptData>>(`/orders/${id}/receipt-data`)
    return response.data.data
  },

  /**
   * Sends the order's bill to the printer(s) set to print bills, through the print agent.
   * `queued: false` means nothing was sent (no such printer, or the agent is offline) and the
   * caller should print through the browser instead.
   */
  printBill: async (id: string): Promise<BillPrintResult> => {
    const response = await apiClient.post<ApiResponse<BillPrintResult>>(`/orders/${id}/print-bill`, undefined, {
      timeout: BILL_PRINT_TIMEOUT_MS,
    })
    return response.data.data
  },

  /** The same, for a bill shown before the order has been placed. */
  printBillPreview: async (data: BillPreviewData): Promise<BillPrintResult> => {
    const response = await apiClient.post<ApiResponse<BillPrintResult>>('/orders/print-bill-preview', data, {
      timeout: BILL_PRINT_TIMEOUT_MS,
    })
    return response.data.data
  },
}

// Short on purpose: when this request is slow or fails, the bill prints through the browser
// instead, and a guest shouldn't wait long for that to start.
const BILL_PRINT_TIMEOUT_MS = 5000

export interface BillPrintResult {
  queued: boolean
  /** Bill printers exist but the on-site print agent isn't connected right now. */
  agentOffline?: boolean
  /** Names of the printers the bill went to (or would have gone to, when the agent is offline). */
  printers: string[]
  jobIds: string[]
}

export interface BillPreviewData {
  source: string
  tableName?: string
  customerName?: string
  customerPhone?: string
  waiterName?: string
  items: Array<{ name: string; quantity: number; unitPrice: number; usdUnitPrice?: number; notes?: string }>
  subtotal: number
  total: number
  /** A tax or service charge is printed only when its amount is sent. */
  vatRate?: number
  vatAmount?: number
  entertainmentTaxRate?: number
  entertainmentTaxAmount?: number
  serviceChargeRate?: number
  serviceChargeAmount?: number
  deliveryFee?: number
  deliveryAreaName?: string
}

export interface ReceiptData {
  receiptNumber: string
  createdAt: string
  closedAt: string | null
  source: string
  table: { name: string } | null
  customer: { name: string; phone: string | null } | null
  /** Set for a loyalty member: spend to the next reward and rewards they can use now */
  loyalty?: { toNextReward: number | null; rewardsAvailable: number } | null
  waiter: { firstName: string; lastName: string } | null
  items: Array<{ name: string; quantity: number; unitPrice: number; amount: number; usdUnitPrice?: number | null; notes?: string | null }>
  subtotal: number
  taxAmount: number
  total: number
  amountPaid: number
  discountType: 'PERCENTAGE' | 'FIXED'
  discountPercent: number
  discountAmount: number
  vatApplied: boolean
  vatRate: number
  vatAmount: number
  entertainmentTaxApplied: boolean
  entertainmentTaxRate: number
  entertainmentTaxAmount: number
  serviceChargeApplied: boolean
  serviceChargeRate: number
  serviceChargeAmount: number
  payments: Array<{ amount: number; paymentMethod: string; paymentDate: string }>
  organization: {
    name: string
    email?: string | null
    phone?: string | null
    address?: string | null
    currency: string
    receiptBankName?: string | null
    receiptBankAccountNumber?: string | null
    receiptBankAccountName?: string | null
    receiptFooterMessage?: string | null
  }
  deliveryFee?: number
  deliveryAreaName?: string | null
}

export { flushOfflineQueue }
