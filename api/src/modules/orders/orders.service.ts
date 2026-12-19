import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { Prisma, OrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { InventoryService } from '../inventory/inventory.service';
import { WalletService } from '../wallet/wallet.service';
import { SheetSyncService } from '../sheet-sync';
import { linkHandPaymentToWaitingTransfer } from '../moniepoint/hand-payment-link';
import { PrintingService } from '../printers';
import { OrderTypesService } from '../order-types';
import { PaymentTypesService } from '../payment-types';
import {
  CreateOrderDto,
  AddOrderItemsDto,
  UpdateOrderItemStatusDto,
  UpdateOrderItemDto,
  UpdateOrderItemAssigneeDto,
  UpdateOrderCustomerDto,
  UpdateOrderWaiterDto,
  UpdateOrderNotesDto,
  UpdateOrderSourceDto,
  CloseOrderDto,
  OrderFilterDto,
  MoveOrderItemsDto,
  ApplyDiscountDto,
  ReassignOrderPaymentDto,
  PrintBillPreviewDto,
  MoveItemsToCustomerDto,
} from './dto';
import { SetOrderDeliveryDto } from './dto/set-order-delivery.dto';
import { computeOrderCharges, discountForTargetTotal, splitPaidOrderCharges } from './order-charges';
import { creditOrderSpendSafe, reverseOrderSpend } from '../loyalty/loyalty.earn';
import { loyaltyReceipt } from '../loyalty/loyalty.receipt';
import { discountReasonWith, memberDiscountFor, stripMemberLabel } from '../loyalty/loyalty.discount';
import { paginate, runIdempotent, findIdempotentResult, resolvePayment, hasPermission, APPROVER_PIN_ROLES, businessDateFor, SHIFT_HOURS_SELECT, shiftHoursOf } from '../../common';

// How far back a manager can move items from a paid wallet order to another customer.
export const MOVE_TO_CUSTOMER_WINDOW_DAYS = 30;

const OPEN_STATUSES: OrderStatus[] = [OrderStatus.OPEN, OrderStatus.IN_KITCHEN, OrderStatus.READY];
// CLOSED_UNPAID means "a waiter marked this ready for payment, a cashier hasn't taken it yet" —
// still voidable, and still eligible to be closed out with an actual payment.
const VOIDABLE_STATUSES: OrderStatus[] = [...OPEN_STATUSES, OrderStatus.CLOSED_UNPAID];
const PAYABLE_STATUSES: OrderStatus[] = [...OPEN_STATUSES, OrderStatus.CLOSED_UNPAID];
// How long after an auto-reconciled (POS / transfer) close a waiter can name the guest with no
// reason or supervisor. Keep in step with AUTO_CLOSE_ATTACH_WINDOW_MS in the client.
export const AUTO_CLOSE_ATTACH_WINDOW_MS = 5 * 60 * 1000;

function toNumber(val: Prisma.Decimal | number): number {
  return typeof val === 'number' ? val : Number(val);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// "30/08/2026" — matches the org's spreadsheet export format.
function formatSheetDate(date: Date): string {
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
}

// "Aug 2026"
function formatSheetMonth(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function formatSheetTime(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

// v1: string-match the item's first menu category against "bar" — everything else is Kitchen.
// Revisit with an explicit MenuCategory.prepStation field if categories start overlapping.
function resolveSalesArea1(categoryName: string | undefined): string {
  return categoryName?.toLowerCase().includes('bar') ? 'Bar' : 'Kitchen';
}

// What the order mutations return, and so what a saved idempotent result holds.
type OrderWithDetails = Prisma.OrderGetPayload<{ include: OrdersService['orderInclude'] }>;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private prisma: PrismaService,
    private inventoryService: InventoryService,
    private walletService: WalletService,
    private sheetSync: SheetSyncService,
    private printingService: PrintingService,
    private orderTypesService: OrderTypesService,
    private paymentTypesService: PaymentTypesService,
    @Optional() private analytics?: AnalyticsService,
  ) {}

  // Fires kitchen/bar dockets for newly created order items. Run after the DB transaction
  // commits (never inside it — this does real network I/O) and never awaited by the caller —
  // a printer being offline must not slow down or fail the waiter's "place order" request.
  private dispatchPrintDockets(
    organizationId: string,
    order: {
      id: string;
      source: string;
      table?: { name: string } | null;
      waiter?: { firstName: string; lastName: string } | null;
      createdBy?: { firstName: string; lastName: string } | null;
      deliveryAreaName?: string | null;
    },
    items: Array<{
      id: string;
      menuItemId: string | null;
      itemName: string;
      quantity: Prisma.Decimal | number;
      notes: string | null;
    }>,
  ): void {
    if (items.length === 0) return;

    this.printingService
      .dispatchDocketsForNewItems(
        organizationId,
        {
          id: order.id,
          tableName: order.table?.name ?? null,
          // Falls back to whoever placed the order when no waiter was assigned.
          waiterName: order.waiter
            ? `${order.waiter.firstName} ${order.waiter.lastName}`
            : order.createdBy
              ? `${order.createdBy.firstName} ${order.createdBy.lastName}`
              : null,
          source: order.source,
          // So whoever packs it knows it is going out, and where. Printers take plain ASCII.
          heading: order.deliveryAreaName ? `DELIVERY - ${order.deliveryAreaName.replace(/[^\x20-\x7e]/g, '?')}` : undefined,
        },
        items.map((i) => ({
          id: i.id,
          menuItemId: i.menuItemId,
          itemName: i.itemName,
          quantity: toNumber(i.quantity),
          notes: i.notes,
        })),
      )
      .catch((err) => {
        this.logger.warn(
          `Print dispatch failed for order ${order.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  // Same fire-and-forget contract as dispatchPrintDockets — run after the transaction commits,
  // never awaited, so a printer outage can't slow down or fail the "cancel order" request.
  private dispatchCancellationDocket(
    organizationId: string,
    order: {
      id: string;
      source: string;
      table?: { name: string } | null;
      waiter?: { firstName: string; lastName: string } | null;
      createdBy?: { firstName: string; lastName: string } | null;
    },
    items: Array<{
      id: string;
      menuItemId: string | null;
      itemName: string;
      quantity: Prisma.Decimal | number;
      notes: string | null;
    }>,
  ): void {
    if (items.length === 0) return;

    this.printingService
      .dispatchDocketsForCancellation(
        organizationId,
        {
          id: order.id,
          tableName: order.table?.name ?? null,
          // Falls back to whoever placed the order when no waiter was assigned.
          waiterName: order.waiter
            ? `${order.waiter.firstName} ${order.waiter.lastName}`
            : order.createdBy
              ? `${order.createdBy.firstName} ${order.createdBy.lastName}`
              : null,
          source: order.source,
        },
        items.map((i) => ({
          id: i.id,
          menuItemId: i.menuItemId,
          itemName: i.itemName,
          quantity: toNumber(i.quantity),
          notes: i.notes,
        })),
      )
      .catch((err) => {
        this.logger.warn(
          `Cancellation print dispatch failed for order ${order.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  private readonly orderInclude = {
    table: { select: { id: true, name: true, section: true } },
    customer: { select: { id: true, name: true, phone: true, email: true, isMember: true, autoAddedAt: true } },
    waiter: { select: { id: true, firstName: true, lastName: true, phone: true } },
    createdBy: { select: { id: true, firstName: true, lastName: true } },
    cancelledBy: { select: { id: true, firstName: true, lastName: true } },
    items: {
      // `id` breaks ties: items on the same order are created together in one nested `create`,
      // so they share an identical `createdAt` — sorting on that alone left Postgres free to
      // return them in either order on different query executions (the "swap" on every refetch).
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] as Prisma.OrderItemOrderByWithRelationInput[],
      include: {
        menuItem: {
          select: {
            id: true,
            name: true,
            durationMinutes: true,
            categories: { include: { category: { select: { name: true, kind: true } } } },
          },
        },
        assignedTo: { select: { id: true, firstName: true, lastName: true } },
      },
    },
    payments: {
      include: { walletTransactions: { select: { approvedBy: { select: { firstName: true, lastName: true } } } } },
    },
  } as const;

  // For list views (table floor board, the plain orders browse list, the merge/move order
  // picker) that only render a handful of scalar/relation-name fields per order but were paying
  // for the full items/menuItem/categories/payments graph above, fetched and discarded, on every
  // poll or click. `_count.items` covers "N items" labels without loading the items themselves.
  private readonly orderSummarySelect = {
    id: true,
    tableId: true,
    status: true,
    total: true,
    amountPaid: true,
    source: true,
    createdAt: true,
    table: { select: { id: true, name: true, section: true } },
    customer: { select: { id: true, name: true, phone: true, isMember: true } },
    waiter: { select: { id: true, firstName: true, lastName: true } },
    createdBy: { select: { id: true, firstName: true, lastName: true } },
    _count: { select: { items: true } },
  } as const;

  async findAll(organizationId: string, filter: OrderFilterDto) {
    const { page = 1, limit = 20, status, statuses, tableId, customerId, waiterId, summary, search } = filter;
    const skip = (page - 1) * limit;
    // Strip a leading "#" — the short order code shown in the UI (e.g. "#A3F9B2C1") is just the
    // id's first 8 characters, so a copy-pasted code with its "#" would otherwise never match.
    const searchTerm = search?.trim().replace(/^#/, '');
    const where = {
      organizationId,
      ...(statuses && statuses.length > 0 ? { status: { in: statuses } } : status && { status }),
      ...(tableId && { tableId }),
      ...(customerId && { customerId }),
      ...(waiterId && { waiterId }),
      ...(searchTerm && {
        OR: [
          { id: { contains: searchTerm, mode: 'insensitive' as const } },
          { customer: { name: { contains: searchTerm, mode: 'insensitive' as const } } },
          // "Staff" in the UI shows the waiter when assigned, else whoever created the order — so
          // search must match both, not just the waiter, to find what's actually displayed.
          { waiter: { firstName: { contains: searchTerm, mode: 'insensitive' as const } } },
          { waiter: { lastName: { contains: searchTerm, mode: 'insensitive' as const } } },
          { createdBy: { firstName: { contains: searchTerm, mode: 'insensitive' as const } } },
          { createdBy: { lastName: { contains: searchTerm, mode: 'insensitive' as const } } },
        ],
      }),
    };

    if (summary) {
      const [orders, total] = await Promise.all([
        this.prisma.order.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' }, select: this.orderSummarySelect }),
        this.prisma.order.count({ where }),
      ]);
      return paginate(orders, total, page, limit);
    }

    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' }, include: this.orderInclude }),
      this.prisma.order.count({ where }),
    ]);
    return paginate(orders, total, page, limit);
  }

  async findOne(organizationId: string, id: string) {
    // The items -> menuItem -> categories -> category chain is a strict dependency chain, so
    // Prisma's default "query" strategy runs it as sequential round trips. `join` compiles the
    // whole include tree into one SQL query instead.
    const order = await this.prisma.order.findFirst({
      where: { id, organizationId },
      include: this.orderInclude,
      relationLoadStrategy: 'join',
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  private async priceItems(
    organizationId: string,
    items: Array<{ menuItemId?: string; inventoryItemId?: string; quantity: number; notes?: string }>,
  ) {
    for (const item of items) {
      if (!!item.menuItemId === !!item.inventoryItemId) {
        throw new BadRequestException('Each order item must set exactly one of menuItemId or inventoryItemId');
      }
    }

    const menuItemIds = [...new Set(items.map((i) => i.menuItemId).filter((id): id is string => !!id))];
    const inventoryItemIds = [...new Set(items.map((i) => i.inventoryItemId).filter((id): id is string => !!id))];

    const [menuItems, inventoryItems] = await Promise.all([
      menuItemIds.length > 0
        ? this.prisma.menuItem.findMany({ where: { id: { in: menuItemIds }, organizationId } })
        : Promise.resolve([]),
      // Retail sale of a catalog item directly, by barcode lookup or manual pick — not a
      // MenuItem/recipe sale, see OrderItem.inventoryItemId.
      inventoryItemIds.length > 0
        ? this.prisma.inventoryItem.findMany({ where: { id: { in: inventoryItemIds }, organizationId, isActive: true } })
        : Promise.resolve([]),
    ]);

    const menuItemById = new Map(menuItems.map((m) => [m.id, m]));
    const inventoryItemById = new Map(inventoryItems.map((i) => [i.id, i]));

    return items.map((item) => {
      if (item.menuItemId) {
        const menuItem = menuItemById.get(item.menuItemId);
        if (!menuItem) {
          throw new NotFoundException(`Menu item ${item.menuItemId} not found`);
        }
        if (!menuItem.isAvailable) {
          throw new BadRequestException(`"${menuItem.name}" is currently unavailable`);
        }
        const unitPrice = toNumber(menuItem.price);
        return {
          menuItemId: menuItem.id,
          itemName: menuItem.name,
          quantity: item.quantity,
          unitPrice,
          amount: Math.round(unitPrice * item.quantity * 100) / 100,
          notes: item.notes,
        };
      }

      const inventoryItem = inventoryItemById.get(item.inventoryItemId!);
      if (!inventoryItem) {
        throw new NotFoundException(`Catalog item ${item.inventoryItemId} not found`);
      }
      if (inventoryItem.sellPrice == null) {
        throw new BadRequestException(`"${inventoryItem.name}" is not set up for direct sale (no sell price)`);
      }
      const unitPrice = toNumber(inventoryItem.sellPrice);
      return {
        inventoryItemId: inventoryItem.id,
        itemName: inventoryItem.name,
        quantity: item.quantity,
        unitPrice,
        amount: Math.round(unitPrice * item.quantity * 100) / 100,
        notes: item.notes,
      };
    });
  }

  async create(organizationId: string, userId: string, dto: CreateOrderDto) {
    const replay = await findIdempotentResult<OrderWithDetails>(this.prisma, organizationId, 'ORDER_CREATE', dto.clientRequestId);
    if (replay) return replay;

    // No explicit type given (e.g. tapping a table on the floor plan) — resolve this org's actual
    // table-requiring type rather than assuming it's still literally named "Dine In".
    const source = dto.source ?? (await this.orderTypesService.getDefaultTableType(organizationId)).name;
    const sourceRequiresTable = await this.orderTypesService.requiresTable(organizationId, source);

    if (sourceRequiresTable && !dto.tableId) {
      throw new BadRequestException(`tableId is required for ${source} orders`);
    }

    // None of these depend on each other's results — only on organizationId and their own dto
    // field — so they run as one round trip instead of up to five sequential ones.
    const [table, customer, waiter, pricedItems, organization, area] = await Promise.all([
      dto.tableId
        ? this.prisma.restaurantTable.findFirst({ where: { id: dto.tableId, organizationId, isActive: true } })
        : Promise.resolve(null),
      dto.customerId
        ? this.prisma.customer.findFirst({ where: { id: dto.customerId, organizationId } })
        : Promise.resolve(null),
      dto.waiterId
        ? // Matches usersApi.directory(['WAITER', 'CASHIER']) on the client — the "Assign a
          // waiter" picker deliberately also offers cashiers (e.g. one ringing up a walk-in
          // order), so validation here must accept the same set or a legitimately-picked
          // cashier 404s at submit.
          this.prisma.user.findFirst({
            where: { id: dto.waiterId, organizationId, isActive: true, roles: { hasSome: ['WAITER', 'CASHIER'] } },
          })
        : Promise.resolve(null),
      this.priceItems(organizationId, dto.items),
      this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } }),
      dto.deliveryAreaId ? this.findDeliveryArea(organizationId, dto.deliveryAreaId) : Promise.resolve(null),
    ]);

    if (dto.tableId && !table) throw new NotFoundException('Table not found');
    if (dto.customerId && !customer) throw new NotFoundException('Customer not found');
    if (dto.waiterId && !waiter) throw new NotFoundException('Waiter not found');

    const subtotal = pricedItems.reduce((sum, i) => sum + i.amount, 0);

    // Each charge type only applies at all if the org has it enabled; when enabled, it defaults
    // to "on" for a new order (matching the old always-on behavior) unless explicitly toggled off.
    const applyVat = organization.vatEnabled && (dto.applyVat ?? true);
    const applyEntertainmentTax = organization.entertainmentTaxEnabled && (dto.applyEntertainmentTax ?? true);
    const applyServiceCharge = organization.serviceChargeEnabled && (dto.applyServiceCharge ?? true);
    const { vatAmount, entertainmentTaxAmount, serviceChargeAmount, taxAmount } = computeOrderCharges(
      subtotal,
      organization,
      applyVat,
      applyEntertainmentTax,
      applyServiceCharge,
    );
    // Delivery is not food: no tax or service charge on it.
    const deliveryFee = area ? toNumber(area.price) : 0;
    const total = subtotal + taxAmount + serviceChargeAmount + deliveryFee;

    let isFreshExecution = false;
    const created = await runIdempotent(this.prisma, organizationId, 'ORDER_CREATE', dto.clientRequestId, async (tx) => {
      isFreshExecution = true;
      const order = await tx.order.create({
        data: {
          organizationId,
          tableId: dto.tableId,
          customerId: dto.customerId,
          waiterId: dto.waiterId,
          createdById: userId,
          source,
          subtotal,
          taxAmount,
          vatApplied: applyVat,
          entertainmentTaxApplied: applyEntertainmentTax,
          serviceChargeApplied: applyServiceCharge,
          vatAmount,
          entertainmentTaxAmount,
          serviceChargeAmount,
          deliveryFee,
          deliveryAreaName: area?.name,
          total,
          notes: dto.notes,
        },
      });

      // A nested `items: { create: [...] }` on the order above would issue one INSERT per item;
      // createMany batches them into a single round trip. Independent of the table update below,
      // so both run together.
      await Promise.all([
        tx.orderItem.createMany({ data: pricedItems.map((i) => ({ ...i, orderId: order.id, addedById: userId })) }),
        dto.tableId
          ? tx.restaurantTable.update({ where: { id: dto.tableId }, data: { status: 'OCCUPIED' } })
          : Promise.resolve(null),
      ]);

      return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: this.orderInclude });
    });

    if (isFreshExecution && area) {
      this.analytics?.capture(organizationId, 'order_delivery_changed', {
        action: 'added_to_new_order',
        delivery_area: area.name,
        delivery_fee: deliveryFee,
        order_type: source,
      });
    }

    // Skipped on an idempotent replay (isFreshExecution stays false) — a retried
    // "place order" request must not print the same docket twice.
    if (isFreshExecution) {
      this.dispatchPrintDockets(organizationId, created, created.items);
      void this.analytics?.milestone(organizationId, 'first_order_created', async () => {
        return (await this.prisma.order.count({ where: { organizationId } })) === 1;
      });
    }

    return created;
  }

  async addItems(organizationId: string, id: string, dto: AddOrderItemsDto, userId?: string) {
    const replay = await findIdempotentResult<OrderWithDetails>(this.prisma, organizationId, 'ORDER_ADD_ITEMS', dto.clientRequestId);
    if (replay) return replay;

    const order = await this.prisma.order.findFirst({ where: { id, organizationId } });
    if (!order) throw new NotFoundException('Order not found');
    // CLOSED_UNPAID (marked "awaiting payment") is still addable — e.g. a guest orders dessert
    // while waiting to settle up. Reverting it to OPEN below is what actually matters: it pulls
    // the order back out of the cashier's "ready to collect" queue until the kitchen genuinely
    // finishes the new items, so no one takes payment on food that isn't out yet.
    if (!VOIDABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException(`Cannot add items to a ${order.status.toLowerCase()} order`);
    }
    const reopening = order.status === OrderStatus.CLOSED_UNPAID;
    if (toNumber(order.discountAmount) > 0) {
      throw new BadRequestException('This order has a discount applied — clear it before adding items');
    }

    const pricedItems = await this.priceItems(organizationId, dto.items);
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
    });

    let isFreshExecution = false;
    let newItemIds: string[] = [];
    const updated = await runIdempotent(this.prisma, organizationId, 'ORDER_ADD_ITEMS', dto.clientRequestId, async (tx) => {
      isFreshExecution = true;
      // Created individually (not createMany) so we get each new item's id back — needed to
      // pick out just the newly added items below for print dispatch, without reprinting the
      // rest of the order's existing items.
      const createdItems = await Promise.all(
        pricedItems.map((i) => tx.orderItem.create({ data: { ...i, orderId: id, addedById: userId } })),
      );
      newItemIds = createdItems.map((i) => i.id);

      // Which charges apply was already decided at order creation — adding items recalculates
      // the amounts against the org's current rates, but never silently turns a charge on/off
      // mid-order. Recomputed fresh (see recomputeOrderTotals) now that the new items are in.
      const totals = await this.recomputeOrderTotals(
        tx,
        id,
        organization,
        order.vatApplied,
        order.entertainmentTaxApplied,
        order.serviceChargeApplied,
      );

      return tx.order.update({
        where: { id },
        data: {
          ...totals,
          itemsModifiedAt: new Date(),
          ...(reopening && { status: OrderStatus.OPEN, closedAt: null }),
        },
        include: this.orderInclude,
      });
    });

    if (isFreshExecution) {
      const newItems = updated.items.filter((i) => newItemIds.includes(i.id));
      this.dispatchPrintDockets(organizationId, updated, newItems);
    }

    return updated;
  }

  /**
   * Recomputes subtotal/tax/total strictly from a fresh, transaction-scoped SUM of the order's
   * current order_items — never from a subtotal value read before the transaction opened.
   *
   * Every caller here previously computed the new subtotal in JS from an order snapshot fetched
   * *before* its transaction started, then wrote that value unconditionally inside the
   * transaction. That's a race: if two operations mutate the same order's items around the same
   * time (e.g. a split via moveItems and a line edit via updateItem landing seconds apart), the
   * order_items rows themselves end up correct (each transaction's item writes are independent
   * and unconditional), but whichever transaction *commits last* overwrites subtotal/tax/total
   * using a value computed from its own stale pre-transaction view — permanently losing the
   * other transaction's effect on the aggregate fields, with nothing to ever reconcile it. Always
   * call this *after* this transaction's own item mutations, right before writing the order.
   */
  private async recomputeOrderTotals(
    tx: Prisma.TransactionClient,
    orderId: string,
    organization: {
      taxRate: Prisma.Decimal | number;
      entertainmentTaxRate: Prisma.Decimal | number;
      serviceChargeRate: Prisma.Decimal | number;
    },
    vatApplied: boolean,
    entertainmentTaxApplied: boolean,
    serviceChargeApplied: boolean,
  ) {
    const [{ _sum }, order] = await Promise.all([
      tx.orderItem.aggregate({ where: { orderId }, _sum: { amount: true } }),
      tx.order.findUnique({ where: { id: orderId }, select: { deliveryFee: true } }),
    ]);
    const deliveryFee = toNumber(order?.deliveryFee ?? 0);
    const subtotal = toNumber(_sum.amount ?? 0);
    const { vatAmount, entertainmentTaxAmount, serviceChargeAmount, taxAmount } = computeOrderCharges(
      subtotal,
      organization,
      vatApplied,
      entertainmentTaxApplied,
      serviceChargeApplied,
    );
    return {
      subtotal,
      taxAmount,
      vatAmount,
      entertainmentTaxAmount,
      serviceChargeAmount,
      total: subtotal + taxAmount + serviceChargeAmount + deliveryFee,
    };
  }

  async updateItemStatus(
    organizationId: string,
    orderId: string,
    itemId: string,
    dto: UpdateOrderItemStatusDto,
  ) {
    // No caller uses this endpoint's response body (both the kitchen ticket page and the order
    // detail page invalidate their queries and refetch instead), so this only needs enough to
    // validate org/item ownership and compute the order-level status rollup — not the full
    // table/customer/waiter/payments/menuItem.categories graph `orderInclude` pulls in for reads.
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, organizationId },
      select: {
        id: true,
        status: true,
        items: { select: { id: true, status: true, menuItemId: true, quantity: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    const item = order.items.find((i) => i.id === itemId);
    if (!item) throw new NotFoundException('Order item not found');

    // SERVED is final. Serving is where the recipe's ingredients come off stock (see
    // shouldDeductStock below), and nothing puts them back — so letting an item step back out of
    // SERVED and be served again would deduct the same dish twice. A dish that genuinely came
    // back goes through item removal/void instead, which has its own supervisor approval.
    if (item.status === 'SERVED' && dto.status !== 'SERVED') {
      throw new BadRequestException('This item has already been served and can no longer change status');
    }

    // Roll the order-level status up from its items so front-of-house and kitchen views agree.
    // Computed against the already-fetched items (patched in memory) rather than a re-fetch.
    const items = order.items.map((i) => (i.id === itemId ? { ...i, status: dto.status } : i));
    let newOrderStatus: 'IN_KITCHEN' | 'READY' | undefined;
    if (items.every((i) => i.status === 'PASS' || i.status === 'SERVED')) {
      newOrderStatus = 'READY';
    } else if (items.some((i) => i.status === 'ON_IT' || i.status === 'PASS' || i.status === 'SERVED')) {
      newOrderStatus = 'IN_KITCHEN';
    }
    const willTransitionOrder = !!newOrderStatus && OPEN_STATUSES.includes(order.status);

    // Stamp when the item entered this status — PENDING has no field of its own (that's just
    // `createdAt`), the rest feed future prep-time reporting and let the kitchen board's timer
    // freeze once an item is actually Served instead of ticking forever.
    const transitionTimestampField: Partial<Record<UpdateOrderItemStatusDto['status'], 'onItAt' | 'passedAt' | 'servedAt'>> = {
      ON_IT: 'onItAt',
      PASS: 'passedAt',
      SERVED: 'servedAt',
    };
    const timestampField = transitionTimestampField[dto.status];

    // Only fires once, on the transition *into* SERVED (not on a resend of the same status) —
    // a recipe-bearing menu item gets its ingredients deducted here; one without a recipe is a
    // no-op (still covered by the legacy close-time deductForOrder path).
    const shouldDeductStock = dto.status === 'SERVED' && item.status !== 'SERVED' && item.menuItemId;

    // Interactive transaction (rather than the previous flat array) because recipe deduction has
    // to read-then-write onHandQuantity, not just fire unconditional updates. The three writes
    // below don't touch each other's rows or read each other's results, so they run concurrently
    // instead of one at a time — this fires on every item-status tap, the single most frequent
    // write in the app.
    await this.prisma.$transaction(async (tx) => {
      await Promise.all([
        tx.orderItem.update({
          where: { id: itemId },
          data: { status: dto.status, ...(timestampField && { [timestampField]: new Date() }) },
        }),
        willTransitionOrder
          ? tx.order.update({ where: { id: orderId }, data: { status: newOrderStatus } })
          : Promise.resolve(null),
        shouldDeductStock
          ? this.inventoryService.deductRecipeForOrderItem(
              tx,
              organizationId,
              orderId,
              item.menuItemId!,
              toNumber(item.quantity),
            )
          : Promise.resolve(null),
      ]);
    });

    return { ...order, items, status: willTransitionOrder ? newOrderStatus! : order.status };
  }

  // Who's actually making this item — set by whoever's coordinating the station, not the
  // assignee. Deliberately not restricted to a fixed role (no "chef"/"barman" role exists): any
  // active user in the org can be assigned, since which role covers kitchen vs. drinks varies.
  async updateItemAssignee(
    organizationId: string,
    orderId: string,
    itemId: string,
    dto: UpdateOrderItemAssigneeDto,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, organizationId },
      select: { id: true, items: { select: { id: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (!order.items.some((i) => i.id === itemId)) throw new NotFoundException('Order item not found');

    if (dto.assignedToId) {
      const assignee = await this.prisma.user.findFirst({
        where: { id: dto.assignedToId, organizationId, isActive: true },
      });
      if (!assignee) throw new NotFoundException('User not found');
    }

    await this.prisma.orderItem.update({
      where: { id: itemId },
      data: { assignedToId: dto.assignedToId ?? null },
    });

    return this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: this.orderInclude });
  }

  private async findDeliveryArea(organizationId: string, id: string) {
    const area = await this.prisma.deliveryArea.findFirst({ where: { id, organizationId } });
    if (!area) throw new NotFoundException('Delivery area not found');
    return area;
  }

  /**
   * Puts a delivery fee on an open, unpaid order, changes it, or (no areaId) takes it off. Making
   * the bill smaller needs the same approval as taking an item off it.
   */
  async setDelivery(organizationId: string, id: string, dto: SetOrderDeliveryDto, actor: { id: string; roles: string[] }) {
    const order = await this.prisma.order.findFirst({ where: { id, organizationId } });
    if (!order) throw new NotFoundException('Order not found');
    if (!PAYABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException(`Cannot change delivery on a ${order.status.toLowerCase()} order`);
    }
    if (toNumber(order.amountPaid) > 0) {
      throw new BadRequestException('This order already has a payment recorded — cannot change its delivery');
    }
    const area = dto.areaId ? await this.findDeliveryArea(organizationId, dto.areaId) : null;
    const before = toNumber(order.deliveryFee ?? 0);
    const after = area ? toNumber(area.price) : 0;
    if (after < before) {
      const approvedById = await this.resolveApprover(organizationId, actor, dto.approverPin);
      this.logger.log(`Delivery on order ${id}: ${before} → ${after} by ${actor.id}, approved by ${approvedById}`);
    }

    // Conditional so a payment landing in between can't have its total moved under it.
    const done = await this.prisma.order.updateMany({
      where: { id, organizationId, status: { in: PAYABLE_STATUSES }, amountPaid: 0, total: order.total },
      data: {
        deliveryFee: after,
        deliveryAreaName: area?.name ?? null,
        total: Math.round((toNumber(order.total) - before + after) * 100) / 100,
        itemsModifiedAt: new Date(),
      },
    });
    if (done.count === 0) throw new BadRequestException('This order just changed — try again');
    this.analytics?.capture(organizationId, 'order_delivery_changed', {
      action: !area ? 'removed' : before > 0 ? 'changed' : 'added',
      delivery_area: area?.name,
      delivery_fee: after,
      order_type: order.source,
    });
    const updated = await this.prisma.order.findUniqueOrThrow({ where: { id }, include: this.orderInclude });
    // Added after the order was sent: the kitchen is told, as it was when delivery was a menu item.
    if (area && area.name !== order.deliveryAreaName) {
      this.dispatchPrintDockets(organizationId, updated, [
        { id: area.id, menuItemId: null, itemName: `Delivery - ${area.name}`, quantity: 1, notes: null },
      ]);
    }
    return updated;
  }

  private async itemUndoWindowSeconds(organizationId: string): Promise<number> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { itemUndoWindowSeconds: true },
    });
    return org?.itemUndoWindowSeconds ?? 0;
  }

  /** True when `actorId` added this line themselves and it is still inside the org's undo window. */
  private withinUndoWindow(item: { addedById: string | null; createdAt: Date }, actorId: string, windowSeconds: number): boolean {
    if (windowSeconds <= 0 || !item.addedById || item.addedById !== actorId) return false;
    return Date.now() - item.createdAt.getTime() <= windowSeconds * 1000;
  }

  /**
   * Edits a line's quantity (or removes it entirely at quantity 0). Restricted to PENDING items —
   * once the kitchen's actually started on it, changing the order is a cancel/re-add conversation,
   * not a quiet quantity edit. Same no-payment-yet guard as merge/move; removing the last item
   * cancels the order rather than leaving it with zero, matching moveItems' behavior.
   */
  async updateItem(
    organizationId: string,
    orderId: string,
    itemId: string,
    dto: UpdateOrderItemDto,
    actor: { id: string; roles: string[] },
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, organizationId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (!OPEN_STATUSES.includes(order.status)) {
      throw new BadRequestException(`Cannot edit items on a ${order.status.toLowerCase()} order`);
    }
    if (toNumber(order.amountPaid) > 0) {
      throw new BadRequestException('This order already has a payment recorded — cannot edit its items');
    }
    if (toNumber(order.discountAmount) > 0) {
      throw new BadRequestException('This order has a discount applied — clear it before editing items');
    }

    const item = order.items.find((i) => i.id === itemId);
    if (!item) throw new NotFoundException('Order item not found');
    if (item.status !== 'PENDING') {
      throw new BadRequestException('Cannot edit an item once the kitchen has started on it');
    }
    if (item.loyaltyRewardId && dto.quantity > 1) {
      throw new BadRequestException('A loyalty reward item is always quantity 1');
    }
    // The item is already on a kitchen docket, so taking any of it back off is a partial void —
    // emptying an order line by line must need the same approval as voiding it outright.
    // Increases and note edits don't.
    let usedUndo = false;
    if (dto.quantity < toNumber(item.quantity)) {
      const undoWindowSeconds = await this.itemUndoWindowSeconds(organizationId);
      if (this.withinUndoWindow(item, actor.id, undoWindowSeconds)) {
        usedUndo = true;
        // A wrong-tap correction by whoever punched it in: no PIN. The cancellation docket below
        // still goes to the station, and the log line keeps it distinguishable from an approved void.
        this.logger.log(
          `Item undo on order ${orderId}: ${item.itemName} ${toNumber(item.quantity)} → ${dto.quantity} by ${actor.id} within ${undoWindowSeconds}s window`,
        );
      } else {
        const approvedById = await this.resolveApprover(organizationId, actor, dto.approverPin);
        this.logger.log(
          `Item reduction on order ${orderId}: ${item.itemName} ${toNumber(item.quantity)} → ${dto.quantity} by ${actor.id}, approved by ${approvedById}, reason: ${JSON.stringify(dto.reason?.trim() ?? '')}`,
        );
      }
    }

    // 0 removes the line entirely — its amount just doesn't get added back in below.
    const newAmount = Math.round(toNumber(item.unitPrice) * dto.quantity * 100) / 100;
    const organization = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.quantity === 0) {
        await this.restoreRewards(tx, { id: itemId });
        await tx.orderItem.delete({ where: { id: itemId } });
      } else {
        await tx.orderItem.update({
          where: { id: itemId },
          data: { quantity: dto.quantity, amount: newAmount, ...(dto.notes !== undefined && { notes: dto.notes || null }) },
        });
      }

      // Checked fresh, inside the transaction, rather than off the pre-transaction item list —
      // a concurrent add landing between the read above and this write must not get silently
      // cancelled out from under it just because *this* request thought it was removing the
      // last line.
      const remainingCount = await tx.orderItem.count({ where: { orderId } });

      if (dto.quantity === 0 && remainingCount === 0) {
        await tx.order.update({
          where: { id: orderId },
          data: { status: 'CANCELLED', ...(usedUndo && { cancelUndone: true }), notes: order.notes ? `${order.notes} — last item removed` : 'Last item removed' },
        });
      } else {
        // Recomputed fresh (see recomputeOrderTotals) rather than from the pre-transaction item
        // list — see that method's comment for why.
        const totals = await this.recomputeOrderTotals(
          tx,
          orderId,
          organization,
          order.vatApplied,
          order.entertainmentTaxApplied,
          order.serviceChargeApplied,
        );
        await tx.order.update({ where: { id: orderId }, data: { ...totals, itemsModifiedAt: new Date() } });
      }

      return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: this.orderInclude });
    });

    // The kitchen/bar already has a docket for this item from the moment the order was placed
    // (dockets print on creation, not on "On It") — so pulling any of it back out, in full or in
    // part, needs its own cancellation docket or the station just keeps making it.
    const removedQty = toNumber(item.quantity) - dto.quantity;
    if (removedQty > 0) {
      this.dispatchCancellationDocket(organizationId, updated, [
        { id: item.id, menuItemId: item.menuItemId, itemName: item.itemName, quantity: removedQty, notes: item.notes },
      ]);
    }

    return updated;
  }

  /**
   * Puts a member's earned reward on an order as a ₦0 line. The line goes through kitchen/bar
   * routing, docket printing and stock deduction like any other item; the reward is claimed with a
   * conditional update, so two devices (or a double-tap) can never redeem the same reward twice.
   */
  async redeemReward(
    organizationId: string,
    orderId: string,
    dto: { rewardId: string; menuItemId: string },
    actor: { id: string; roles: string[] },
  ) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, organizationId } });
    if (!order) throw new NotFoundException('Order not found');
    if (!OPEN_STATUSES.includes(order.status)) {
      throw new BadRequestException(`Cannot redeem a reward on a ${order.status.toLowerCase()} order`);
    }
    if (!order.customerId) {
      throw new BadRequestException({ message: 'Attach the loyalty member to the order first', code: 'REWARD_NO_CUSTOMER' });
    }

    const organization = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
    if (!organization.loyaltyEnabled) throw new BadRequestException({ message: 'Loyalty is not switched on', code: 'LOYALTY_OFF' });

    const reward = await this.prisma.loyaltyReward.findFirst({
      where: { id: dto.rewardId, organizationId },
      include: { rule: { include: { items: true } } },
    });
    if (!reward) throw new NotFoundException('Reward not found');
    if (reward.customerId !== order.customerId) {
      throw new BadRequestException({ message: 'That reward belongs to a different customer', code: 'REWARD_WRONG_CUSTOMER' });
    }
    if (reward.status !== 'AVAILABLE' || reward.expiresAt <= new Date()) {
      throw new ConflictException({ message: 'That reward is no longer available', code: 'REWARD_UNAVAILABLE' });
    }
    if (!reward.rule.items.some((i) => i.menuItemId === dto.menuItemId)) {
      throw new BadRequestException({ message: 'That item is not one this reward can be used for', code: 'REWARD_ITEM_NOT_ELIGIBLE' });
    }
    const menuItem = await this.prisma.menuItem.findFirst({ where: { id: dto.menuItemId, organizationId } });
    if (!menuItem) throw new NotFoundException('Menu item not found');
    if (!menuItem.isAvailable) throw new BadRequestException(`"${menuItem.name}" is currently unavailable`);

    if (reward.rule.maxPerOrder != null) {
      const already = await this.prisma.orderItem.count({ where: { orderId, loyaltyReward: { ruleId: reward.ruleId } } });
      if (already >= reward.rule.maxPerOrder) {
        throw new BadRequestException({
          message: `Only ${reward.rule.maxPerOrder} ${reward.rule.name} can be used on one order`,
          code: 'REWARD_LIMIT',
        });
      }
    }

    let newItemId = '';
    const updated = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.loyaltyReward.updateMany({
        where: { id: reward.id, status: 'AVAILABLE', expiresAt: { gt: now } },
        data: {
          status: 'REDEEMED',
          redeemedOrderId: orderId,
          redeemedMenuItemId: menuItem.id,
          redeemedById: actor.id,
          redeemedAt: now,
          redeemedMenuPrice: menuItem.price,
          redeemedFoodCost: reward.rule.foodCost,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException({ message: 'That reward was just used', code: 'REWARD_UNAVAILABLE' });
      }
      const item = await tx.orderItem.create({
        data: { orderId, menuItemId: menuItem.id, itemName: menuItem.name, quantity: 1, unitPrice: 0, amount: 0, loyaltyRewardId: reward.id },
      });
      newItemId = item.id;
      // ₦0, so the totals don't move — but the order did change.
      return tx.order.update({ where: { id: orderId }, data: { itemsModifiedAt: now }, include: this.orderInclude });
    });

    this.dispatchPrintDockets(organizationId, updated, updated.items.filter((i) => i.id === newItemId));
    return updated;
  }

  /** Gives rewards back (to AVAILABLE) when the line they were redeemed on is removed or its order is voided. */
  private async restoreRewards(tx: Prisma.TransactionClient, where: Prisma.OrderItemWhereInput) {
    const lines = await tx.orderItem.findMany({ where: { ...where, loyaltyRewardId: { not: null } }, select: { id: true, loyaltyRewardId: true } });
    if (lines.length === 0) return;
    const rewardIds = lines.map((l) => l.loyaltyRewardId as string);
    await tx.loyaltyReward.updateMany({
      where: { id: { in: rewardIds }, status: 'REDEEMED' },
      data: {
        status: 'AVAILABLE',
        redeemedOrderId: null,
        redeemedMenuItemId: null,
        redeemedById: null,
        redeemedAt: null,
        redeemedMenuPrice: null,
        redeemedFoodCost: null,
      },
    });
    // Free the link so the same reward can be redeemed again on another order.
    await tx.orderItem.updateMany({ where: { id: { in: lines.map((l) => l.id) } }, data: { loyaltyRewardId: null } });
  }

  async setCustomer(organizationId: string, id: string, dto: UpdateOrderCustomerDto, actor?: { id: string; roles: string[] }) {
    const order = await this.prisma.order.findFirst({ where: { id, organizationId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.MERGED) {
      throw new BadRequestException('Cannot change customer on a cancelled or merged order');
    }

    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, organizationId },
      });
      if (!customer) throw new NotFoundException('Customer not found');
    }

    // A redeemed reward belongs to one member: moving the order to someone else would hand its free
    // item to a different person.
    if ((dto.customerId ?? null) !== order.customerId && order.customerId) {
      const rewardLines = await this.prisma.orderItem.count({ where: { orderId: id, loyaltyRewardId: { not: null } } });
      if (rewardLines > 0) {
        throw new BadRequestException({
          message: 'Remove the loyalty reward items before changing the customer',
          code: 'ORDER_HAS_REWARDS',
        });
      }
    }

    // Likewise the member discount: it was worked out for this member.
    if ((dto.customerId ?? null) !== order.customerId && order.customerId && toNumber(order.memberDiscountAmount) > 0) {
      throw new BadRequestException({ message: 'Remove the member discount before changing the customer', code: 'ORDER_HAS_MEMBER_DISCOUNT' });
    }

    // Changing who a PAID order belongs to moves loyalty spend, so when loyalty is on it needs a
    // supervisor's authority, a reason, and the same business day — otherwise spend could be
    // moved between members after the fact.
    const paid = order.status === OrderStatus.CLOSED_PAID;
    const changing = (dto.customerId ?? null) !== order.customerId;
    let approvedById: string | undefined;
    let graceNote: string | undefined;
    if (paid && changing) {
      const org = await this.prisma.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { loyaltyEnabled: true, attachCustomerAfterAutoClose: true, ...SHIFT_HOURS_SELECT },
      });
      if (org.loyaltyEnabled) {
        if (!actor) throw new ForbiddenException('Approval required');
        // A Moniepoint POS or transfer closes the order the moment it lands, before the waiter
        // can attach the guest. For a short while after that, naming the guest on an order that
        // has none moves no spend between members, so it needs no reason or supervisor.
        const freshAutoClose =
          org.attachCustomerAfterAutoClose &&
          // A customer added from the transfer itself is only the payer's name, so naming the
          // real guest over them counts the same as naming one on an order with none.
          (!order.customerId || (await this.isUnconfirmedAutoCustomer(order.customerId, organizationId))) &&
          !!dto.customerId &&
          !!order.closedAt &&
          Date.now() - order.closedAt.getTime() <= AUTO_CLOSE_ATTACH_WINDOW_MS &&
          (await this.prisma.payment.count({ where: { orderId: id, organizationId, isAutoRecorded: true } })) > 0;
        if (freshAutoClose) {
          approvedById = actor.id;
          graceNote = 'Attached within minutes of an auto-reconciled payment';
        } else {
          const reason = dto.reason?.trim();
          if (!reason) throw new BadRequestException({ message: 'Give a reason for changing the customer on a paid order', code: 'REASON_REQUIRED' });
          const shift = shiftHoursOf(org);
          if (!order.closedAt || businessDateFor(order.closedAt, shift) !== businessDateFor(new Date(), shift)) {
            throw new BadRequestException({ message: 'A paid order can only be changed on the same business day', code: 'PAID_ORDER_LOCKED' });
          }
          approvedById = await this.resolveApprover(organizationId, actor, dto.approverPin);
        }
      }
    }

    const updated = await this.prisma.order.update({
      where: { id },
      data: { customerId: dto.customerId ?? null },
      include: this.orderInclude,
    });

    if (paid && changing && approvedById) {
      const note = graceNote ?? dto.reason?.trim();
      // Spend follows the order: take it off the old customer, give it to the new one (if a member).
      if (order.customerId) await reverseOrderSpend(this.prisma, id, order.customerId, { actorId: approvedById, note });
      if (dto.customerId) await creditOrderSpendSafe(this.prisma, this.logger, id, { force: true, actorId: approvedById, note });
    }
    return updated;
  }

  private async isUnconfirmedAutoCustomer(id: string, organizationId: string) {
    return (await this.prisma.customer.count({ where: { id, organizationId, autoAddedAt: { not: null }, phone: null } })) > 0;
  }

  async setWaiter(organizationId: string, id: string, dto: UpdateOrderWaiterDto) {
    const order = await this.prisma.order.findFirst({ where: { id, organizationId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.MERGED) {
      throw new BadRequestException('Cannot change waiter on a cancelled or merged order');
    }

    if (dto.waiterId) {
      // Matches usersApi.directory(['WAITER', 'CASHIER']) on the client — the "Assign a waiter"
      // picker deliberately also offers cashiers (e.g. one ringing up a walk-in order), so
      // validation here must accept the same set or a legitimately-picked cashier 404s at submit.
      const waiter = await this.prisma.user.findFirst({
        where: { id: dto.waiterId, organizationId, isActive: true, roles: { hasSome: ['WAITER', 'CASHIER'] } },
      });
      if (!waiter) throw new NotFoundException('Waiter not found');
    }

    return this.prisma.order.update({
      where: { id },
      data: { waiterId: dto.waiterId ?? null },
      include: this.orderInclude,
    });
  }

  async setNotes(organizationId: string, id: string, dto: UpdateOrderNotesDto) {
    const order = await this.prisma.order.findFirst({ where: { id, organizationId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.MERGED) {
      throw new BadRequestException('Cannot change notes on a cancelled or merged order');
    }

    return this.prisma.order.update({
      where: { id },
      data: { notes: dto.notes || null },
      include: this.orderInclude,
    });
  }

  /**
   * "Waiters keep to their own tables" (Organization.waitersOwnTablesOnly). Returns null when the
   * user isn't held to it (the setting is off, or they have ORDER_ANY_TABLE); otherwise checks they
   * own the order (its waiter, or whoever placed it when no waiter is set) and returns its table so
   * the caller can refuse a table move. A missing order passes through for the service to 404.
   */
  async assertWaiterOwnsOrder(user: { id: string; roles: string[]; organizationId: string }, orderId: string) {
    if (hasPermission(user.roles, 'ORDER_ANY_TABLE')) return null;
    const org = await this.prisma.organization.findUnique({
      where: { id: user.organizationId },
      select: { waitersOwnTablesOnly: true },
    });
    if (!org?.waitersOwnTablesOnly) return null;

    const order = await this.prisma.order.findFirst({
      where: { id: orderId, organizationId: user.organizationId },
      select: {
        tableId: true,
        waiterId: true,
        createdById: true,
        waiter: { select: { firstName: true } },
        createdBy: { select: { firstName: true } },
      },
    });
    if (!order) return null;
    const ownerId = order.waiterId ?? order.createdById;
    if (ownerId !== user.id) {
      const owner = (order.waiterId ? order.waiter : order.createdBy)?.firstName ?? 'another waiter';
      throw new ForbiddenException(`This is ${owner}'s table. Ask ${owner} or a supervisor to make changes.`);
    }
    return { tableId: order.tableId };
  }

  /** The table-move and waiter-change half of "waiters keep to their own tables". */
  static readonly TRANSFER_REFUSED = 'Moving a table or changing its waiter is for a cashier or supervisor.';

  /**
   * Refuses to put an order onto a table that already has someone else's open bill. The app's
   * table pickers only offer free tables, but a stale screen or a direct API call could otherwise
   * stack two parties' orders on one table. Checks for an active order rather than the table's
   * status, so a table left OCCUPIED with no order behind it (e.g. after a merge) can still be used.
   */
  private async assertTableHasNoOpenOrder(
    db: Pick<Prisma.TransactionClient, 'order'>,
    organizationId: string,
    tableId: string,
    tableName: string,
  ) {
    const existing = await db.order.findFirst({
      where: { organizationId, tableId, status: { in: VOIDABLE_STATUSES } },
      select: { id: true },
    });
    if (existing) {
      throw new BadRequestException(`${tableName} already has an open order. Pick a free table.`);
    }
  }

  /**
   * Reclassifies an order (e.g. a dine-in party decides to take it to go instead). Switching away
   * from a table-requiring type frees whatever table it was on — the whole point of the change is
   * that no one's sitting there anymore. Switching to a table-requiring type requires a table and
   * occupies it, same as at
   * order creation.
   */
  async setSource(organizationId: string, id: string, dto: UpdateOrderSourceDto) {
    const order = await this.prisma.order.findFirst({ where: { id, organizationId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.MERGED) {
      throw new BadRequestException('Cannot change the type of a cancelled or merged order');
    }

    const sourceRequiresTable = await this.orderTypesService.requiresTable(organizationId, dto.source);
    let tableName = 'That table';

    if (sourceRequiresTable) {
      if (!dto.tableId) {
        throw new BadRequestException(`tableId is required when switching an order to ${dto.source}`);
      }
      const table = await this.prisma.restaurantTable.findFirst({
        where: { id: dto.tableId, organizationId, isActive: true },
      });
      if (!table) throw new NotFoundException('Table not found');
      tableName = table.name;
    }

    return this.prisma.$transaction(async (tx) => {
      if (sourceRequiresTable && dto.tableId && dto.tableId !== order.tableId) {
        await this.assertTableHasNoOpenOrder(tx, organizationId, dto.tableId, tableName);
      }
      if (order.tableId && order.tableId !== dto.tableId) {
        await tx.restaurantTable.update({ where: { id: order.tableId }, data: { status: 'AVAILABLE' } });
      }
      if (sourceRequiresTable && dto.tableId) {
        await tx.restaurantTable.update({ where: { id: dto.tableId }, data: { status: 'OCCUPIED' } });
      }

      return tx.order.update({
        where: { id },
        data: {
          source: dto.source,
          tableId: sourceRequiresTable ? dto.tableId : null,
        },
        include: this.orderInclude,
      });
    });
  }

  /**
   * Folds a second open order's items into this one (e.g. one guest is covering a table they
   * weren't originally on) so the merged bill goes through the normal single-order close/split
   * flow. Deliberately narrow for v1: both orders must still be open and unpaid — an order that
   * already has a payment recorded is left alone rather than trying to reconcile two payment
   * ledgers. The source order is marked MERGED (not CANCELLED — it isn't a void, and
   * reporting/the accounting feed shouldn't count it as one), not deleted, for an audit trail; its own totals are
   * left as a historical snapshot rather than zeroed. Table occupancy is untouched — merging
   * bills says nothing about where the guests are actually sitting.
   */
  async mergeOrders(organizationId: string, destinationId: string, sourceOrderId: string) {
    if (destinationId === sourceOrderId) {
      throw new BadRequestException('Cannot merge an order into itself');
    }

    const [destination, source] = await Promise.all([
      this.prisma.order.findFirst({ where: { id: destinationId, organizationId } }),
      this.prisma.order.findFirst({ where: { id: sourceOrderId, organizationId } }),
    ]);
    if (!destination) throw new NotFoundException('Order not found');
    if (!source) throw new NotFoundException('Order to merge not found');

    if (!OPEN_STATUSES.includes(destination.status)) {
      throw new BadRequestException(`Cannot merge into a ${destination.status.toLowerCase()} order`);
    }
    if (!OPEN_STATUSES.includes(source.status)) {
      throw new BadRequestException(`Cannot merge a ${source.status.toLowerCase()} order`);
    }
    if (toNumber(destination.amountPaid) > 0) {
      throw new BadRequestException('This order already has a payment recorded — cannot merge into it');
    }
    if (toNumber(source.amountPaid) > 0) {
      throw new BadRequestException('That order already has a payment recorded — cannot merge it');
    }
    if (toNumber(destination.discountAmount) > 0 || toNumber(source.discountAmount) > 0) {
      throw new BadRequestException('An order with a discount applied cannot be merged — clear the discount first');
    }
    if (toNumber(source.deliveryFee ?? 0) > 0) {
      throw new BadRequestException('That order has a delivery fee — remove it first, then add it to this order');
    }

    const organization = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });

    return this.prisma.$transaction(async (tx) => {
      // Conditional update guards against a concurrent close/cancel/merge racing past the checks
      // above — only a source still actually open gets folded in.
      const sourceResult = await tx.order.updateMany({
        where: { id: sourceOrderId, organizationId, status: { in: OPEN_STATUSES } },
        data: {
          status: 'MERGED',
          notes: source.notes
            ? `${source.notes} — merged into order ${destinationId}`
            : `Merged into order ${destinationId}`,
        },
      });
      if (sourceResult.count === 0) {
        throw new BadRequestException('That order is no longer available to merge');
      }

      await tx.orderItem.updateMany({
        where: { orderId: sourceOrderId },
        data: { orderId: destinationId },
      });

      // Merged bill inherits the destination order's charge settings — the two should normally
      // agree (same org), this is just the tie-break if they somehow don't. Recomputed fresh
      // (see recomputeOrderTotals) now that the source's items have actually landed here.
      const totals = await this.recomputeOrderTotals(
        tx,
        destinationId,
        organization,
        destination.vatApplied,
        destination.entertainmentTaxApplied,
        destination.serviceChargeApplied,
      );
      const destResult = await tx.order.updateMany({
        where: { id: destinationId, organizationId, status: { in: OPEN_STATUSES } },
        data: totals,
      });
      if (destResult.count === 0) {
        throw new BadRequestException('This order is no longer available to merge into');
      }

      return tx.order.findUniqueOrThrow({ where: { id: destinationId }, include: this.orderInclude });
    });
  }

  /**
   * Peels specific items off this order onto a different one — an existing open order, or a
   * fresh one if `destinationOrderId` is omitted. This is what makes item-level bill splitting
   * possible without any new payment logic: once "the steak" and "the drink" are sitting on
   * separate orders, closing each one is just the ordinary single-order close/split flow. Same
   * payment/status guards as mergeOrders, applied to both ends since this is really a merge and
   * a split happening in the same transaction.
   */
  async moveItems(organizationId: string, sourceOrderId: string, dto: MoveOrderItemsDto) {
    if (dto.destinationOrderId === sourceOrderId) {
      throw new BadRequestException('Cannot move items to the same order');
    }

    // Independent of each other — only organizationId and their own dto field — so they run as
    // one round trip instead of the two-to-three sequential ones this used to be.
    const [source, destinationLookup, organization] = await Promise.all([
      this.prisma.order.findFirst({ where: { id: sourceOrderId, organizationId }, include: { items: true } }),
      dto.destinationOrderId
        ? this.prisma.order.findFirst({ where: { id: dto.destinationOrderId, organizationId } })
        : Promise.resolve(null),
      this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } }),
    ]);
    if (!source) throw new NotFoundException('Order not found');
    if (!OPEN_STATUSES.includes(source.status)) {
      throw new BadRequestException(`Cannot move items off a ${source.status.toLowerCase()} order`);
    }
    if (toNumber(source.amountPaid) > 0) {
      throw new BadRequestException('This order already has a payment recorded — cannot move items off it');
    }
    if (toNumber(source.discountAmount) > 0) {
      throw new BadRequestException('This order has a discount applied — clear it before moving items off it');
    }

    const requestedIds = dto.items.map((l) => l.itemId);
    if (new Set(requestedIds).size !== requestedIds.length) {
      throw new BadRequestException('Duplicate item in move request');
    }
    const itemsById = new Map(source.items.map((i) => [i.id, i]));

    // For each requested line, decide whether it's a full move (whole item changes orderId,
    // keeping its id/status/notes intact) or a partial split (source line's quantity/amount
    // shrinks, and a new item — same status, so nothing needs re-cooking — is created on the
    // destination for the moved units).
    const fullMoveIds: string[] = [];
    const splits: Array<{ item: (typeof source.items)[number]; moveQty: number; moveAmount: number }> = [];
    for (const line of dto.items) {
      const item = itemsById.get(line.itemId);
      if (!item) throw new NotFoundException('One or more items were not found on this order');
      const fullQty = toNumber(item.quantity);
      const moveQty = line.quantity ?? fullQty;
      if (moveQty <= 0) throw new BadRequestException(`Quantity to move for "${item.itemName}" must be greater than zero`);
      if (moveQty > fullQty + 1e-9) {
        throw new BadRequestException(`Cannot move ${moveQty} of "${item.itemName}" — only ${fullQty} available`);
      }
      if (moveQty >= fullQty - 1e-9) {
        fullMoveIds.push(item.id);
      } else {
        splits.push({ item, moveQty, moveAmount: Math.round(toNumber(item.unitPrice) * moveQty * 100) / 100 });
      }
    }

    const emptiesSource = splits.length === 0 && fullMoveIds.length === source.items.length;
    if (emptiesSource && toNumber(source.deliveryFee ?? 0) > 0) {
      throw new BadRequestException('This order has a delivery fee — remove it before moving everything off');
    }

    let destination = destinationLookup;
    if (dto.destinationOrderId && !destination) {
      throw new NotFoundException('Destination order not found');
    }
    if (destination && !OPEN_STATUSES.includes(destination.status)) {
      throw new BadRequestException(`Cannot move items onto a ${destination.status.toLowerCase()} order`);
    }
    if (destination && toNumber(destination.amountPaid) > 0) {
      throw new BadRequestException('That order already has a payment recorded — cannot move items onto it');
    }
    if (destination && toNumber(destination.discountAmount) > 0) {
      throw new BadRequestException('That order has a discount applied — clear it before moving items onto it');
    }

    // Creating a fresh destination — defaults to the same table/type as the source, since the
    // common case is splitting one table's tab into two checks, not relocating items elsewhere.
    const newOrderSource = destination ? undefined : dto.source ?? source.source;
    const newOrderTableId = destination ? undefined : dto.tableId ?? source.tableId ?? undefined;
    // Independent of each other — the table lookup doesn't depend on whether the new order's
    // type requires a table, just on newOrderTableId itself — so they run together.
    const [newSourceRequiresTable, table] = await Promise.all([
      !destination
        ? this.orderTypesService.requiresTable(organizationId, newOrderSource!)
        : Promise.resolve(false),
      !destination && newOrderTableId
        ? this.prisma.restaurantTable.findFirst({ where: { id: newOrderTableId, organizationId, isActive: true } })
        : Promise.resolve(null),
    ]);
    if (!destination && newSourceRequiresTable && !newOrderTableId) {
      throw new BadRequestException(`tableId is required for a new ${newOrderSource} order`);
    }
    if (!destination && newOrderTableId && !table) {
      throw new NotFoundException('Table not found');
    }

    // Existing destination inherits its own settings (mirrors mergeOrders); a brand-new one gets
    // the org's current defaults, same as any other new order.
    const destVatApplied = destination ? destination.vatApplied : organization.vatEnabled;
    const destEntertainmentApplied = destination ? destination.entertainmentTaxApplied : organization.entertainmentTaxEnabled;
    const destServiceChargeApplied = destination ? destination.serviceChargeApplied : organization.serviceChargeEnabled;

    return this.prisma.$transaction(async (tx) => {
      // Splitting onto the same table is the normal "two checks for one table" case; only a move
      // to a different table has to find it free.
      if (!destination && table && newOrderTableId !== source.tableId) {
        await this.assertTableHasNoOpenOrder(tx, organizationId, table.id, table.name);
      }
      if (!destination) {
        // Created with zeroed totals — item rows need a real order id to attach to, and the
        // real totals are only known once those rows actually exist (see recomputeOrderTotals
        // below, called after the item moves land).
        destination = await tx.order.create({
          data: {
            organizationId,
            tableId: newOrderTableId,
            createdById: source.createdById,
            waiterId: source.waiterId,
            customerId: source.customerId,
            source: newOrderSource!,
            vatApplied: destVatApplied,
            entertainmentTaxApplied: destEntertainmentApplied,
            serviceChargeApplied: destServiceChargeApplied,
            subtotal: 0,
            taxAmount: 0,
            vatAmount: 0,
            entertainmentTaxAmount: 0,
            serviceChargeAmount: 0,
            total: 0,
          },
        });
        if (newOrderTableId) {
          await tx.restaurantTable.update({ where: { id: newOrderTableId }, data: { status: 'OCCUPIED' } });
        }
      } else {
        // Guards against a concurrent close/cancel racing past the check above — the actual
        // totals get written further down, once the moved items are actually in place.
        const destStillOpen = await tx.order.count({
          where: { id: destination.id, organizationId, status: { in: OPEN_STATUSES } },
        });
        if (destStillOpen === 0) {
          throw new BadRequestException('Destination order is no longer available');
        }
      }

      if (fullMoveIds.length > 0) {
        await tx.orderItem.updateMany({
          where: { id: { in: fullMoveIds } },
          data: { orderId: destination.id },
        });
      }

      for (const split of splits) {
        await tx.orderItem.update({
          where: { id: split.item.id },
          data: {
            quantity: { decrement: split.moveQty },
            amount: { decrement: split.moveAmount },
          },
        });
        await tx.orderItem.create({
          data: {
            orderId: destination.id,
            menuItemId: split.item.menuItemId,
            itemName: split.item.itemName,
            quantity: split.moveQty,
            unitPrice: split.item.unitPrice,
            amount: split.moveAmount,
            notes: split.item.notes,
            status: split.item.status,
          },
        });
      }

      // Both recomputed fresh (see recomputeOrderTotals) now that the item moves have actually
      // landed — never from the pre-transaction subtotal snapshot taken before this request
      // even knew what else might be happening to these two orders concurrently.
      const destTotals = await this.recomputeOrderTotals(
        tx,
        destination.id,
        organization,
        destVatApplied,
        destEntertainmentApplied,
        destServiceChargeApplied,
      );
      await tx.order.update({ where: { id: destination.id }, data: { ...destTotals, itemsModifiedAt: new Date() } });

      const remainingCount = await tx.orderItem.count({ where: { orderId: sourceOrderId } });
      const sourceResult = await tx.order.updateMany({
        where: { id: sourceOrderId, organizationId, status: { in: OPEN_STATUSES } },
        data:
          remainingCount === 0
            ? { status: 'MERGED', notes: source.notes ? `${source.notes} — items moved to order ${destination.id}` : `Items moved to order ${destination.id}` }
            : {
                ...(await this.recomputeOrderTotals(
                  tx,
                  sourceOrderId,
                  organization,
                  source.vatApplied,
                  source.entertainmentTaxApplied,
                  source.serviceChargeApplied,
                )),
                itemsModifiedAt: new Date(),
              },
      });
      if (sourceResult.count === 0) {
        throw new BadRequestException('This order is no longer available');
      }

      return tx.order.findUniqueOrThrow({ where: { id: destination.id }, include: this.orderInclude });
    });
  }

  // Per-cashier lockout for wrong approver PINs — same in-memory MVP trade-off as AuthService's
  // pinLogin lockout (resets on deploy). Without it a cashier could brute-force the 10,000
  // possible PINs from the till to approve their own voids.
  private readonly approvalFailures = new Map<string, { count: number; lockedUntil?: number }>();
  private static readonly APPROVAL_MAX_ATTEMPTS = 5;
  private static readonly APPROVAL_LOCKOUT_MS = 5 * 60 * 1000;

  /**
   * Returns whose authority a void/discount happens under. Supervisor and above approve their
   * own; anyone below (a cashier) must supply the PIN of an active supervisor/manager/admin in
   * this org, whether home staff or a member from another org. PINs are unique per org
   * (UsersService.savePin), so a match identifies exactly one approver.
   */
  async resolveApprover(
    organizationId: string,
    actor: { id: string; roles: string[] },
    approverPin?: string,
  ): Promise<string> {
    if (hasPermission(actor.roles, 'ORDER_APPROVE')) return actor.id;

    if (!approverPin) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'APPROVAL_REQUIRED',
        message: 'A supervisor or manager needs to approve this with their PIN',
      });
    }

    const state = this.approvalFailures.get(actor.id);
    if (state?.lockedUntil && state.lockedUntil > Date.now()) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'APPROVAL_LOCKED',
        message: 'Too many wrong PINs — try again in a few minutes',
      });
    }

    const [homeStaff, members] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          organizationId,
          isActive: true,
          pinHash: { not: null },
          roles: { hasSome: APPROVER_PIN_ROLES },
          id: { not: actor.id },
        },
        select: { id: true, pinHash: true },
      }),
      // Members from another org, using the PIN and roles they hold here. Rows for a user's own
      // home org are skipped: their roles and PIN live on the User row.
      this.prisma.userOrganization.findMany({
        where: {
          organizationId,
          pinHash: { not: null },
          roles: { hasSome: APPROVER_PIN_ROLES },
          userId: { not: actor.id },
          user: { isActive: true, organizationId: { not: organizationId } },
        },
        select: { userId: true, pinHash: true },
      }),
    ]);
    const approvers = [...homeStaff, ...members.map((m) => ({ id: m.userId, pinHash: m.pinHash }))];
    for (const approver of approvers) {
      if (approver.pinHash && (await bcrypt.compare(approverPin, approver.pinHash))) {
        this.approvalFailures.delete(actor.id);
        return approver.id;
      }
    }

    const count = (state?.count ?? 0) + 1;
    this.approvalFailures.set(
      actor.id,
      count >= OrdersService.APPROVAL_MAX_ATTEMPTS
        ? { count: 0, lockedUntil: Date.now() + OrdersService.APPROVAL_LOCKOUT_MS }
        : { count },
    );
    throw new ForbiddenException({
      statusCode: 403,
      code: 'APPROVAL_PIN_INVALID',
      message: "That PIN doesn't belong to a supervisor or manager",
    });
  }

  async cancel(
    organizationId: string,
    id: string,
    actor: { id: string; roles: string[] },
    approverPin?: string,
    reason?: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id, organizationId },
      include: { onlineOrder: { select: { id: true, acceptedAt: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (!VOIDABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException(`Cannot cancel a ${order.status.toLowerCase()} order`);
    }
    const approvedById = await this.resolveApprover(organizationId, actor, approverPin);
    return this.cancelOrderRecord(organizationId, id, order, actor, approvedById, reason, false);
  }

  /**
   * Turns down a paid online order. One nobody has accepted never reached the kitchen and the money
   * goes back to the guest, so whoever handles online orders may decline it with no PIN. Once it is
   * accepted, cancelling it is an ordinary void and needs someone who may approve one.
   */
  async declineOnlineOrder(organizationId: string, id: string, actor: { id: string; roles: string[] }, reason: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, organizationId },
      include: { onlineOrder: { select: { id: true, acceptedAt: true } } },
    });
    if (!order?.onlineOrder) throw new NotFoundException('Order not found');
    if (!VOIDABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException(`Cannot cancel a ${order.status.toLowerCase()} order`);
    }
    const approver = hasPermission(actor.roles, 'ORDER_APPROVE');
    if (!approver && order.onlineOrder.acceptedAt) {
      throw new ForbiddenException('This order has been accepted. Ask a supervisor to cancel it.');
    }
    return this.cancelOrderRecord(organizationId, id, order, actor, approver ? actor.id : null, reason, false, !approver);
  }

  /**
   * The waiter who punched an order in takes it back, with no PIN, inside the org's undo window —
   * only while nothing has been paid, the kitchen hasn't started on any line, and every line is
   * theirs. Anything else needs a supervisor to void it. Not counted as a void in reports.
   */
  async undoOrder(organizationId: string, id: string, actor: { id: string; roles: string[] }) {
    const order = await this.prisma.order.findFirst({
      where: { id, organizationId },
      include: { items: true, onlineOrder: { select: { id: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    const windowSeconds = await this.itemUndoWindowSeconds(organizationId);
    const eligible =
      OPEN_STATUSES.includes(order.status) &&
      !order.onlineOrder &&
      toNumber(order.amountPaid) === 0 &&
      order.createdById === actor.id &&
      order.items.length > 0 &&
      order.items.every((i) => i.status === 'PENDING' && i.addedById === actor.id) &&
      this.withinUndoWindow({ addedById: actor.id, createdAt: order.createdAt }, actor.id, windowSeconds);
    if (!eligible) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'UNDO_NOT_AVAILABLE',
        message: 'This order can no longer be undone here. Ask a supervisor to void it.',
      });
    }
    this.logger.log(`Order undo ${id} by ${actor.id} within ${windowSeconds}s window`);
    return this.cancelOrderRecord(organizationId, id, order, actor, null, 'Undone within the undo window', true);
  }

  private async cancelOrderRecord(
    organizationId: string,
    id: string,
    order: { tableId: string | null; onlineOrder?: { id: string; acceptedAt?: Date | null } | null },
    actor: { id: string },
    approvedById: string | null,
    reason: string | undefined,
    undone: boolean,
    onlyIfUnaccepted = false,
  ) {
    const cancelled = await this.prisma.$transaction(async (tx) => {
      // Conditional update guards against a concurrent close/cancel racing past the check above —
      // only an order still in a voidable status actually transitions.
      const result = await tx.order.updateMany({
        where: {
          id,
          organizationId,
          status: { in: VOIDABLE_STATUSES },
          // Another till may have accepted it since it was read.
          ...(onlyIfUnaccepted && { onlineOrder: { is: { acceptedAt: null } } }),
        },
        data: {
          status: 'CANCELLED',
          cancelledById: actor.id,
          cancelApprovedById: approvedById,
          cancelReason: reason?.trim() || null,
          ...(undone && { cancelUndone: true }),
        },
      });
      if (result.count === 0) {
        throw new BadRequestException('Order was already closed or cancelled');
      }
      if (order.tableId) {
        await tx.restaurantTable.update({ where: { id: order.tableId }, data: { status: 'AVAILABLE' } });
      }
      // Voiding an order the guest already paid for online leaves their money with us.
      if (order.onlineOrder) {
        await tx.onlineOrder.update({
          where: { id: order.onlineOrder.id },
          data: { status: 'NEEDS_REVIEW', reviewReason: 'Order voided after payment: refund the guest' },
        });
      }
      // Rewards redeemed on a voided order go back to the member.
      await this.restoreRewards(tx, { orderId: id });

      return tx.order.findUniqueOrThrow({ where: { id }, include: this.orderInclude });
    });

    // An online order nobody accepted never reached the kitchen, so there is nothing to call off.
    const neverPrinted = !!order.onlineOrder && !order.onlineOrder.acceptedAt;
    if (!neverPrinted) this.dispatchCancellationDocket(organizationId, cancelled, cancelled.items);

    return { message: 'Order cancelled successfully' };
  }

  /**
   * A waiter (or above) marks an order done and ready for a cashier to collect payment on —
   * splits "close" from "accept payment" for POS-only orgs that use the cashier role. No
   * Payment row and no inventory deduction yet; the table stays occupied until payment lands.
   */
  async markAwaitingPayment(organizationId: string, id: string) {
    const order = await this.prisma.order.findFirst({ where: { id, organizationId } });
    if (!order) throw new NotFoundException('Order not found');
    if (!OPEN_STATUSES.includes(order.status)) {
      throw new BadRequestException(`Cannot mark a ${order.status.toLowerCase()} order as awaiting payment`);
    }

    const result = await this.prisma.order.updateMany({
      where: { id, organizationId, status: { in: OPEN_STATUSES } },
      data: { status: 'CLOSED_UNPAID', closedAt: new Date() },
    });
    if (result.count === 0) {
      throw new BadRequestException('Order was already closed or cancelled');
    }

    return this.prisma.order.findUniqueOrThrow({ where: { id }, include: this.orderInclude });
  }

  /**
   * Applies (or clears, at value 0) a discount at payment time — a manager comping a table, a
   * loyalty knock-off, etc. Deliberately separate from closeWithPayment: this shrinks the order's
   * own total before any payment math runs, so the existing partial/split-payment logic (which
   * only ever reads `total - amountPaid`) needs no changes at all. Pre-tax, mirroring the Invoice
   * discount pattern: subtotal - discountAmount, then tax/service charge computed on the
   * remainder. Role-restricted at the controller; reason and applier are required here regardless,
   * since a till-side discount with no record of who or why is a fraud vector.
   */
  async applyDiscount(organizationId: string, id: string, actor: { id: string; roles: string[] }, dto: ApplyDiscountDto) {
    const order = await this.prisma.order.findFirst({ where: { id, organizationId } });
    if (!order) throw new NotFoundException('Order not found');
    if (!PAYABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException(`Cannot discount a ${order.status.toLowerCase()} order`);
    }
    if (toNumber(order.amountPaid) > 0) {
      throw new BadRequestException('This order already has a payment recorded — cannot change its discount');
    }

    const subtotal = toNumber(order.subtotal);
    if (dto.discountType === 'PERCENTAGE' && dto.value > 100) {
      throw new BadRequestException('Percentage discount cannot exceed 100%');
    }
    if (dto.discountType === 'FIXED' && dto.value > subtotal) {
      throw new BadRequestException('Discount cannot exceed the order subtotal');
    }
    const organization = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
    const deliveryFee = toNumber(order.deliveryFee ?? 0);
    // "Charge them exactly X": work out the pre-tax discount that lands on X, then save it as an
    // ordinary fixed discount so everything downstream (receipts, reports) reads it as before.
    let discountType: 'PERCENTAGE' | 'FIXED' = dto.discountType === 'PERCENTAGE' ? 'PERCENTAGE' : 'FIXED';
    let fixedAmount = dto.value;
    if (dto.discountType === 'TARGET_TOTAL') {
      discountType = 'FIXED';
      fixedAmount = 0;
      if (dto.value > 0) {
        const full = computeOrderCharges(subtotal, organization, order.vatApplied, order.entertainmentTaxApplied, order.serviceChargeApplied);
        const fullTotal = subtotal + full.taxAmount + full.serviceChargeAmount + deliveryFee;
        if (dto.value >= fullTotal) {
          throw new BadRequestException('The final total must be lower than the bill before any discount');
        }
        if (dto.value < deliveryFee) {
          throw new BadRequestException('The final total cannot be lower than the delivery fee');
        }
        fixedAmount = discountForTargetTotal(
          subtotal, dto.value, deliveryFee, organization, order.vatApplied, order.entertainmentTaxApplied, order.serviceChargeApplied,
        );
      }
    }
    // After validation, so a typo'd amount doesn't burn one of the cashier's PIN attempts.
    const approvedById = await this.resolveApprover(organizationId, actor, dto.approverPin);

    const discountPercent = discountType === 'PERCENTAGE' ? dto.value : 0;
    const discountAmount =
      discountType === 'FIXED' ? fixedAmount : Math.round(subtotal * (dto.value / 100) * 100) / 100;
    const afterDiscount = subtotal - discountAmount;

    const { vatAmount, entertainmentTaxAmount, serviceChargeAmount, taxAmount } = computeOrderCharges(
      afterDiscount,
      organization,
      order.vatApplied,
      order.entertainmentTaxApplied,
      order.serviceChargeApplied,
    );

    return this.prisma.order.update({
      where: { id },
      data: {
        discountType,
        discountPercent,
        discountAmount,
        discountReason: dto.reason,
        // A manual discount replaces whatever was there, including a member discount.
        memberDiscountAmount: 0,
        discountAppliedById: actor.id,
        // Only recorded when someone else's PIN authorised it — null when they approved their own.
        discountApprovedById: approvedById === actor.id ? null : approvedById,
        taxAmount,
        vatAmount,
        entertainmentTaxAmount,
        serviceChargeAmount,
        total: Math.round((afterDiscount + taxAmount + serviceChargeAmount + deliveryFee) * 100) / 100,
      },
      include: this.orderInclude,
    });
  }

  /**
   * Takes the loyalty member's discount off an order: each line that qualifies (by item or
   * category) gets its best preset rate. Needs no PIN because the rule is preset by an admin; it
   * only needs a supervisor's PIN to be stacked on top of another discount. Can be applied again
   * to refresh it after items change (the member share is tracked separately from any manual discount).
   */
  async applyMemberDiscount(
    organizationId: string,
    id: string,
    actor: { id: string; roles: string[] },
    approverPin?: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id, organizationId },
      include: { items: { include: { menuItem: { select: { categories: { select: { categoryId: true } } } } } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (!PAYABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException(`Cannot discount a ${order.status.toLowerCase()} order`);
    }
    if (toNumber(order.amountPaid) > 0) {
      throw new BadRequestException('This order already has a payment recorded — cannot change its discount');
    }
    if (!order.customerId) {
      throw new BadRequestException({ message: 'Attach a loyalty member to the order first', code: 'NOT_A_MEMBER' });
    }

    const organization = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
    if (!organization.loyaltyEnabled) throw new BadRequestException({ message: 'Loyalty is not switched on', code: 'LOYALTY_OFF' });
    const customer = await this.prisma.customer.findFirst({ where: { id: order.customerId, organizationId }, select: { isMember: true } });
    if (!customer?.isMember) throw new BadRequestException({ message: 'This customer is not a loyalty member', code: 'NOT_A_MEMBER' });

    const rules = await this.prisma.memberDiscount.findMany({ where: { organizationId, isActive: true } });
    const memberAmount = memberDiscountFor(
      order.items.map((i) => ({
        menuItemId: i.menuItemId,
        categoryIds: i.menuItem?.categories.map((c) => c.categoryId) ?? [],
        amount: toNumber(i.amount),
        isReward: !!i.loyaltyRewardId,
      })),
      rules.map((r) => ({ ratePct: toNumber(r.ratePct), menuItemIds: r.menuItemIds, categoryIds: r.categoryIds })),
    );
    if (memberAmount <= 0) {
      throw new BadRequestException({ message: 'None of the items on this order qualify for a member discount', code: 'NO_ELIGIBLE_ITEMS' });
    }

    const subtotal = toNumber(order.subtotal);
    // Whatever discount is already there that is not the member's own share.
    const manual = Math.max(0, Math.round((toNumber(order.discountAmount) - toNumber(order.memberDiscountAmount)) * 100) / 100);
    // Stacking on another discount needs a supervisor's authority.
    const approvedById = manual > 0 ? await this.resolveApprover(organizationId, actor, approverPin) : undefined;

    const discountAmount = Math.min(subtotal, Math.round((manual + memberAmount) * 100) / 100);
    const memberPart = Math.round((discountAmount - manual) * 100) / 100;
    const afterDiscount = subtotal - discountAmount;
    const { vatAmount, entertainmentTaxAmount, serviceChargeAmount, taxAmount } = computeOrderCharges(
      afterDiscount,
      organization,
      order.vatApplied,
      order.entertainmentTaxApplied,
      order.serviceChargeApplied,
    );

    return this.prisma.order.update({
      where: { id },
      data: {
        discountType: 'FIXED',
        discountPercent: 0,
        discountAmount,
        memberDiscountAmount: memberPart,
        discountReason: discountReasonWith(order.discountReason, manual > 0),
        discountAppliedById: actor.id,
        discountApprovedById: approvedById && approvedById !== actor.id ? approvedById : manual > 0 ? order.discountApprovedById : null,
        taxAmount,
        vatAmount,
        entertainmentTaxAmount,
        serviceChargeAmount,
        total: afterDiscount + taxAmount + serviceChargeAmount + toNumber(order.deliveryFee ?? 0),
      },
      include: this.orderInclude,
    });
  }

  /** Takes the member's discount off again (leaving any manual discount alone), e.g. to add more items. */
  async removeMemberDiscount(organizationId: string, id: string) {
    const order = await this.prisma.order.findFirst({ where: { id, organizationId } });
    if (!order) throw new NotFoundException('Order not found');
    if (!PAYABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException(`Cannot change the discount on a ${order.status.toLowerCase()} order`);
    }
    if (toNumber(order.amountPaid) > 0) {
      throw new BadRequestException('This order already has a payment recorded — cannot change its discount');
    }
    if (toNumber(order.memberDiscountAmount) <= 0) {
      throw new BadRequestException('This order has no member discount');
    }

    const organization = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
    const subtotal = toNumber(order.subtotal);
    const manual = Math.max(0, Math.round((toNumber(order.discountAmount) - toNumber(order.memberDiscountAmount)) * 100) / 100);
    const afterDiscount = subtotal - manual;
    const { vatAmount, entertainmentTaxAmount, serviceChargeAmount, taxAmount } = computeOrderCharges(
      afterDiscount,
      organization,
      order.vatApplied,
      order.entertainmentTaxApplied,
      order.serviceChargeApplied,
    );

    return this.prisma.order.update({
      where: { id },
      data: {
        discountAmount: manual,
        memberDiscountAmount: 0,
        // With no manual discount left there is nothing to keep a reason for.
        ...(manual === 0
          ? { discountPercent: 0, discountReason: null, discountAppliedById: null, discountApprovedById: null }
          : { discountReason: stripMemberLabel(order.discountReason) }),
        taxAmount,
        vatAmount,
        entertainmentTaxAmount,
        serviceChargeAmount,
        total: afterDiscount + taxAmount + serviceChargeAmount + toNumber(order.deliveryFee ?? 0),
      },
      include: this.orderInclude,
    });
  }

  /**
   * For organisations that want credit sales approved: who is approving this wallet charge, if it
   * takes the customer into debt. The wallet debit enforces it; this only resolves the person.
   * No PIN is asked for a charge the credit limit will refuse anyway.
   */
  private async creditApproval(
    organizationId: string,
    actor: { id: string; roles: string[] },
    customerId: string,
    amount: number,
    approverPin?: string,
  ): Promise<{ requireCreditApproval?: boolean; approvedById?: string }> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { creditSaleApproval: true },
    });
    if (!org?.creditSaleApproval) return {};

    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId },
      select: { walletBalance: true, creditLimit: true },
    });
    const balanceAfter = toNumber(customer?.walletBalance ?? 0) - amount;
    if (balanceAfter >= 0 || -balanceAfter > toNumber(customer?.creditLimit ?? 0)) return { requireCreditApproval: true };

    return { requireCreditApproval: true, approvedById: await this.resolveApprover(organizationId, actor, approverPin) };
  }

  /**
   * Corrects an order that was paid from the wrong customer's wallet (e.g. a cashier had the
   * wrong customer selected when charging a WALLET payment). Reverses the erroneous charge,
   * re-attributes the order, and charges the correct customer — all in one transaction, so a
   * customer is never refunded without the actual payer being billed (if the new customer lacks
   * balance/credit, the whole correction rolls back rather than leaving the first refunded and
   * the second unbilled).
   *
   * Only handles the common case of a single WALLET tender fully paid by the current customer;
   * an order split across multiple payment methods/customers needs manual reconciliation.
   */
  async reassignPayment(
    organizationId: string,
    id: string,
    userId: string,
    dto: ReassignOrderPaymentDto,
    roles: string[] = [],
  ) {
    // Resolved before the transaction: comparing PINs is too slow to do while holding one open.
    const charged = await this.prisma.walletTransaction.findFirst({
      where: { organizationId, orderId: id, type: 'ORDER_DEBIT' },
      orderBy: { createdAt: 'desc' },
      select: { amount: true },
    });
    const approval = charged
      ? await this.creditApproval(organizationId, { id: userId, roles }, dto.toCustomerId, Math.abs(toNumber(charged.amount)), dto.approverPin)
      : {};

    let fromCustomerId: string | null = null;
    const reassigned = await runIdempotent(this.prisma, organizationId, 'ORDER_REASSIGN_PAYMENT', dto.clientRequestId, async (tx) => {
      const order = await tx.order.findFirst({ where: { id, organizationId } });
      if (!order) throw new NotFoundException('Order not found');
      if (!order.customerId) {
        throw new BadRequestException('Order has no customer to reassign the payment from');
      }
      fromCustomerId = order.customerId;
      if (order.customerId === dto.toCustomerId) {
        throw new BadRequestException('Order is already attributed to this customer');
      }

      const toCustomer = await tx.customer.findFirst({ where: { id: dto.toCustomerId, organizationId } });
      if (!toCustomer) throw new NotFoundException('Customer not found');

      const debitTransactions = await tx.walletTransaction.findMany({
        where: { orderId: id, customerId: order.customerId, type: 'ORDER_DEBIT' },
      });
      if (debitTransactions.length === 0) {
        throw new BadRequestException('This order was not paid from a wallet — nothing to reassign');
      }
      if (debitTransactions.length > 1) {
        throw new BadRequestException(
          'This order has more than one wallet charge against the current customer — reassign it manually',
        );
      }
      const [debit] = debitTransactions;
      const amount = Math.abs(toNumber(debit.amount));

      // 1. Refund the wrongly-charged customer, referencing the debit being reversed for audit.
      await this.walletService.credit(tx, organizationId, order.customerId, userId, {
        amount,
        type: 'REFUND',
        orderId: id,
        paymentId: debit.paymentId ?? undefined,
        reference: debit.id,
        notes: `Reversal of erroneous charge: ${dto.reason}`,
      });

      // 2. Re-attribute the order to whoever should actually have been charged.
      await tx.order.update({ where: { id }, data: { customerId: dto.toCustomerId } });

      // 3. Charge the correct customer for the same order. Throws (and rolls back the whole
      // transaction) if they lack the balance/credit to cover it.
      //
      // It is the same sale paid by a different customer, so the order keeps its one WALLET
      // payment row (same amount, same date) and only the wallet movements change. Adding a
      // second payment row made every payment total (shift report, sales by payment method)
      // count the order twice. A new row is created only if the original can't be found.
      const reassignNote = `Payment reassigned from another customer: ${dto.reason}`;
      const original = debit.paymentId
        ? await tx.payment.findFirst({ where: { id: debit.paymentId, orderId: id, organizationId } })
        : null;
      const payment = original
        ? await tx.payment.update({
            where: { id: original.id },
            data: { notes: original.notes ? `${original.notes}\n${reassignNote}` : reassignNote },
          })
        : await tx.payment.create({
            data: {
              organizationId,
              orderId: id,
              recordedById: userId,
              amount,
              paymentMethod: 'WALLET',
              paymentDate: new Date(),
              notes: reassignNote,
            },
          });
      await this.walletService.debit(tx, organizationId, dto.toCustomerId, userId, {
        amount,
        type: 'ORDER_DEBIT',
        orderId: id,
        paymentId: payment.id,
        notes: dto.reason,
        ...approval,
      });

      return tx.order.findUniqueOrThrow({ where: { id }, include: this.orderInclude });
    });

    // The order's spend moves with the payment: off the wrongly-charged member, onto the right one.
    if (fromCustomerId) {
      await reverseOrderSpend(this.prisma, id, fromCustomerId, { actorId: userId, note: dto.reason }).catch((err) =>
        this.logger.error(`Loyalty reversal failed for order ${id}: ${(err as Error).message}`),
      );
      await creditOrderSpendSafe(this.prisma, this.logger, id, { force: true, actorId: userId, note: dto.reason });
    }
    return reassigned;
  }

  /**
   * Moves some items of a paid wallet order onto a new paid order for another customer — "that
   * drink was his, not mine" on a bar tab. In one transaction: the items (or part of a line's
   * quantity) go to a new order with the same table, staff and dates; the original order's
   * charges are split between the two at the rates it was actually charged; the original wallet
   * payment shrinks and the new order gets a wallet payment for the moved value, both dated when
   * the sale happened; the first customer is refunded that value and the second charged it.
   * The business's sales never change, only who owes them.
   *
   * Only for an order paid entirely from one wallet, with no discount, within
   * MOVE_TO_CUSTOMER_WINDOW_DAYS; moving every item is Reassign's job.
   */
  async moveItemsToCustomer(
    organizationId: string,
    id: string,
    userId: string,
    dto: MoveItemsToCustomerDto,
    roles: string[] = [],
  ) {
    const requestedIds = dto.items.map((l) => l.itemId);
    if (new Set(requestedIds).size !== requestedIds.length) {
      throw new BadRequestException('Duplicate item in move request');
    }

    const source = await this.prisma.order.findFirst({
      where: { id, organizationId },
      include: { items: true, payments: true },
    });
    if (!source) throw new NotFoundException('Order not found');
    if (source.status !== 'CLOSED_PAID') {
      throw new BadRequestException('Only a paid order can have items moved to another customer');
    }
    if (!source.customerId) throw new BadRequestException('This order has no customer to move items from');
    if (source.customerId === dto.toCustomerId) {
      throw new BadRequestException('These items are already on this customer');
    }
    const paidAt = source.closedAt ?? source.createdAt;
    if (paidAt.getTime() < Date.now() - MOVE_TO_CUSTOMER_WINDOW_DAYS * 24 * 60 * 60 * 1000) {
      throw new BadRequestException(`Items can only be moved within ${MOVE_TO_CUSTOMER_WINDOW_DAYS} days of the order being paid`);
    }
    if (toNumber(source.discountAmount) > 0 || toNumber(source.memberDiscountAmount) > 0) {
      throw new BadRequestException('This order has a discount — items cannot be moved off it');
    }
    const total = toNumber(source.total);
    const [payment] = source.payments;
    if (
      source.payments.length !== 1 ||
      payment.paymentMethod !== 'WALLET' ||
      Math.abs(toNumber(payment.amount) - total) > 0.01 ||
      Math.abs(toNumber(source.amountPaid) - total) > 0.01
    ) {
      throw new BadRequestException('Items can only be moved off an order paid entirely from one wallet');
    }

    const itemsById = new Map(source.items.map((i) => [i.id, i]));
    const lines = dto.items.map((line) => {
      const item = itemsById.get(line.itemId);
      if (!item) throw new NotFoundException('One or more items were not found on this order');
      if (item.loyaltyRewardId) throw new BadRequestException(`"${item.itemName}" is a loyalty reward and cannot be moved`);
      const fullQty = toNumber(item.quantity);
      const moveQty = line.quantity ?? fullQty;
      if (moveQty > fullQty + 1e-9) {
        throw new BadRequestException(`Cannot move ${moveQty} of "${item.itemName}" — only ${fullQty} on the order`);
      }
      const whole = moveQty >= fullQty - 1e-9;
      const moveAmount = whole ? toNumber(item.amount) : Math.round(toNumber(item.unitPrice) * moveQty * 100) / 100;
      return { item, moveQty, moveAmount, whole };
    });
    const movesEverything =
      lines.every((l) => l.whole) && lines.length === source.items.filter((i) => toNumber(i.quantity) > 0).length;
    if (movesEverything) {
      throw new BadRequestException('To move the whole order to another customer, use Reassign Payment');
    }
    const movedSubtotal = Math.round(lines.reduce((sum, l) => sum + l.moveAmount, 0) * 100) / 100;
    if (movedSubtotal <= 0) throw new BadRequestException('Nothing with a price was selected');

    const { kept, moved } = splitPaidOrderCharges(
      {
        subtotal: toNumber(source.subtotal),
        vatAmount: toNumber(source.vatAmount),
        entertainmentTaxAmount: toNumber(source.entertainmentTaxAmount),
        serviceChargeAmount: toNumber(source.serviceChargeAmount),
        deliveryFee: toNumber(source.deliveryFee ?? 0),
      },
      movedSubtotal,
    );
    const amount = moved.total;

    // Resolved before the transaction: comparing PINs is too slow to do while holding one open.
    const approval = await this.creditApproval(organizationId, { id: userId, roles }, dto.toCustomerId, amount, dto.approverPin);

    const result = await runIdempotent(this.prisma, organizationId, 'ORDER_MOVE_TO_CUSTOMER', dto.clientRequestId, async (tx) => {
      const [fromCustomer, toCustomer] = await Promise.all([
        tx.customer.findFirst({ where: { id: source.customerId!, organizationId }, select: { name: true } }),
        tx.customer.findFirst({ where: { id: dto.toCustomerId, organizationId }, select: { id: true, name: true } }),
      ]);
      if (!toCustomer) throw new NotFoundException('Customer not found');

      const debits = await tx.walletTransaction.findMany({
        where: { orderId: id, customerId: source.customerId!, type: 'ORDER_DEBIT' },
      });
      if (debits.length !== 1) {
        throw new BadRequestException('Items can only be moved off an order paid entirely from one wallet');
      }

      const what = lines.map((l) => `${l.moveQty} x ${l.item.itemName}`).join(', ');

      // The original order keeps its date, table and staff; only its lines and totals shrink. The
      // update only lands if nothing else changed the order since it was read above.
      const shrunk = await tx.order.updateMany({
        where: { id, organizationId, status: 'CLOSED_PAID', total: source.total, amountPaid: source.amountPaid },
        data: {
          subtotal: kept.subtotal,
          vatAmount: kept.vatAmount,
          entertainmentTaxAmount: kept.entertainmentTaxAmount,
          serviceChargeAmount: kept.serviceChargeAmount,
          taxAmount: kept.taxAmount,
          total: kept.total,
          amountPaid: kept.total,
          itemsModifiedAt: new Date(),
          notes: `${source.notes ? `${source.notes}\n` : ''}Moved ${what} to ${toCustomer.name}: ${dto.reason}`,
        },
      });
      if (shrunk.count === 0) throw new BadRequestException('This order was just changed — reload it and try again');

      const destination = await tx.order.create({
        data: {
          organizationId,
          tableId: source.tableId,
          customerId: toCustomer.id,
          waiterId: source.waiterId,
          createdById: source.createdById,
          source: source.source,
          status: 'CLOSED_PAID',
          vatApplied: source.vatApplied,
          entertainmentTaxApplied: source.entertainmentTaxApplied,
          serviceChargeApplied: source.serviceChargeApplied,
          subtotal: moved.subtotal,
          vatAmount: moved.vatAmount,
          entertainmentTaxAmount: moved.entertainmentTaxAmount,
          serviceChargeAmount: moved.serviceChargeAmount,
          taxAmount: moved.taxAmount,
          total: moved.total,
          amountPaid: moved.total,
          closedAt: source.closedAt,
          createdAt: source.createdAt,
          notes: `Moved from ${fromCustomer?.name ?? 'another customer'}'s order ${source.id.slice(0, 8)}: ${dto.reason}`,
        },
      });

      for (const line of lines) {
        if (line.whole) {
          await tx.orderItem.update({ where: { id: line.item.id }, data: { orderId: destination.id } });
          continue;
        }
        await tx.orderItem.update({
          where: { id: line.item.id },
          data: { quantity: { decrement: line.moveQty }, amount: { decrement: line.moveAmount } },
        });
        await tx.orderItem.create({
          data: {
            orderId: destination.id,
            menuItemId: line.item.menuItemId,
            inventoryItemId: line.item.inventoryItemId,
            itemName: line.item.itemName,
            quantity: line.moveQty,
            unitPrice: line.item.unitPrice,
            amount: line.moveAmount,
            notes: line.item.notes,
            status: line.item.status,
            addedById: line.item.addedById,
            onItAt: line.item.onItAt,
            passedAt: line.item.passedAt,
            servedAt: line.item.servedAt,
            createdAt: line.item.createdAt,
          },
        });
      }

      // Both payments stay on the day of the sale, so no day's or shift's sales move.
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          amount: kept.total,
          notes: `${payment.notes ? `${payment.notes}\n` : ''}₦${amount} moved to ${toCustomer.name} (order ${destination.id.slice(0, 8)}): ${dto.reason}`,
        },
      });
      const newPayment = await tx.payment.create({
        data: {
          organizationId,
          orderId: destination.id,
          recordedById: userId,
          amount,
          paymentMethod: 'WALLET',
          paymentDate: payment.paymentDate,
          createdAt: payment.createdAt,
          notes: `Moved from order ${source.id.slice(0, 8)}: ${dto.reason}`,
        },
      });

      await this.walletService.credit(tx, organizationId, source.customerId!, userId, {
        amount,
        type: 'REFUND',
        orderId: id,
        paymentId: payment.id,
        reference: debits[0].id,
        notes: `Moved ${what} to ${toCustomer.name}: ${dto.reason}`,
      });
      // Throws (rolling everything back) if the customer lacks the balance or credit to cover it.
      await this.walletService.debit(tx, organizationId, toCustomer.id, userId, {
        amount,
        type: 'ORDER_DEBIT',
        orderId: destination.id,
        paymentId: newPayment.id,
        notes: `Moved from ${fromCustomer?.name ?? 'another customer'}: ${dto.reason}`,
        ...approval,
      });

      return tx.order.findUniqueOrThrow({ where: { id: destination.id }, include: this.orderInclude });
    });

    // The moved items' spend goes to the customer who now owns them. The first customer's credit
    // for the original order is not reduced: the ledger holds one spend entry per order.
    await creditOrderSpendSafe(this.prisma, this.logger, result.id, { force: true, actorId: userId, note: dto.reason });
    return result;
  }

  /**
   * Records a payment against an order — evenly-split and custom-amount bill splitting both come
   * down to this being called more than once per order with a partial `amount`, each a separate
   * tender (possibly a different payment method/payer). No split-specific state is persisted;
   * the client decides what each partial amount should be (total/N, or whatever a cashier types
   * in) and this just tracks the running `amountPaid` until it meets the total. Item-level splits
   * (assigning specific items to a payer) are a separate, bigger feature — not handled here.
   *
   * Paystack checkout is a separate async flow — see OrdersController, which delegates to
   * PaystackService directly and reconciles via webhook, the same pattern invoices use.
   */
  async closeWithPayment(
    organizationId: string,
    id: string,
    userId: string,
    dto: CloseOrderDto,
    roles: string[] = [],
  ) {
    if (!dto.clientRequestId) {
      throw new BadRequestException('clientRequestId is required to close an order');
    }
    const clientRequestId = dto.clientRequestId;

    const replay = await findIdempotentResult<OrderWithDetails>(this.prisma, organizationId, 'ORDER_CLOSE', clientRequestId);
    if (replay) return replay;

    const order = await this.prisma.order.findFirst({
      where: { id, organizationId },
      include: { onlineOrder: { select: { id: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (!PAYABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException(`Cannot close a ${order.status.toLowerCase()} order`);
    }

    // An order that comes to nothing — only zero-priced items (e.g. a partner-covered meal), or
    // discounted to zero — has no payment to take, but still has to be closed so stock is
    // deducted and the table freed. It closes with no Payment row; the method sent is ignored.
    const nothingToPay = toNumber(order.total) <= 0;
    const remaining = Math.round((toNumber(order.total) - toNumber(order.amountPaid)) * 100) / 100;
    // An online order was paid before it was cooked: closing it takes no further payment.
    const prepaid = !nothingToPay && !!order.onlineOrder && remaining <= 0;
    const nothingToCollect = nothingToPay || prepaid;

    if (!nothingToCollect) {
      if (dto.paymentMethod === 'PAYSTACK') {
        throw new BadRequestException('Use the Paystack checkout endpoint to close an order with PAYSTACK');
      }
      if (dto.paymentMethod === 'WALLET' && !order.customerId) {
        throw new BadRequestException('A customer must be attached to the order to pay from their wallet');
      }
      if (!(await this.paymentTypesService.exists(organizationId, dto.paymentMethod))) {
        throw new BadRequestException(`"${dto.paymentMethod}" is not a valid payment method for this organization`);
      }
    }

    if (remaining <= 0 && !nothingToCollect) {
      throw new BadRequestException('Order is already fully paid');
    }
    const amount = nothingToCollect ? 0 : (dto.amount ?? remaining);
    // Tiny epsilon guards against float/decimal rounding (e.g. three-way splits of an odd total)
    // flagging a final payment as "over" by a fraction of a kobo.
    if (amount > remaining + 0.01) {
      throw new BadRequestException(`Amount exceeds the remaining balance of ${remaining}`);
    }
    // A payment landing within ₦1 of the full remaining balance closes the order outright — see
    // resolvePayment's own comment; the sub-₦1 shortfall is written off rather than left as a
    // stray balance the order can never otherwise close out (nobody's chasing down kobo change).
    const rawAmountPaid = Math.round((toNumber(order.amountPaid) + amount) * 100) / 100;
    const { amountPaid: newAmountPaid, isComplete: isFinalPayment, writeOff } = resolvePayment(rawAmountPaid, toNumber(order.total));

    const approval =
      !nothingToCollect && dto.paymentMethod === 'WALLET'
        ? await this.creditApproval(organizationId, { id: userId, roles }, order.customerId as string, amount, dto.approverPin)
        : {};

    let linkedMoniepointTransfer = false;
    let recordedMethod = dto.paymentMethod;
    const closed = await runIdempotent(this.prisma, organizationId, 'ORDER_CLOSE', clientRequestId, async (tx) => {
      // Conditional update guards against a concurrent close/cancel racing past the check above —
      // only an order still in a payable status actually transitions, so double-submits (e.g. a
      // cashier double-tapping "pay") can't create two Payment rows for the same tender. A partial
      // payment moves the order into CLOSED_UNPAID (still voidable, still payable) so it surfaces
      // in the cashier's queue with a running balance even if a waiter never explicitly marked it
      // ready; only the payment that actually finishes covering the total closes it out.
      const result = await tx.order.updateMany({
        where: { id, organizationId, status: { in: PAYABLE_STATUSES } },
        data: isFinalPayment
          ? { amountPaid: newAmountPaid, status: 'CLOSED_PAID', closedAt: new Date() }
          : { amountPaid: newAmountPaid, status: 'CLOSED_UNPAID' },
      });
      if (result.count === 0) {
        throw new BadRequestException('Order was already closed or cancelled');
      }

      const payment = nothingToCollect
        ? null
        : await tx.payment.create({
            data: {
              organizationId,
              orderId: id,
              recordedById: userId,
              amount,
              paymentMethod: dto.paymentMethod,
              paymentDate: new Date(),
              reference: dto.reference,
              notes:
                writeOff > 0
                  ? [dto.notes, `₦${writeOff} shortfall written off (within tolerance)`].filter(Boolean).join(' — ')
                  : dto.notes,
            },
          });

      // A Moniepoint payment that arrived a moment before this one was recorded is waiting in
      // Unreconciled Transfers as "No matching order": link it to this payment instead.
      if (payment && dto.paymentMethod !== 'WALLET') {
        const linked = await linkHandPaymentToWaitingTransfer(tx, { ...payment, organizationId, orderId: id });
        linkedMoniepointTransfer = !!linked;
        // Moniepoint may have said this came in another way than the cashier picked (Cash vs transfer).
        if (linked) recordedMethod = linked.paymentMethod;
      }

      if (payment && dto.paymentMethod === 'WALLET') {
        // order.customerId presence was validated before entering runIdempotent.
        await this.walletService.debit(tx, organizationId, order.customerId as string, userId, {
          amount,
          type: 'ORDER_DEBIT',
          orderId: id,
          paymentId: payment.id,
          ...approval,
        });
      }

      const updated = await tx.order.findUniqueOrThrow({
        where: { id },
        include: this.orderInclude,
      });

      // Everything below only happens once, on whichever payment actually finishes the order —
      // inventory must not be deducted twice, and a table shouldn't flip to "needs cleaning"
      // after split payment #1 of #3.
      if (isFinalPayment) {
        const placedAt = updated.createdAt;
        const servedAt = updated.closedAt as Date;
        const sheetRows = updated.items.map((item) => {
          const categoryName = item.menuItem?.categories[0]?.category.name;
          return [
            formatSheetDate(servedAt),
            formatSheetMonth(servedAt),
            formatSheetTime(placedAt),
            formatSheetTime(servedAt),
            updated.id.slice(0, 8),
            updated.customer?.name ?? '',
            item.itemName,
            toNumber(item.quantity),
            categoryName ?? '',
            resolveSalesArea1(categoryName),
            updated.source,
            toNumber(updated.total),
            toNumber(item.amount),
            toNumber(updated.vatAmount),
            toNumber(updated.entertainmentTaxAmount),
            toNumber(updated.serviceChargeAmount),
            '',
            prepaid ? 'PAYSTACK' : nothingToPay ? 'No charge' : recordedMethod,
          ];
        });
        await this.sheetSync.enqueueMany(tx, organizationId, 'ORDER_ITEMS', sheetRows);

        await this.inventoryService.deductForOrder(tx, id, organizationId);

        if (order.tableId) {
          await tx.restaurantTable.update({ where: { id: order.tableId }, data: { status: 'NEEDS_CLEANING' } });
        }
      }

      return updated;
    });

    if (linkedMoniepointTransfer) {
      this.analytics?.capture(organizationId, 'moniepoint_payment_linked_to_hand_close', { direction: 'hand_after_webhook', amount });
    }

    // Loyalty runs after the payment has committed, so it can never fail a payment; if it errors
    // the hourly catch-up job credits the order. The result lets the till show "reward earned".
    if (closed.status === 'CLOSED_PAID') {
      void this.analytics?.milestone(organizationId, 'first_order_closed', async () => (await this.prisma.order.count({ where: { organizationId, status: 'CLOSED_PAID' } })) === 1);
      const loyalty = await creditOrderSpendSafe(this.prisma, this.logger, closed.id);
      if (loyalty) return { ...closed, loyalty };
    }
    return closed;
  }

  // Sends the bill to the org's bill printer(s) through the print agent. `queued: false` means
  // no printer is set up for bills, and the client prints through the browser instead.
  async printBill(organizationId: string, id: string) {
    const receipt = await this.getReceiptData(organizationId, id);
    return this.printingService.queueBill(organizationId, receipt, id);
  }

  // The same, for a bill shown to a guest before the order has been placed — there is no order
  // row yet, so the lines and totals come from the POS screen. The business details always come
  // from the database, never from the request.
  async printBillPreview(organizationId: string, dto: PrintBillPreviewDto) {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: {
        name: true,
        email: true,
        phone: true,
        address: true,
        currency: true,
        receiptBankName: true,
        receiptBankAccountNumber: true,
        receiptBankAccountName: true,
        receiptFooterMessage: true,
      },
    });
    if (!organization) throw new NotFoundException('Organization not found');

    return this.printingService.queueBill(
      organizationId,
      {
        receiptNumber: 'PREVIEW',
        createdAt: new Date(),
        closedAt: null,
        source: dto.source,
        table: dto.tableName ? { name: dto.tableName } : null,
        customer: dto.customerName ? { name: dto.customerName, phone: dto.customerPhone ?? null } : null,
        waiter: dto.waiterName ? { firstName: dto.waiterName, lastName: '' } : null,
        items: dto.items.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          amount: Math.round(i.unitPrice * i.quantity * 100) / 100,
          notes: i.notes ?? null,
        })),
        subtotal: dto.subtotal,
        total: dto.total,
        deliveryFee: dto.deliveryFee ?? 0,
        deliveryAreaName: dto.deliveryAreaName ?? null,
        amountPaid: 0,
        discountType: 'FIXED',
        discountPercent: 0,
        discountAmount: 0,
        vatApplied: dto.vatAmount !== undefined,
        vatRate: dto.vatRate ?? 0,
        vatAmount: dto.vatAmount ?? 0,
        entertainmentTaxApplied: dto.entertainmentTaxAmount !== undefined,
        entertainmentTaxRate: dto.entertainmentTaxRate ?? 0,
        entertainmentTaxAmount: dto.entertainmentTaxAmount ?? 0,
        serviceChargeApplied: dto.serviceChargeAmount !== undefined,
        serviceChargeRate: dto.serviceChargeRate ?? 0,
        serviceChargeAmount: dto.serviceChargeAmount ?? 0,
        payments: [],
        organization,
      },
      null,
    );
  }

  async getReceiptData(organizationId: string, id: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, organizationId },
      include: {
        ...this.orderInclude,
        organization: {
          select: {
            name: true,
            email: true,
            phone: true,
            address: true,
            currency: true,
            taxRate: true,
            entertainmentTaxRate: true,
            serviceChargeRate: true,
            receiptBankName: true,
            receiptBankAccountNumber: true,
            receiptBankAccountName: true,
            receiptFooterMessage: true,
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    // Printed on the receipt for a loyalty member; a failure here must never stop a receipt printing.
    const loyalty = await loyaltyReceipt(this.prisma, organizationId, order.customerId).catch(() => null);

    return {
      receiptNumber: `ORD-${order.id.slice(0, 5).toUpperCase()}`,
      status: order.status,
      createdAt: order.createdAt,
      closedAt: order.closedAt,
      source: order.source,
      table: order.table,
      customer: order.customer ? { name: order.customer.name, phone: order.customer.phone } : null,
      loyalty,
      // Falls back to whoever placed the order when no waiter was assigned, so the receipt always
      // shows a name for "who to ask" rather than going blank.
      waiter: order.waiter
        ? { firstName: order.waiter.firstName, lastName: order.waiter.lastName }
        : order.createdBy
          ? { firstName: order.createdBy.firstName, lastName: order.createdBy.lastName }
          : null,
      items: order.items.map((i) => ({
        name: i.menuItem?.name ?? i.itemName,
        quantity: toNumber(i.quantity),
        unitPrice: toNumber(i.unitPrice),
        amount: toNumber(i.amount),
        notes: i.notes,
      })),
      subtotal: toNumber(order.subtotal),
      taxAmount: toNumber(order.taxAmount),
      total: toNumber(order.total),
      deliveryFee: toNumber(order.deliveryFee ?? 0),
      deliveryAreaName: order.deliveryAreaName,
      amountPaid: toNumber(order.amountPaid),
      discountType: order.discountType,
      discountPercent: toNumber(order.discountPercent),
      discountAmount: toNumber(order.discountAmount),
      // Rate + base breakdown (e.g. "VAT 7.5% on ₦21,600.00") rather than one lumped tax line —
      // each only shown by the client when its applied flag is true.
      vatApplied: order.vatApplied,
      vatRate: toNumber(order.organization.taxRate),
      vatAmount: toNumber(order.vatAmount),
      entertainmentTaxApplied: order.entertainmentTaxApplied,
      entertainmentTaxRate: toNumber(order.organization.entertainmentTaxRate),
      entertainmentTaxAmount: toNumber(order.entertainmentTaxAmount),
      serviceChargeApplied: order.serviceChargeApplied,
      serviceChargeRate: toNumber(order.organization.serviceChargeRate),
      serviceChargeAmount: toNumber(order.serviceChargeAmount),
      payments: order.payments.map((p) => ({
        amount: toNumber(p.amount),
        paymentMethod: p.paymentMethod,
        paymentDate: p.paymentDate,
      })),
      organization: order.organization,
    };
  }
}
