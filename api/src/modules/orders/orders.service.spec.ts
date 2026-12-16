import * as bcrypt from 'bcrypt';
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { WalletService } from '../wallet/wallet.service';
import { SheetSyncService } from '../sheet-sync';
import { PrintingService } from '../printers';
import { OrderTypesService } from '../order-types';
import { PaymentTypesService } from '../payment-types';
import { creditOrderSpendSafe, reverseOrderSpend } from '../loyalty/loyalty.earn';

// Loyalty has its own tests; here it is only checked that payment paths call it (and when).
jest.mock('../loyalty/loyalty.earn', () => ({
  creditOrderSpendSafe: jest.fn().mockResolvedValue(null),
  reverseOrderSpend: jest.fn().mockResolvedValue(true),
}));

// ─── Mock helpers ────────────────────────────────────────────────────────────

type TxMock = ReturnType<typeof createTxMock>;

function createTxMock() {
  return {
    order: { updateMany: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn() },
    orderItem: {
      create: jest.fn(),
      // recomputeOrderTotals always re-derives subtotal from this — defaults to "no rows"
      // rather than throwing, so tests that don't care about the exact total (most of them)
      // don't need to stub it explicitly.
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn(),
      delete: jest.fn(),
      // restoreRewards looks for redeemed-reward lines first; none by default.
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn(),
    },
    loyaltyReward: { updateMany: jest.fn() },
    restaurantTable: { update: jest.fn() },
    payment: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    // closeWithPayment looks for a Moniepoint payment waiting for this hand payment; none by default.
    moniepointUnreconciledTransfer: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
    user: { findUnique: jest.fn() },
    // Only reassignPayment reads these directly (WalletService itself is mocked wholesale, so
    // its own tx.customer/tx.walletTransaction usage never reaches this mock).
    customer: { findFirst: jest.fn() },
    walletTransaction: { findMany: jest.fn() },
    idempotencyKey: { create: jest.fn(), update: jest.fn() },
  };
}

function createMockPrisma() {
  const tx = createTxMock();

  return {
    order: {
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    menuItem: { findMany: jest.fn() },
    // A resent request looks for its earlier result first; none by default.
    idempotencyKey: { findUnique: jest.fn() },
    // setCustomer asks whether the closing payment was auto-recorded.
    payment: { count: jest.fn().mockResolvedValue(0) },
    deliveryArea: { findFirst: jest.fn() },
    // Credit sales need no approval unless a test turns it on
    organization: { findUniqueOrThrow: jest.fn(), findUnique: jest.fn() },
    walletTransaction: { findFirst: jest.fn().mockResolvedValue(null) },
    customer: { findFirst: jest.fn() },
    // setCustomer checks for redeemed-reward lines before moving an order to someone else.
    orderItem: { count: jest.fn().mockResolvedValue(0) },
    user: { findMany: jest.fn() },
    userOrganization: { findMany: jest.fn().mockResolvedValue([]) },
    // Both `cancel` (direct $transaction) and `runIdempotent` (via closeWithPayment) drive
    // everything through this same tx mock, so assertions can check either surface.
    $transaction: jest.fn((callback: (tx: TxMock) => Promise<unknown>) => callback(tx)),
    __tx: tx,
  };
}

const ORG_ID = 'org-abc-123';
const ORDER_ID = 'order-xyz-789';
const USER_ID = 'user-cashier-1';
// Supervisor-and-up approve their own voids/discounts, so existing void tests act as one.
const SUPERVISOR = { id: 'user-supervisor-1', roles: ['SUPERVISOR'] };

function orderWith(overrides: object) {
  return {
    id: ORDER_ID,
    organizationId: ORG_ID,
    status: 'OPEN',
    total: 5000,
    // Matches the DB column default (Decimal @default(0)) — a real order row is never missing
    // this, so the mock shouldn't be either.
    amountPaid: 0,
    customerId: null,
    tableId: null,
    // orderInclude always returns items as an array (empty at minimum), never undefined.
    items: [],
    ...overrides,
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('OrdersService — status transitions across the waiter/cashier split', () => {
  let service: OrdersService;
  let prisma: ReturnType<typeof createMockPrisma>;
  let inventoryService: { deductForOrder: jest.Mock };
  let walletService: { debit: jest.Mock; credit: jest.Mock };
  let sheetSync: { enqueue: jest.Mock; enqueueMany: jest.Mock };
  let printingService: { dispatchDocketsForNewItems: jest.Mock; dispatchDocketsForCancellation: jest.Mock };
  let orderTypesService: { requiresTable: jest.Mock };
  let paymentTypesService: { exists: jest.Mock };

  beforeEach(async () => {
    prisma = createMockPrisma();
    inventoryService = { deductForOrder: jest.fn() };
    walletService = { debit: jest.fn(), credit: jest.fn() };
    sheetSync = { enqueue: jest.fn(), enqueueMany: jest.fn() };
    printingService = {
      dispatchDocketsForNewItems: jest.fn().mockResolvedValue(undefined),
      dispatchDocketsForCancellation: jest.fn().mockResolvedValue(undefined),
    };
    // Only create/setSource/moveItems consult this — defaults to "Dine In behaves like the old
    // DINE_IN enum value" for any test that happens to exercise those paths.
    orderTypesService = { requiresTable: jest.fn().mockResolvedValue(false) };
    // Only closeWithPayment consults this — defaults to "any payment method is valid" so
    // existing tests don't need to know about it unless they're testing this specifically.
    paymentTypesService = { exists: jest.fn().mockResolvedValue(true) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: PrismaService, useValue: prisma },
        { provide: InventoryService, useValue: inventoryService },
        { provide: WalletService, useValue: walletService },
        { provide: SheetSyncService, useValue: sheetSync },
        { provide: PrintingService, useValue: printingService },
        { provide: OrderTypesService, useValue: orderTypesService },
        { provide: PaymentTypesService, useValue: paymentTypesService },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
    jest.clearAllMocks();
    // Re-wire $transaction after clearAllMocks reset its implementation.
    prisma.$transaction.mockImplementation((callback: (tx: TxMock) => Promise<unknown>) => callback(prisma.__tx));
  });

  // ─── markAwaitingPayment ───────────────────────────────────────────────────

  describe('markAwaitingPayment', () => {
    it('throws NotFoundException when the order does not exist', async () => {
      prisma.order.findFirst.mockResolvedValue(null);
      await expect(service.markAwaitingPayment(ORG_ID, ORDER_ID)).rejects.toThrow(NotFoundException);
    });

    it.each(['CLOSED_PAID', 'CLOSED_UNPAID', 'CANCELLED'])(
      'rejects marking a %s order as awaiting payment',
      async (status) => {
        prisma.order.findFirst.mockResolvedValue(orderWith({ status }));
        await expect(service.markAwaitingPayment(ORG_ID, ORDER_ID)).rejects.toThrow(BadRequestException);
      },
    );

    it('moves an OPEN order to CLOSED_UNPAID without touching Payment or inventory', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN' }));
      prisma.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.order.findUniqueOrThrow.mockResolvedValue(orderWith({ status: 'CLOSED_UNPAID' }));

      await service.markAwaitingPayment(ORG_ID, ORDER_ID);

      expect(prisma.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'CLOSED_UNPAID' }) }),
      );
      expect(prisma.__tx.payment.create).not.toHaveBeenCalled();
      expect(inventoryService.deductForOrder).not.toHaveBeenCalled();
    });

    it('throws when a concurrent action already moved the order out of an open status', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN' }));
      prisma.order.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.markAwaitingPayment(ORG_ID, ORDER_ID)).rejects.toThrow(BadRequestException);
    });
  });

  // ─── cancel (void) ──────────────────────────────────────────────────────────

  describe('cancel', () => {
    it('throws NotFoundException when the order does not exist', async () => {
      prisma.order.findFirst.mockResolvedValue(null);
      await expect(service.cancel(ORG_ID, ORDER_ID, SUPERVISOR)).rejects.toThrow(NotFoundException);
    });

    it('rejects cancelling an already-CLOSED_PAID order (no refund/void-a-paid-order path exists)', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'CLOSED_PAID' }));
      await expect(service.cancel(ORG_ID, ORDER_ID, SUPERVISOR)).rejects.toThrow(BadRequestException);
    });

    it('allows cancelling a CLOSED_UNPAID order (voiding before payment was taken)', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'CLOSED_UNPAID', tableId: 'table-1' }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({ status: 'CANCELLED', items: [] }));

      const result = await service.cancel(ORG_ID, ORDER_ID, SUPERVISOR);

      expect(prisma.__tx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: { in: expect.arrayContaining(['OPEN', 'CLOSED_UNPAID']) } }),
          data: { status: 'CANCELLED', cancelledById: SUPERVISOR.id, cancelApprovedById: SUPERVISOR.id, cancelReason: null },
        }),
      );
      expect(prisma.__tx.restaurantTable.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'table-1' }, data: { status: 'AVAILABLE' } }),
      );
      expect(result).toMatchObject({ message: 'Order cancelled successfully' });
    });

    it('allows cancelling an OPEN order (unchanged prior behavior)', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN' }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({ status: 'CANCELLED', items: [] }));

      await expect(service.cancel(ORG_ID, ORDER_ID, SUPERVISOR)).resolves.toMatchObject({
        message: 'Order cancelled successfully',
      });
    });

    it('dispatches a CANCELLED docket for the order\'s items after commit', async () => {
      const items = [{ id: 'item-1', menuItemId: 'menu-1', itemName: 'Burger', quantity: 2, notes: null }];
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', tableId: 'table-1' }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({ status: 'CANCELLED', items }));

      await service.cancel(ORG_ID, ORDER_ID, SUPERVISOR);

      expect(printingService.dispatchDocketsForCancellation).toHaveBeenCalledWith(
        ORG_ID,
        expect.objectContaining({ id: ORDER_ID }),
        expect.arrayContaining([expect.objectContaining({ itemName: 'Burger', quantity: 2 })]),
      );
    });
  });

  describe('cancelling a paid online order', () => {
    const items = [{ id: 'item-1', menuItemId: 'menu-1', itemName: 'Burger', quantity: 2, notes: null }];
    const arrange = (acceptedAt: Date | null) => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', onlineOrder: { id: 'o1', acceptedAt } }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      (prisma.__tx as any).onlineOrder = { update: jest.fn() };
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({ status: 'CANCELLED', items }));
    };

    it('sends no VOID docket when the kitchen was never told (not accepted yet)', async () => {
      arrange(null);
      await service.cancel(ORG_ID, ORDER_ID, SUPERVISOR);
      expect(printingService.dispatchDocketsForCancellation).not.toHaveBeenCalled();
    });

    it('still sends it once the order was accepted and printed', async () => {
      arrange(new Date());
      await service.cancel(ORG_ID, ORDER_ID, SUPERVISOR);
      expect(printingService.dispatchDocketsForCancellation).toHaveBeenCalled();
    });
  });

  describe('declining an online order', () => {
    const CASHIER = { id: USER_ID, roles: ['CASHIER'] };
    const arrange = (acceptedAt: Date | null) => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', onlineOrder: { id: 'o1', acceptedAt } }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      (prisma.__tx as any).onlineOrder = { update: jest.fn() };
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({ status: 'CANCELLED', items: [] }));
    };

    it('lets a cashier decline one nobody has accepted, with no PIN', async () => {
      arrange(null);
      await service.declineOnlineOrder(ORG_ID, ORDER_ID, CASHIER, 'Out of stock');
      expect(prisma.__tx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ onlineOrder: { is: { acceptedAt: null } } }),
          data: expect.objectContaining({ cancelledById: USER_ID, cancelApprovedById: null }),
        }),
      );
    });

    it('stops a cashier cancelling one that was accepted', async () => {
      arrange(new Date());
      await expect(service.declineOnlineOrder(ORG_ID, ORDER_ID, CASHIER, 'x')).rejects.toThrow(/supervisor/);
      expect(prisma.__tx.order.updateMany).not.toHaveBeenCalled();
    });

    it('lets a supervisor cancel an accepted one', async () => {
      arrange(new Date());
      await service.declineOnlineOrder(ORG_ID, ORDER_ID, SUPERVISOR, 'x');
      expect(prisma.__tx.order.updateMany).toHaveBeenCalled();
    });
  });

  // ─── supervisor approval for a cashier's void/discount ──────────────────────

  describe('void/discount approval', () => {
    const CASHIER = { id: USER_ID, roles: ['CASHIER'] };
    let pinHash: string;

    beforeAll(async () => {
      pinHash = await bcrypt.hash('4321', 4);
    });

    beforeEach(() => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN' }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({ status: 'CANCELLED', items: [] }));
    });

    it('lets a supervisor void on their own authority without a PIN lookup', async () => {
      await service.cancel(ORG_ID, ORDER_ID, SUPERVISOR);
      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });

    it('requires an approver PIN when a cashier voids', async () => {
      await expect(service.cancel(ORG_ID, ORDER_ID, CASHIER)).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'APPROVAL_REQUIRED' }),
      });
      expect(prisma.__tx.order.updateMany).not.toHaveBeenCalled();
    });

    it("voids under the approver's authority when the PIN matches a supervisor/manager", async () => {
      prisma.user.findMany.mockResolvedValue([{ id: 'user-manager-1', pinHash }]);

      await service.cancel(ORG_ID, ORDER_ID, CASHIER, '4321', '  Customer walked out  ');

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            organizationId: ORG_ID,
            isActive: true,
            roles: { hasSome: expect.arrayContaining(['SUPERVISOR', 'MANAGER', 'ADMIN', 'SUPER_ADMIN']) },
            id: { not: USER_ID },
          }),
        }),
      );
      expect(prisma.__tx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            status: 'CANCELLED',
            cancelledById: USER_ID,
            cancelApprovedById: 'user-manager-1',
            cancelReason: 'Customer walked out',
          },
        }),
      );
    });

    it('rejects a PIN that matches no approver', async () => {
      prisma.user.findMany.mockResolvedValue([{ id: 'user-manager-1', pinHash }]);
      await expect(service.cancel(ORG_ID, ORDER_ID, CASHIER, '0000')).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'APPROVAL_PIN_INVALID' }),
      });
      expect(prisma.__tx.order.updateMany).not.toHaveBeenCalled();
    });

    it('locks the cashier out after 5 wrong PINs, even if the 6th is right', async () => {
      prisma.user.findMany.mockResolvedValue([{ id: 'user-manager-1', pinHash }]);
      for (let i = 0; i < 5; i++) {
        await expect(service.cancel(ORG_ID, ORDER_ID, CASHIER, '0000')).rejects.toMatchObject({
          response: expect.objectContaining({ code: 'APPROVAL_PIN_INVALID' }),
        });
      }
      await expect(service.cancel(ORG_ID, ORDER_ID, CASHIER, '4321')).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'APPROVAL_LOCKED' }),
      });
    });

    it("records the approver on a cashier's discount, and no approver on a supervisor's own", async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', subtotal: 1000, amountPaid: 0 }));
      prisma.organization.findUniqueOrThrow.mockResolvedValue({});
      prisma.order.update.mockResolvedValue({});
      prisma.user.findMany.mockResolvedValue([{ id: 'user-manager-1', pinHash }]);
      const dto = { discountType: 'PERCENTAGE' as const, value: 10, reason: 'Regular' };

      await service.applyDiscount(ORG_ID, ORDER_ID, CASHIER, { ...dto, approverPin: '4321' });
      expect(prisma.order.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ discountAppliedById: USER_ID, discountApprovedById: 'user-manager-1' }),
        }),
      );

      await service.applyDiscount(ORG_ID, ORDER_ID, SUPERVISOR, dto);
      expect(prisma.order.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ discountAppliedById: SUPERVISOR.id, discountApprovedById: null }),
        }),
      );
    });
  });

  describe('approval by a member from another org', () => {
    const CASHIER = { id: 'user-cashier-1', roles: ['CASHIER'] };

    beforeEach(() => prisma.user.findMany.mockResolvedValue([]));

    it("accepts the PIN a member set for this org and records them as the approver", async () => {
      const pinHash = await bcrypt.hash('4321', 4);
      prisma.userOrganization.findMany.mockResolvedValue([{ userId: 'user-member-1', pinHash }]);

      await expect(service.resolveApprover(ORG_ID, CASHIER, '4321')).resolves.toBe('user-member-1');
    });

    it('only considers active members from elsewhere holding an approver role and PIN here', async () => {
      prisma.userOrganization.findMany.mockResolvedValue([]);

      await expect(service.resolveApprover(ORG_ID, CASHIER, '4321')).rejects.toThrow(ForbiddenException);
      expect(prisma.userOrganization.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            organizationId: ORG_ID,
            pinHash: { not: null },
            roles: { hasSome: expect.arrayContaining(['SUPERVISOR', 'MANAGER']) },
            userId: { not: CASHIER.id },
            user: { isActive: true, organizationId: { not: ORG_ID } },
          },
        }),
      );
    });
  });

  // ─── addItems ───────────────────────────────────────────────────────────────

  // ─── item reductions are partial voids ──────────────────────────────────────

  describe('updateItem approval', () => {
    const WAITER = { id: 'user-waiter-1', roles: ['WAITER'] };
    const item = { id: 'item-1', menuItemId: 'menu-1', itemName: 'Burger', quantity: 3, unitPrice: 2000, status: 'PENDING', notes: null };

    beforeEach(() => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', amountPaid: 0, discountAmount: 0, items: [item] }));
      prisma.organization.findUniqueOrThrow.mockResolvedValue({ taxRate: 0, entertainmentTaxRate: 0, serviceChargeRate: 0 });
      prisma.__tx.orderItem.count.mockResolvedValue(1);
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({ status: 'OPEN', items: [] }));
    });

    it.each([
      ['reduces', 1],
      ['removes', 0],
    ])("refuses a waiter who %s an item without a supervisor's PIN", async (_label, quantity) => {
      await expect(service.updateItem(ORG_ID, ORDER_ID, 'item-1', { quantity }, WAITER)).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'APPROVAL_REQUIRED' }),
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('lets a waiter add more, or edit a note, without approval', async () => {
      const resolve = jest.spyOn(service, 'resolveApprover');
      await service.updateItem(ORG_ID, ORDER_ID, 'item-1', { quantity: 4 }, WAITER);
      await service.updateItem(ORG_ID, ORDER_ID, 'item-1', { quantity: 3, notes: 'No onions' }, WAITER);
      expect(resolve).not.toHaveBeenCalled();
      expect(prisma.__tx.orderItem.update).toHaveBeenCalledTimes(2);
    });

    describe('undo window', () => {
      const fresh = (over: Record<string, unknown> = {}) =>
        prisma.order.findFirst.mockResolvedValue(
          orderWith({
            status: 'OPEN',
            amountPaid: 0,
            discountAmount: 0,
            items: [{ ...item, addedById: WAITER.id, createdAt: new Date(), ...over }],
          }),
        );

      it('lets the waiter who added an item take it off inside the window, without a PIN', async () => {
        prisma.organization.findUnique.mockResolvedValue({ itemUndoWindowSeconds: 60 });
        fresh();
        await service.updateItem(ORG_ID, ORDER_ID, 'item-1', { quantity: 0 }, WAITER);
        expect(prisma.__tx.orderItem.delete).toHaveBeenCalled();
      });

      it('still needs a PIN once the window has passed', async () => {
        prisma.organization.findUnique.mockResolvedValue({ itemUndoWindowSeconds: 60 });
        fresh({ createdAt: new Date(Date.now() - 61_000) });
        await expect(service.updateItem(ORG_ID, ORDER_ID, 'item-1', { quantity: 0 }, WAITER)).rejects.toMatchObject({
          response: expect.objectContaining({ code: 'APPROVAL_REQUIRED' }),
        });
      });

      it('still needs a PIN for a colleague, or when the window is 0', async () => {
        prisma.organization.findUnique.mockResolvedValue({ itemUndoWindowSeconds: 60 });
        fresh({ addedById: 'someone-else' });
        await expect(service.updateItem(ORG_ID, ORDER_ID, 'item-1', { quantity: 0 }, WAITER)).rejects.toMatchObject({
          response: expect.objectContaining({ code: 'APPROVAL_REQUIRED' }),
        });
        prisma.organization.findUnique.mockResolvedValue({ itemUndoWindowSeconds: 0 });
        fresh();
        await expect(service.updateItem(ORG_ID, ORDER_ID, 'item-1', { quantity: 0 }, WAITER)).rejects.toMatchObject({
          response: expect.objectContaining({ code: 'APPROVAL_REQUIRED' }),
        });
      });
    });

    it('lets a supervisor reduce an item on their own authority', async () => {
      await service.updateItem(ORG_ID, ORDER_ID, 'item-1', { quantity: 1 }, SUPERVISOR);
      expect(prisma.user.findMany).not.toHaveBeenCalled();
      expect(prisma.__tx.orderItem.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ quantity: 1 }) }));
    });
  });

  describe('undoOrder', () => {
    const WAITER = { id: 'user-waiter-1', roles: ['WAITER'] };
    const mine = (over: Record<string, unknown> = {}) =>
      prisma.order.findFirst.mockResolvedValue(
        orderWith({
          status: 'OPEN',
          amountPaid: 0,
          createdById: WAITER.id,
          createdAt: new Date(),
          onlineOrder: null,
          items: [{ id: 'i1', status: 'PENDING', addedById: WAITER.id }],
          ...over,
        }),
      );

    beforeEach(() => {
      prisma.organization.findUnique.mockResolvedValue({ itemUndoWindowSeconds: 20 });
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({ status: 'CANCELLED', items: [] }));
    });

    it('cancels the waiter\'s own fresh order without a PIN and flags it as undone', async () => {
      mine();
      await service.undoOrder(ORG_ID, ORDER_ID, WAITER);
      expect(prisma.__tx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ cancelUndone: true, cancelApprovedById: null }) }),
      );
    });

    it.each([
      ['the window has passed', { createdAt: new Date(Date.now() - 25_000) }],
      ['someone else made it', { createdById: 'other' }],
      ['a line is not theirs', { items: [{ id: 'i1', status: 'PENDING', addedById: 'other' }] }],
      ['the kitchen has started', { items: [{ id: 'i1', status: 'ON_IT', addedById: 'user-waiter-1' }] }],
      ['money is already paid', { amountPaid: 500 }],
    ])('refuses when %s', async (_label, over) => {
      mine(over);
      await expect(service.undoOrder(ORG_ID, ORDER_ID, WAITER)).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'UNDO_NOT_AVAILABLE' }),
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  // A till that never got the reply sends the same request again, with the same clientRequestId.
  describe('a resent request', () => {
    const stored = (snapshot: object) => prisma.idempotencyKey.findUnique.mockResolvedValue({ resultSnapshot: snapshot });

    it('gets the original order back for a close, though the order is now paid', async () => {
      stored({ id: ORDER_ID, status: 'CLOSED_PAID' });
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'CLOSED_PAID' }));

      const res = await service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, { paymentMethod: 'CASH', clientRequestId: 'req-1' });

      expect(res).toEqual({ id: ORDER_ID, status: 'CLOSED_PAID' });
      expect(prisma.idempotencyKey.findUnique).toHaveBeenCalledWith({
        where: { organizationId_action_key: { organizationId: ORG_ID, action: 'ORDER_CLOSE', key: 'req-1' } },
      });
      expect(prisma.__tx.payment.create).not.toHaveBeenCalled();
    });

    it('gets the original order back for added items, though the order has since closed', async () => {
      stored({ id: ORDER_ID, status: 'OPEN' });
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'CLOSED_PAID', discountAmount: 0 }));

      const res = await service.addItems(ORG_ID, ORDER_ID, { items: [{ menuItemId: 'menu-1', quantity: 1 }], clientRequestId: 'req-add-1' });

      expect(res).toEqual({ id: ORDER_ID, status: 'OPEN' });
      expect(prisma.__tx.orderItem.create).not.toHaveBeenCalled();
      expect(printingService.dispatchDocketsForNewItems).not.toHaveBeenCalled();
    });

    it('gets the original order back for a create, without pricing or printing again', async () => {
      stored({ id: ORDER_ID, status: 'OPEN' });

      const res = await service.create(ORG_ID, USER_ID, { source: 'Takeaway', items: [], clientRequestId: 'req-new-1' });

      expect(res).toEqual({ id: ORDER_ID, status: 'OPEN' });
      expect(prisma.menuItem.findMany).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(printingService.dispatchDocketsForNewItems).not.toHaveBeenCalled();
    });

    it("does not answer with another order's result", async () => {
      stored({ id: 'some-other-order', status: 'CLOSED_PAID' });
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'CLOSED_PAID' }));

      await expect(
        service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, { paymentMethod: 'CASH', clientRequestId: 'req-1' }),
      ).rejects.toThrow('Cannot close a closed_paid order');
    });
  });

  describe('addItems', () => {
    const dto = {
      items: [{ menuItemId: 'menu-1', quantity: 1 }],
      clientRequestId: 'req-add-1',
    };

    beforeEach(() => {
      prisma.menuItem.findMany.mockResolvedValue([
        { id: 'menu-1', name: 'Burger', price: 2000, isAvailable: true },
      ]);
      prisma.organization.findUniqueOrThrow.mockResolvedValue({
        taxRate: 0,
        entertainmentTaxRate: 0,
        serviceChargeRate: 0,
      });
      prisma.__tx.orderItem.create.mockImplementation((args: { data: object }) =>
        Promise.resolve({ id: 'item-new-1', ...args.data }),
      );
    });

    it('rejects adding items to a CLOSED_PAID order', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'CLOSED_PAID', discountAmount: 0 }));
      await expect(service.addItems(ORG_ID, ORDER_ID, dto)).rejects.toThrow(BadRequestException);
    });

    it('rejects adding items to a CANCELLED order', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'CANCELLED', discountAmount: 0 }));
      await expect(service.addItems(ORG_ID, ORDER_ID, dto)).rejects.toThrow(BadRequestException);
    });

    it('allows adding items to a CLOSED_UNPAID order and reopens it to OPEN', async () => {
      prisma.order.findFirst.mockResolvedValue(
        orderWith({ status: 'CLOSED_UNPAID', discountAmount: 0, subtotal: 5000, closedAt: new Date() }),
      );
      prisma.__tx.order.update.mockResolvedValue(
        orderWith({
          status: 'OPEN',
          items: [{ id: 'item-new-1', menuItemId: 'menu-1', itemName: 'Burger', quantity: 1, notes: undefined }],
        }),
      );

      await service.addItems(ORG_ID, ORDER_ID, dto);

      expect(prisma.__tx.order.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'OPEN', closedAt: null }),
        }),
      );
    });

    it('does not touch status when adding items to a plain OPEN order', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', discountAmount: 0, subtotal: 5000 }));
      prisma.__tx.order.update.mockResolvedValue(
        orderWith({ status: 'OPEN', items: [{ id: 'item-new-1', menuItemId: 'menu-1', itemName: 'Burger', quantity: 1, notes: undefined }] }),
      );

      await service.addItems(ORG_ID, ORDER_ID, dto);

      const updateCall = prisma.__tx.order.update.mock.calls[0][0];
      expect(updateCall.data).not.toHaveProperty('status');
      expect(updateCall.data).not.toHaveProperty('closedAt');
    });
  });

  // ─── closeWithPayment (accepting payment) ──────────────────────────────────

  describe('closeWithPayment', () => {
    const dto = { paymentMethod: 'CASH' as const, clientRequestId: 'req-1' };

    beforeEach(() => {
      prisma.__tx.payment.create.mockResolvedValue({ id: 'payment-1', amount: 5000, paymentMethod: 'CASH', paymentDate: new Date(), createdAt: new Date() });
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(
        orderWith({ status: 'CLOSED_PAID', closedAt: new Date() }),
      );
      prisma.__tx.user.findUnique.mockResolvedValue({ firstName: 'A', lastName: 'B' });
    });

    it('closes an order that comes to nothing without recording a payment', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', total: 0, tableId: 'table-1' }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      // The till sends a placeholder method for these; it must not be validated or stored.
      paymentTypesService.exists.mockResolvedValue(false);

      await service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, { paymentMethod: 'NO_CHARGE', clientRequestId: 'req-1' });

      expect(prisma.__tx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'CLOSED_PAID', amountPaid: 0 }) }),
      );
      expect(prisma.__tx.payment.create).not.toHaveBeenCalled();
      // Everything else a close does still happens: stock comes off and the table is freed.
      expect(inventoryService.deductForOrder).toHaveBeenCalledWith(prisma.__tx, ORDER_ID, ORG_ID);
      expect(prisma.__tx.restaurantTable.update).toHaveBeenCalled();
    });

    it('links a Moniepoint payment that arrived just before and is waiting as "No matching order"', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', total: 5000 }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.__tx.moniepointUnreconciledTransfer.findMany.mockResolvedValue([{ id: 'transfer-1', transactionReference: 'mp-ref-1' }]);
      prisma.__tx.moniepointUnreconciledTransfer.updateMany.mockResolvedValue({ count: 1 });

      await service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, dto);

      expect(prisma.__tx.moniepointUnreconciledTransfer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ organizationId: ORG_ID, status: 'PENDING_REVIEW', matchReason: 'No matching order', amount: { gte: 4999, lte: 5001 } }),
        }),
      );
      expect(prisma.__tx.moniepointUnreconciledTransfer.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'transfer-1', status: 'PENDING_REVIEW' },
          data: expect.objectContaining({ status: 'RESOLVED', resolutionType: 'ORDER', resolvedOrderId: ORDER_ID }),
        }),
      );
      expect(prisma.__tx.payment.update).toHaveBeenCalledWith({ where: { id: 'payment-1' }, data: { moniepointReference: 'mp-ref-1' } });
    });

    it('leaves waiting transfers alone when two of them fit the amount', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', total: 5000 }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.__tx.moniepointUnreconciledTransfer.findMany.mockResolvedValue([
        { id: 'transfer-1', transactionReference: 'a' },
        { id: 'transfer-2', transactionReference: 'b' },
      ]);

      await service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, dto);

      expect(prisma.__tx.moniepointUnreconciledTransfer.updateMany).not.toHaveBeenCalled();
      expect(prisma.__tx.payment.update).not.toHaveBeenCalled();
    });

    it('does not look for a waiting transfer when the payment is wallet or Moniepoint money itself', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', total: 5000, customerId: 'c1' }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.__tx.payment.create.mockResolvedValue({ id: 'payment-1', amount: 5000, paymentMethod: 'MONIEPOINT_POS', paymentDate: new Date(), createdAt: new Date() });

      await service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, { paymentMethod: 'MONIEPOINT_POS' as never, clientRequestId: 'req-1' });

      expect(prisma.__tx.moniepointUnreconciledTransfer.findMany).not.toHaveBeenCalled();
    });

    it('credits loyalty after the payment that completes an order, and attaches what was earned to the response', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', total: 5000 }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      const earned = { customerId: 'c1', amount: 5000, lifetimeSpend: 105000, rewards: [{ ruleId: 'r1', name: 'Meal Reward', count: 1 }] };
      jest.mocked(creditOrderSpendSafe).mockResolvedValueOnce(earned);

      const res = await service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, dto);

      expect(creditOrderSpendSafe).toHaveBeenCalledWith(prisma, expect.anything(), ORDER_ID);
      expect(res).toMatchObject({ loyalty: earned });
    });

    it('does not credit loyalty on a partial payment (the order is not paid yet)', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', total: 5000 }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({ status: 'CLOSED_UNPAID' }));

      await service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, { ...dto, amount: 2000 });

      expect(creditOrderSpendSafe).not.toHaveBeenCalled();
    });

    it('still refuses a second payment on an order that has been paid in full', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'CLOSED_UNPAID', total: 5000, amountPaid: 5000 }));
      await expect(service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, dto)).rejects.toThrow('Order is already fully paid');
    });

    it('rejects closing a CANCELLED order', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'CANCELLED' }));
      await expect(service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, dto)).rejects.toThrow(BadRequestException);
    });

    it('accepts payment on a CLOSED_UNPAID order — the new "cashier finishes it" step', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'CLOSED_UNPAID' }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });

      await service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, dto);

      expect(prisma.__tx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: { in: expect.arrayContaining(['OPEN', 'CLOSED_UNPAID']) } }),
          data: expect.objectContaining({ status: 'CLOSED_PAID' }),
        }),
      );
      expect(prisma.__tx.payment.create).toHaveBeenCalled();
      expect(inventoryService.deductForOrder).toHaveBeenCalledWith(prisma.__tx, ORDER_ID, ORG_ID);
    });

    it('still closes+pays a plain OPEN order in one step (old single-step behavior unchanged)', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN' }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });

      await service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, dto);

      expect(prisma.__tx.payment.create).toHaveBeenCalled();
      expect(inventoryService.deductForOrder).toHaveBeenCalled();
    });

    it('rejects a paymentMethod that is not an active PaymentType for the org', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN' }));
      paymentTypesService.exists.mockResolvedValue(false);

      await expect(
        service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, { ...dto, paymentMethod: 'CRYPTO' }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.__tx.payment.create).not.toHaveBeenCalled();
    });
  });

  // ─── reassignPayment (wallet payment misattribution correction) ────────────

  describe('reassignPayment', () => {
    const FROM_CUSTOMER_ID = 'customer-a';
    const TO_CUSTOMER_ID = 'customer-b';
    const dto = {
      toCustomerId: TO_CUSTOMER_ID,
      reason: 'Cashier had the wrong customer selected',
      clientRequestId: 'req-reassign-1',
    };

    function walletDebitWith(overrides: object) {
      return {
        id: 'wallet-txn-1',
        organizationId: ORG_ID,
        customerId: FROM_CUSTOMER_ID,
        orderId: ORDER_ID,
        type: 'ORDER_DEBIT',
        amount: -5000,
        paymentId: 'payment-old-1',
        ...overrides,
      };
    }

    beforeEach(() => {
      prisma.__tx.order.findFirst.mockResolvedValue(orderWith({ customerId: FROM_CUSTOMER_ID }));
      prisma.__tx.customer.findFirst.mockResolvedValue({ id: TO_CUSTOMER_ID, organizationId: ORG_ID });
      prisma.__tx.walletTransaction.findMany.mockResolvedValue([walletDebitWith({})]);
      prisma.__tx.payment.findFirst.mockResolvedValue({ id: 'payment-old-1', amount: 5000, paymentMethod: 'WALLET', notes: null });
      prisma.__tx.payment.update.mockImplementation(async ({ where }: { where: { id: string } }) => ({ id: where.id }));
      prisma.__tx.payment.create.mockResolvedValue({ id: 'payment-new-1', amount: 5000, paymentMethod: 'WALLET' });
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({ customerId: TO_CUSTOMER_ID }));
    });

    it('throws NotFoundException when the order does not exist', async () => {
      prisma.__tx.order.findFirst.mockResolvedValue(null);
      await expect(service.reassignPayment(ORG_ID, ORDER_ID, USER_ID, dto)).rejects.toThrow(NotFoundException);
    });

    it('rejects an order with no customer to reassign the payment from', async () => {
      prisma.__tx.order.findFirst.mockResolvedValue(orderWith({ customerId: null }));
      await expect(service.reassignPayment(ORG_ID, ORDER_ID, USER_ID, dto)).rejects.toThrow(BadRequestException);
    });

    it('rejects reassigning to the customer the order is already attributed to', async () => {
      prisma.__tx.order.findFirst.mockResolvedValue(orderWith({ customerId: TO_CUSTOMER_ID }));
      await expect(service.reassignPayment(ORG_ID, ORDER_ID, USER_ID, dto)).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException when the target customer does not exist', async () => {
      prisma.__tx.customer.findFirst.mockResolvedValue(null);
      await expect(service.reassignPayment(ORG_ID, ORDER_ID, USER_ID, dto)).rejects.toThrow(NotFoundException);
    });

    it('rejects an order that was never paid from a wallet', async () => {
      prisma.__tx.walletTransaction.findMany.mockResolvedValue([]);
      await expect(service.reassignPayment(ORG_ID, ORDER_ID, USER_ID, dto)).rejects.toThrow(BadRequestException);
      expect(walletService.credit).not.toHaveBeenCalled();
    });

    it('rejects an order with more than one wallet charge against the current customer', async () => {
      prisma.__tx.walletTransaction.findMany.mockResolvedValue([walletDebitWith({}), walletDebitWith({ id: 'wallet-txn-2' })]);
      await expect(service.reassignPayment(ORG_ID, ORDER_ID, USER_ID, dto)).rejects.toThrow(BadRequestException);
      expect(walletService.credit).not.toHaveBeenCalled();
    });

    it('refunds the original customer, re-attributes the order, and charges the correct customer', async () => {
      const result = await service.reassignPayment(ORG_ID, ORDER_ID, USER_ID, dto);

      // 1. The wrongly-charged customer is refunded the exact debited amount, referencing the
      // original debit for audit purposes.
      expect(walletService.credit).toHaveBeenCalledWith(
        prisma.__tx,
        ORG_ID,
        FROM_CUSTOMER_ID,
        USER_ID,
        expect.objectContaining({
          amount: 5000,
          type: 'REFUND',
          orderId: ORDER_ID,
          paymentId: 'payment-old-1',
          reference: 'wallet-txn-1',
        }),
      );

      // 2. The order is re-attributed to the correct customer.
      expect(prisma.__tx.order.update).toHaveBeenCalledWith({
        where: { id: ORDER_ID },
        data: { customerId: TO_CUSTOMER_ID },
      });

      // 3. The order keeps its one payment row (noted), and the correct customer is charged
      // against it — no second payment, so payment totals count the order once.
      expect(prisma.__tx.payment.findFirst).toHaveBeenCalledWith({
        where: { id: 'payment-old-1', orderId: ORDER_ID, organizationId: ORG_ID },
      });
      expect(prisma.__tx.payment.update).toHaveBeenCalledWith({
        where: { id: 'payment-old-1' },
        data: { notes: `Payment reassigned from another customer: ${dto.reason}` },
      });
      expect(prisma.__tx.payment.create).not.toHaveBeenCalled();
      expect(walletService.debit).toHaveBeenCalledWith(
        prisma.__tx,
        ORG_ID,
        TO_CUSTOMER_ID,
        USER_ID,
        expect.objectContaining({
          amount: 5000,
          type: 'ORDER_DEBIT',
          orderId: ORDER_ID,
          paymentId: 'payment-old-1',
          notes: dto.reason,
        }),
      );

      expect(result).toMatchObject({ customerId: TO_CUSTOMER_ID });
    });

    it('keeps an existing payment note and adds the reassignment under it', async () => {
      prisma.__tx.payment.findFirst.mockResolvedValue({ id: 'payment-old-1', notes: 'Paid at the bar' });

      await service.reassignPayment(ORG_ID, ORDER_ID, USER_ID, dto);

      expect(prisma.__tx.payment.update).toHaveBeenCalledWith({
        where: { id: 'payment-old-1' },
        data: { notes: `Paid at the bar\nPayment reassigned from another customer: ${dto.reason}` },
      });
    });

    it('records a payment only when the original payment row cannot be found', async () => {
      prisma.__tx.payment.findFirst.mockResolvedValue(null);

      await service.reassignPayment(ORG_ID, ORDER_ID, USER_ID, dto);

      expect(prisma.__tx.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ orderId: ORDER_ID, amount: 5000, paymentMethod: 'WALLET' }) }),
      );
      expect(walletService.debit).toHaveBeenCalledWith(
        prisma.__tx,
        ORG_ID,
        TO_CUSTOMER_ID,
        USER_ID,
        expect.objectContaining({ paymentId: 'payment-new-1' }),
      );
    });

    it('rolls back the whole correction when the correct customer lacks balance/credit to cover it', async () => {
      walletService.debit.mockRejectedValue(
        new BadRequestException('This customer does not have enough wallet balance or approved credit to cover this payment'),
      );

      await expect(service.reassignPayment(ORG_ID, ORDER_ID, USER_ID, dto)).rejects.toThrow(BadRequestException);

      // The refund and re-attribution were attempted before the failing debit — a real
      // transaction rolls all of this back atomically, which this unit test can't observe
      // directly (the tx mock has no rollback semantics), but it documents the ordering: the
      // failure happens on step 3, after steps 1 and 2 already ran within the same tx.
      expect(walletService.credit).toHaveBeenCalled();
      expect(prisma.__tx.order.update).toHaveBeenCalled();
    });
  });

  // ─── updateItemStatus ──────────────────────────────────────────────────────

  describe('updateItemStatus', () => {
    it('rejects moving an item back out of SERVED (stock was already deducted on serve)', async () => {
      prisma.order.findFirst.mockResolvedValue(
        orderWith({ items: [{ id: 'item-1', status: 'SERVED', menuItemId: 'menu-1', quantity: 1 }] }),
      );

      await expect(service.updateItemStatus(ORG_ID, ORDER_ID, 'item-1', { status: 'PASS' })).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('still allows a forward move into SERVED', async () => {
      (inventoryService as unknown as { deductRecipeForOrderItem: jest.Mock }).deductRecipeForOrderItem = jest.fn();
      prisma.order.findFirst.mockResolvedValue(
        orderWith({ items: [{ id: 'item-1', status: 'PASS', menuItemId: 'menu-1', quantity: 1 }] }),
      );

      await service.updateItemStatus(ORG_ID, ORDER_ID, 'item-1', { status: 'SERVED' });

      expect(prisma.__tx.orderItem.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'item-1' }, data: expect.objectContaining({ status: 'SERVED' }) }),
      );
    });
  });

  // ─── mergeOrders ───────────────────────────────────────────────────────────

  describe('mergeOrders', () => {
    it('marks the source order MERGED rather than CANCELLED', async () => {
      prisma.order.findFirst.mockImplementation(({ where }: { where: { id: string } }) =>
        Promise.resolve(orderWith({ id: where.id, amountPaid: 0, discountAmount: 0, notes: null })),
      );
      prisma.organization.findUniqueOrThrow.mockResolvedValue({ id: ORG_ID });
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      (prisma.__tx.orderItem as unknown as { updateMany: jest.Mock }).updateMany = jest.fn();
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({}));

      await service.mergeOrders(ORG_ID, ORDER_ID, 'order-source-1');

      expect(prisma.__tx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'order-source-1' }),
          data: expect.objectContaining({ status: 'MERGED' }),
        }),
      );
    });
  });
  // ─── waiters keep to their own tables ────────────────────────────────────────

  describe('assertWaiterOwnsOrder', () => {
    const WAITER = { id: 'w1', organizationId: ORG_ID, roles: ['WAITER'] };
    const setting = (on: boolean) => {
      (prisma.organization as unknown as { findUnique: jest.Mock }).findUnique = jest
        .fn()
        .mockResolvedValue({ waitersOwnTablesOnly: on });
    };
    const ownedBy = (waiterId: string | null, createdById: string) =>
      prisma.order.findFirst.mockResolvedValue({
        tableId: 't1',
        waiterId,
        createdById,
        waiter: waiterId ? { firstName: 'Ngozi' } : null,
        createdBy: { firstName: 'Tunde' },
      });

    it('does nothing while the setting is off', async () => {
      setting(false);
      await expect(service.assertWaiterOwnsOrder(WAITER, ORDER_ID)).resolves.toBeNull();
      expect(prisma.order.findFirst).not.toHaveBeenCalled();
    });

    it('does not hold a cashier or above to it', async () => {
      setting(true);
      await expect(service.assertWaiterOwnsOrder({ ...WAITER, roles: ['CASHIER'] }, ORDER_ID)).resolves.toBeNull();
    });

    it("refuses another waiter's order, naming them", async () => {
      setting(true);
      ownedBy('w2', 'w2');
      await expect(service.assertWaiterOwnsOrder(WAITER, ORDER_ID)).rejects.toThrow("This is Ngozi's table");
    });

    it('lets the waiter work their own order and returns its table', async () => {
      setting(true);
      ownedBy('w1', 'someone');
      await expect(service.assertWaiterOwnsOrder(WAITER, ORDER_ID)).resolves.toEqual({ tableId: 't1' });
    });

    it('falls back to who placed the order when no waiter is set', async () => {
      setting(true);
      ownedBy(null, 'w1');
      await expect(service.assertWaiterOwnsOrder(WAITER, ORDER_ID)).resolves.toEqual({ tableId: 't1' });
      ownedBy(null, 'cashier-1');
      await expect(service.assertWaiterOwnsOrder(WAITER, ORDER_ID)).rejects.toThrow("This is Tunde's table");
    });
  });

  // ─── moving an order onto a table ────────────────────────────────────────────

  describe('setSource onto a table', () => {
    beforeEach(() => {
      orderTypesService.requiresTable.mockResolvedValue(true);
      (prisma as unknown as { restaurantTable: { findFirst: jest.Mock } }).restaurantTable = {
        findFirst: jest.fn().mockResolvedValue({ id: 'table-2', name: 'T2' }),
      };
      prisma.order.findFirst.mockResolvedValue(orderWith({ tableId: 'table-1' }));
      prisma.__tx.order.update.mockResolvedValue(orderWith({ tableId: 'table-2' }));
    });

    it('refuses a table that already has an open order', async () => {
      prisma.__tx.order.findFirst.mockResolvedValue({ id: 'someone-elses-order' });
      await expect(service.setSource(ORG_ID, ORDER_ID, { source: 'Dine In', tableId: 'table-2' })).rejects.toThrow(
        'T2 already has an open order',
      );
      expect(prisma.__tx.order.update).not.toHaveBeenCalled();
    });

    it('moves the order when the table is free', async () => {
      prisma.__tx.order.findFirst.mockResolvedValue(null);
      await service.setSource(ORG_ID, ORDER_ID, { source: 'Dine In', tableId: 'table-2' });
      expect(prisma.__tx.order.update).toHaveBeenCalled();
    });

    it('does not check when the order stays on its own table', async () => {
      await service.setSource(ORG_ID, ORDER_ID, { source: 'Dine In', tableId: 'table-1' });
      expect(prisma.__tx.order.findFirst).not.toHaveBeenCalled();
    });
  });

  // ─── setCustomer on a paid order (loyalty spend moves with the order) ────────

  describe('setCustomer on a paid order', () => {
    const WAITER = { id: 'user-waiter-1', roles: ['WAITER'] };
    const OLD = 'customer-old';
    const NEW = 'customer-new';
    const paid = (extra: object = {}) => orderWith({ status: 'CLOSED_PAID', customerId: OLD, closedAt: new Date(), ...extra });

    beforeEach(() => {
      prisma.customer.findFirst.mockResolvedValue({ id: NEW });
      prisma.order.update.mockResolvedValue(paid({ customerId: NEW }));
      prisma.organization.findUniqueOrThrow.mockResolvedValue({ loyaltyEnabled: true, shiftStartTime: '00:00', shiftEndTime: '23:59' });
    });

    it('when loyalty is off, changes the customer as before with no approval and no loyalty work', async () => {
      prisma.order.findFirst.mockResolvedValue(paid());
      prisma.organization.findUniqueOrThrow.mockResolvedValue({ loyaltyEnabled: false, shiftStartTime: '00:00', shiftEndTime: '23:59' });
      await service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW }, WAITER);
      expect(prisma.order.update).toHaveBeenCalled();
      expect(reverseOrderSpend).not.toHaveBeenCalled();
      expect(creditOrderSpendSafe).not.toHaveBeenCalled();
    });

    it('needs a reason', async () => {
      prisma.order.findFirst.mockResolvedValue(paid());
      await expect(service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW }, SUPERVISOR)).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'REASON_REQUIRED' }),
      });
      expect(prisma.order.update).not.toHaveBeenCalled();
    });

    it('needs a supervisor — a waiter without a PIN is refused', async () => {
      prisma.order.findFirst.mockResolvedValue(paid());
      await expect(service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW, reason: 'Forgot number' }, WAITER)).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'APPROVAL_REQUIRED' }),
      });
      expect(prisma.order.update).not.toHaveBeenCalled();
    });

    it('is refused once the business day has ended', async () => {
      prisma.order.findFirst.mockResolvedValue(paid({ closedAt: new Date(Date.now() - 2 * 86_400_000) }));
      await expect(service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW, reason: 'Forgot number' }, SUPERVISOR)).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'PAID_ORDER_LOCKED' }),
      });
      expect(prisma.order.update).not.toHaveBeenCalled();
    });

    it('a supervisor moves the order and its spend: reversed off the old customer, credited to the new, with the reason', async () => {
      prisma.order.findFirst.mockResolvedValue(paid());
      await service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW, reason: 'Forgot number' }, SUPERVISOR);
      expect(reverseOrderSpend).toHaveBeenCalledWith(prisma, ORDER_ID, OLD, { actorId: SUPERVISOR.id, note: 'Forgot number' });
      expect(creditOrderSpendSafe).toHaveBeenCalledWith(prisma, expect.anything(), ORDER_ID, { force: true, actorId: SUPERVISOR.id, note: 'Forgot number' });
    });

    it('attaching a customer to a paid order that had none only credits', async () => {
      prisma.order.findFirst.mockResolvedValue(paid({ customerId: null }));
      await service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW, reason: 'Forgot number' }, SUPERVISOR);
      expect(reverseOrderSpend).not.toHaveBeenCalled();
      expect(creditOrderSpendSafe).toHaveBeenCalled();
    });

    describe('just after an auto-reconciled close', () => {
      const MINUTE = 60_000;
      beforeEach(() => {
        prisma.payment.count.mockResolvedValue(1);
        prisma.organization.findUniqueOrThrow.mockResolvedValue({
          loyaltyEnabled: true,
          attachCustomerAfterAutoClose: true,
          shiftStartTime: '00:00',
          shiftEndTime: '23:59',
        });
      });

      it('does nothing special when the org has not turned the setting on', async () => {
        prisma.organization.findUniqueOrThrow.mockResolvedValue({
          loyaltyEnabled: true,
          attachCustomerAfterAutoClose: false,
          shiftStartTime: '00:00',
          shiftEndTime: '23:59',
        });
        prisma.order.findFirst.mockResolvedValue(paid({ customerId: null, closedAt: new Date(Date.now() - 2 * MINUTE) }));
        await expect(service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW }, WAITER)).rejects.toMatchObject({
          response: expect.objectContaining({ code: 'REASON_REQUIRED' }),
        });
        expect(prisma.order.update).not.toHaveBeenCalled();
      });

      it('lets a waiter name the guest with no reason or PIN, and credits the spend', async () => {
        prisma.order.findFirst.mockResolvedValue(paid({ customerId: null, closedAt: new Date(Date.now() - 2 * MINUTE) }));
        await service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW }, WAITER);
        expect(prisma.order.update).toHaveBeenCalled();
        expect(reverseOrderSpend).not.toHaveBeenCalled();
        expect(creditOrderSpendSafe).toHaveBeenCalledWith(prisma, expect.anything(), ORDER_ID, {
          force: true,
          actorId: WAITER.id,
          note: expect.stringContaining('auto-reconciled'),
        });
      });

      it('is refused after the window, falling back to the reason and supervisor gate', async () => {
        prisma.order.findFirst.mockResolvedValue(paid({ customerId: null, closedAt: new Date(Date.now() - 6 * MINUTE) }));
        await expect(service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW }, WAITER)).rejects.toMatchObject({
          response: expect.objectContaining({ code: 'REASON_REQUIRED' }),
        });
        expect(prisma.order.update).not.toHaveBeenCalled();
      });

      it('does not apply when the payment was not auto-recorded (cash, manual assignment)', async () => {
        prisma.payment.count.mockResolvedValue(0);
        prisma.order.findFirst.mockResolvedValue(paid({ customerId: null, closedAt: new Date(Date.now() - 2 * MINUTE) }));
        await expect(service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW }, WAITER)).rejects.toMatchObject({
          response: expect.objectContaining({ code: 'REASON_REQUIRED' }),
        });
        expect(prisma.order.update).not.toHaveBeenCalled();
      });

      it('does not apply to swapping a member already on the order', async () => {
        prisma.order.findFirst.mockResolvedValue(paid({ customerId: OLD, closedAt: new Date(Date.now() - 2 * MINUTE) }));
        await expect(service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW }, WAITER)).rejects.toMatchObject({
          response: expect.objectContaining({ code: 'REASON_REQUIRED' }),
        });
        expect(prisma.order.update).not.toHaveBeenCalled();
      });
    });

    it('is not gated while the order is still open', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', customerId: null }));
      await service.setCustomer(ORG_ID, ORDER_ID, { customerId: NEW }, WAITER);
      expect(prisma.order.update).toHaveBeenCalled();
      expect(creditOrderSpendSafe).not.toHaveBeenCalled();
    });
  });
  // ─── redeemReward (a member's earned reward goes on the order at ₦0) ─────────

  describe('redeemReward', () => {
    const CUSTOMER = 'customer-member';
    const REWARD = 'reward-1';
    const MENU_ITEM = 'menu-salad';
    const WAITER = { id: 'user-waiter-1', roles: ['WAITER'] };
    const dto = { rewardId: REWARD, menuItemId: MENU_ITEM };
    const futureDate = () => new Date(Date.now() + 86_400_000);

    function rewardWith(overrides: object = {}) {
      return {
        id: REWARD,
        customerId: CUSTOMER,
        ruleId: 'rule-1',
        status: 'AVAILABLE',
        expiresAt: futureDate(),
        rule: { id: 'rule-1', name: 'Meal Reward', maxPerOrder: 1, foodCost: 2700, items: [{ menuItemId: MENU_ITEM }] },
        ...overrides,
      };
    }

    beforeEach(() => {
      Object.assign(prisma, {
        loyaltyReward: { findFirst: jest.fn().mockResolvedValue(rewardWith()) },
        menuItem: { findMany: jest.fn(), findFirst: jest.fn().mockResolvedValue({ id: MENU_ITEM, name: 'Smoked Chicken Salad', price: 6000, isAvailable: true }) },
        orderItem: { count: jest.fn().mockResolvedValue(0) },
      });
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', customerId: CUSTOMER }));
      prisma.organization.findUniqueOrThrow.mockResolvedValue({ loyaltyEnabled: true });
      prisma.__tx.loyaltyReward.updateMany.mockResolvedValue({ count: 1 });
      prisma.__tx.orderItem.create.mockResolvedValue({ id: 'item-new' });
      prisma.__tx.order.update.mockResolvedValue(orderWith({ customerId: CUSTOMER, items: [{ id: 'item-new', menuItemId: MENU_ITEM, itemName: 'Smoked Chicken Salad' }] }));
    });

    it('claims the reward and adds the chosen item at ₦0, with the price and food cost recorded for reporting', async () => {
      await service.redeemReward(ORG_ID, ORDER_ID, dto, WAITER);
      expect(prisma.__tx.loyaltyReward.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: REWARD, status: 'AVAILABLE' }),
          data: expect.objectContaining({ status: 'REDEEMED', redeemedOrderId: ORDER_ID, redeemedById: WAITER.id, redeemedMenuPrice: 6000, redeemedFoodCost: 2700 }),
        }),
      );
      expect(prisma.__tx.orderItem.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ orderId: ORDER_ID, menuItemId: MENU_ITEM, quantity: 1, unitPrice: 0, amount: 0, loyaltyRewardId: REWARD }),
      });
    });

    it('refuses a reward that was claimed in the meantime (two devices, one reward)', async () => {
      prisma.__tx.loyaltyReward.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.redeemReward(ORG_ID, ORDER_ID, dto, WAITER)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'REWARD_UNAVAILABLE' }) });
      expect(prisma.__tx.orderItem.create).not.toHaveBeenCalled();
    });

    it.each([
      ['an already-used reward', { status: 'REDEEMED' }, 'REWARD_UNAVAILABLE'],
      ['an expired reward', { expiresAt: new Date(Date.now() - 1000) }, 'REWARD_UNAVAILABLE'],
      ["another customer's reward", { customerId: 'someone-else' }, 'REWARD_WRONG_CUSTOMER'],
    ])('refuses %s', async (_label, override, code) => {
      (prisma as any).loyaltyReward.findFirst.mockResolvedValue(rewardWith(override));
      await expect(service.redeemReward(ORG_ID, ORDER_ID, dto, WAITER)).rejects.toMatchObject({ response: expect.objectContaining({ code }) });
    });

    it('refuses an item the reward cannot be used for', async () => {
      await expect(service.redeemReward(ORG_ID, ORDER_ID, { ...dto, menuItemId: 'menu-steak' }, WAITER)).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'REWARD_ITEM_NOT_ELIGIBLE' }),
      });
    });

    it('enforces the most-per-order limit', async () => {
      (prisma as any).orderItem.count.mockResolvedValue(1);
      await expect(service.redeemReward(ORG_ID, ORDER_ID, dto, WAITER)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'REWARD_LIMIT' }) });
    });

    it('needs a customer on the order, an open order, and loyalty switched on', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', customerId: null }));
      await expect(service.redeemReward(ORG_ID, ORDER_ID, dto, WAITER)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'REWARD_NO_CUSTOMER' }) });
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'CLOSED_PAID', customerId: CUSTOMER }));
      await expect(service.redeemReward(ORG_ID, ORDER_ID, dto, WAITER)).rejects.toThrow(BadRequestException);
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', customerId: CUSTOMER }));
      prisma.organization.findUniqueOrThrow.mockResolvedValue({ loyaltyEnabled: false });
      await expect(service.redeemReward(ORG_ID, ORDER_ID, dto, WAITER)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'LOYALTY_OFF' }) });
    });
  });
  // ─── member discount (loyalty members only, preset rule, no PIN) ─────────────

  describe('member discount', () => {
    const WAITER = { id: 'user-waiter-1', roles: ['WAITER'] };
    const hallLine = (amount: number, extra: object = {}) => ({ id: 'i1', menuItemId: 'hall', amount, loyaltyRewardId: null, menuItem: { categories: [] }, ...extra });
    const eventRule = { ratePct: 7.5, menuItemIds: ['hall'], categoryIds: [] as string[] };
    const org = { loyaltyEnabled: true, taxRate: 7.5, entertainmentTaxRate: 0, serviceChargeRate: 10 };

    function open(extra: object = {}) {
      return orderWith({ status: 'OPEN', customerId: 'c1', subtotal: 100000, discountAmount: 0, memberDiscountAmount: 0, vatApplied: true, entertainmentTaxApplied: false, serviceChargeApplied: true, items: [hallLine(100000)], ...extra });
    }

    beforeEach(() => {
      Object.assign(prisma, { memberDiscount: { findMany: jest.fn().mockResolvedValue([eventRule]) } });
      prisma.organization.findUniqueOrThrow.mockResolvedValue(org);
      prisma.customer.findFirst.mockResolvedValue({ isMember: true });
      prisma.order.findFirst.mockResolvedValue(open());
      prisma.order.update.mockResolvedValue(open());
    });

    it('takes the preset percentage off the qualifying lines with no PIN, and recomputes the charges on what is left', async () => {
      await service.applyMemberDiscount(ORG_ID, ORDER_ID, WAITER);
      expect(prisma.order.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            discountType: 'FIXED',
            discountAmount: 7500,
            memberDiscountAmount: 7500,
            discountReason: 'Member discount',
            vatAmount: 6937.5, // 7.5% of 92,500
            serviceChargeAmount: 9250,
            total: 92500 + 6937.5 + 9250,
          }),
        }),
      );
      expect(prisma.user.findMany).not.toHaveBeenCalled(); // no PIN lookup
    });

    it.each([
      ['no customer on the order', { customerId: null }, 'NOT_A_MEMBER'],
      ['nothing that qualifies', { items: [hallLine(5000, { menuItemId: 'jollof' })] }, 'NO_ELIGIBLE_ITEMS'],
    ])('refuses with %s', async (_label, override, code) => {
      prisma.order.findFirst.mockResolvedValue(open(override));
      await expect(service.applyMemberDiscount(ORG_ID, ORDER_ID, WAITER)).rejects.toMatchObject({ response: expect.objectContaining({ code }) });
      expect(prisma.order.update).not.toHaveBeenCalled();
    });

    it('refuses a customer who is not a member, and when loyalty is off', async () => {
      prisma.customer.findFirst.mockResolvedValue({ isMember: false });
      await expect(service.applyMemberDiscount(ORG_ID, ORDER_ID, WAITER)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'NOT_A_MEMBER' }) });
      prisma.customer.findFirst.mockResolvedValue({ isMember: true });
      prisma.organization.findUniqueOrThrow.mockResolvedValue({ ...org, loyaltyEnabled: false });
      await expect(service.applyMemberDiscount(ORG_ID, ORDER_ID, WAITER)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'LOYALTY_OFF' }) });
    });

    it('refuses once a payment has been recorded', async () => {
      prisma.order.findFirst.mockResolvedValue(open({ amountPaid: 500 }));
      await expect(service.applyMemberDiscount(ORG_ID, ORDER_ID, WAITER)).rejects.toThrow('payment recorded');
    });

    it('applying it again refreshes the member share rather than adding to it', async () => {
      prisma.order.findFirst.mockResolvedValue(open({ discountAmount: 7500, memberDiscountAmount: 7500, discountReason: 'Member discount' }));
      await service.applyMemberDiscount(ORG_ID, ORDER_ID, WAITER);
      expect(prisma.order.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ discountAmount: 7500, memberDiscountAmount: 7500 }) }));
    });

    it('stacking on a manual discount needs a supervisor: a waiter without a PIN is refused', async () => {
      prisma.order.findFirst.mockResolvedValue(open({ discountAmount: 5000, discountReason: 'Manager comp' }));
      await expect(service.applyMemberDiscount(ORG_ID, ORDER_ID, WAITER)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'APPROVAL_REQUIRED' }) });
      expect(prisma.order.update).not.toHaveBeenCalled();
    });

    it('a supervisor stacks both: the manual 5,000 plus the member 7,500, with the reasons joined', async () => {
      prisma.order.findFirst.mockResolvedValue(open({ discountAmount: 5000, discountReason: 'Manager comp' }));
      await service.applyMemberDiscount(ORG_ID, ORDER_ID, SUPERVISOR);
      expect(prisma.order.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ discountAmount: 12500, memberDiscountAmount: 7500, discountReason: 'Manager comp + Member discount' }) }),
      );
    });

    it('removing it leaves a manual discount in place, and clears everything when there was none', async () => {
      prisma.order.findFirst.mockResolvedValue(open({ discountAmount: 12500, memberDiscountAmount: 7500, discountReason: 'Manager comp + Member discount' }));
      await service.removeMemberDiscount(ORG_ID, ORDER_ID);
      expect(prisma.order.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ discountAmount: 5000, memberDiscountAmount: 0, discountReason: 'Manager comp' }) }),
      );
      prisma.order.findFirst.mockResolvedValue(open({ discountAmount: 7500, memberDiscountAmount: 7500, discountReason: 'Member discount' }));
      await service.removeMemberDiscount(ORG_ID, ORDER_ID);
      expect(prisma.order.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ discountAmount: 0, memberDiscountAmount: 0, discountReason: null }) }),
      );
    });

    it('has nothing to remove when the order carries no member discount', async () => {
      await expect(service.removeMemberDiscount(ORG_ID, ORDER_ID)).rejects.toThrow('no member discount');
    });

    it('an order with a member discount cannot be moved to another customer', async () => {
      prisma.order.findFirst.mockResolvedValue(open({ discountAmount: 7500, memberDiscountAmount: 7500 }));
      prisma.customer.findFirst.mockResolvedValue({ id: 'c2' });
      await expect(service.setCustomer(ORG_ID, ORDER_ID, { customerId: 'c2' }, WAITER)).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'ORDER_HAS_MEMBER_DISCOUNT' }),
      });
    });
  });

  describe('discount to a final total', () => {
    const org = { taxRate: 7.5, entertainmentTaxRate: 0, serviceChargeRate: 2.5 };
    const arrange = () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ subtotal: 1627900, vatApplied: true, serviceChargeApplied: true }));
      prisma.organization.findUniqueOrThrow.mockResolvedValue(org);
    };

    it('saves a fixed discount that makes the order come to exactly the figure asked for', async () => {
      arrange();
      await service.applyDiscount(ORG_ID, ORDER_ID, SUPERVISOR, { discountType: 'TARGET_TOTAL', value: 1500000, reason: 'Agreed price' } as never);
      expect(prisma.order.update.mock.calls[0][0].data).toMatchObject({
        discountType: 'FIXED',
        discountAmount: 264263.64,
        total: 1500000,
      });
    });

    it('refuses a total that is not lower than the bill', async () => {
      arrange();
      await expect(
        service.applyDiscount(ORG_ID, ORDER_ID, SUPERVISOR, { discountType: 'TARGET_TOTAL', value: 1800000, reason: 'x' } as never),
      ).rejects.toThrow(/lower than the bill/);
      expect(prisma.order.update).not.toHaveBeenCalled();
    });
  });

  describe('delivery fee', () => {
    const org = { taxRate: 7.5, entertainmentTaxRate: 0, serviceChargeRate: 0 };

    it('survives a discount, which only ever comes off the food', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ subtotal: 10000, deliveryFee: 3500, vatApplied: true }));
      prisma.organization.findUniqueOrThrow.mockResolvedValue(org);
      await service.applyDiscount(ORG_ID, ORDER_ID, SUPERVISOR, { discountType: 'FIXED', value: 1000, reason: 'Regular' } as never);
      expect(prisma.order.update.mock.calls[0][0].data).toMatchObject({ vatAmount: 675, total: 13175 });
    });

    it('is added untaxed to an open order', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ total: 10750, deliveryFee: 0 }));
      prisma.deliveryArea.findFirst.mockResolvedValue({ id: 'a1', name: 'Gwarinpa', price: 3500 });
      prisma.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.order.findUniqueOrThrow.mockResolvedValue(orderWith({ source: 'Takeaway' }));
      await service.setDelivery(ORG_ID, ORDER_ID, { areaId: 'a1' }, { id: USER_ID, roles: ['WAITER'] });
      expect(prisma.order.updateMany.mock.calls[0][0].data).toMatchObject({ deliveryFee: 3500, deliveryAreaName: 'Gwarinpa', total: 14250 });
    });

    it('needs approval to take off again', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ total: 14250, deliveryFee: 3500 }));
      await expect(service.setDelivery(ORG_ID, ORDER_ID, {}, { id: USER_ID, roles: ['WAITER'] })).rejects.toThrow();
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
    });

    it('cannot change once money is on the order', async () => {
      prisma.order.findFirst.mockResolvedValue(orderWith({ amountPaid: 100 }));
      await expect(service.setDelivery(ORG_ID, ORDER_ID, {}, SUPERVISOR)).rejects.toThrow(/payment recorded/);
    });
  });

  describe('credit sales that need approval', () => {
    const CASHIER_ROLES = ['CASHIER'];
    const dto = { paymentMethod: 'WALLET', clientRequestId: 'req-credit' };
    const approvalPassedToWallet = () => walletService.debit.mock.calls[0][4];

    const arrange = ({ on = true, balance = 0, limit = 10000 } = {}) => {
      prisma.organization.findUnique.mockResolvedValue({ creditSaleApproval: on });
      prisma.customer.findFirst.mockResolvedValue({ walletBalance: balance, creditLimit: limit });
      prisma.order.findFirst.mockResolvedValue(orderWith({ status: 'OPEN', total: 5000, amountPaid: 0, customerId: 'c1' }));
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.__tx.payment.create.mockResolvedValue({ id: 'payment-1' });
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(orderWith({ status: 'CLOSED_UNPAID' }));
    };

    it('asks a cashier for a PIN before charging', async () => {
      arrange();
      await expect(service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, dto, CASHIER_ROLES)).rejects.toThrow(/approve this with their PIN/);
      expect(walletService.debit).not.toHaveBeenCalled();
    });

    it('lets a supervisor approve their own sale, and records them', async () => {
      arrange();
      await service.closeWithPayment(ORG_ID, ORDER_ID, SUPERVISOR.id, dto, SUPERVISOR.roles);
      expect(approvalPassedToWallet()).toMatchObject({ requireCreditApproval: true, approvedById: SUPERVISOR.id });
    });

    it('asks nothing when the wallet already covers the sale', async () => {
      arrange({ balance: 8000 });
      await service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, dto, CASHIER_ROLES);
      expect(approvalPassedToWallet().approvedById).toBeUndefined();
    });

    it('asks nothing when the organisation has not turned it on', async () => {
      arrange({ on: false });
      await service.closeWithPayment(ORG_ID, ORDER_ID, USER_ID, dto, CASHIER_ROLES);
      expect(approvalPassedToWallet()).not.toHaveProperty('requireCreditApproval');
    });
  });
});
