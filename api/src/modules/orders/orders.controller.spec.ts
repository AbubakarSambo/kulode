import { OrdersController } from './orders.controller';

describe('OrdersController.create — waiter defaulting', () => {
  const create = jest.fn().mockResolvedValue({});
  // Only ordersService.create is exercised; the other collaborators are irrelevant here.
  const controller = new (OrdersController as any)({ create });
  const user = (roles: string[]) => ({ id: 'u1', organizationId: 'org1', roles });

  beforeEach(() => create.mockClear());

  it('assigns the waiter/cashier ringing the order up as its waiter', () => {
    controller.create({ items: [] }, user(['WAITER']));
    expect(create).toHaveBeenCalledWith('org1', 'u1', expect.objectContaining({ waiterId: 'u1' }));
    controller.create({ items: [] }, user(['CASHIER']));
    expect(create).toHaveBeenLastCalledWith('org1', 'u1', expect.objectContaining({ waiterId: 'u1' }));
  });

  it('leaves the order unassigned when a manager/admin places it', () => {
    controller.create({ items: [] }, user(['MANAGER']));
    expect(create.mock.calls[0][2].waiterId).toBeUndefined();
  });

  it('keeps an explicit waiterId', () => {
    controller.create({ items: [], waiterId: 'w9' }, user(['WAITER']));
    expect(create).toHaveBeenCalledWith('org1', 'u1', expect.objectContaining({ waiterId: 'w9' }));
  });
});

describe('OrdersController — waiters keep to their own tables', () => {
  const svc = {
    assertWaiterOwnsOrder: jest.fn(),
    setWaiter: jest.fn().mockResolvedValue({}),
    setSource: jest.fn().mockResolvedValue({}),
    moveItems: jest.fn().mockResolvedValue({}),
  };
  const controller = new (OrdersController as any)(svc);
  const waiter = { id: 'w1', organizationId: 'org1', roles: ['WAITER'] };

  beforeEach(() => jest.clearAllMocks());

  describe('when the waiter is held to their own tables (own order on T1)', () => {
    beforeEach(() => svc.assertWaiterOwnsOrder.mockResolvedValue({ tableId: 't1' }));

    it('refuses changing the waiter', async () => {
      await expect(controller.setWaiter(waiter, 'o1', { waiterId: 'w2' })).rejects.toThrow('for a cashier or supervisor');
      expect(svc.setWaiter).not.toHaveBeenCalled();
    });

    it('refuses moving the order to another table or off its table, but allows a change in place', async () => {
      await expect(controller.setSource(waiter, 'o1', { source: 'Dine In', tableId: 't2' })).rejects.toThrow('for a cashier');
      await expect(controller.setSource(waiter, 'o1', { source: 'Takeaway' })).rejects.toThrow('for a cashier');
      await controller.setSource(waiter, 'o1', { source: 'Dine In', tableId: 't1' });
      expect(svc.setSource).toHaveBeenCalledTimes(1);
    });

    it('lets them split the bill on the same table, not move items to another table', async () => {
      await controller.moveItems(waiter, 'o1', { items: [] });
      await controller.moveItems(waiter, 'o1', { items: [], tableId: 't1' });
      await expect(controller.moveItems(waiter, 'o1', { items: [], tableId: 't2' })).rejects.toThrow('for a cashier');
      expect(svc.moveItems).toHaveBeenCalledTimes(2);
    });

    it('checks they also own the order they move items onto', async () => {
      await controller.moveItems(waiter, 'o1', { items: [], destinationOrderId: 'o2' });
      expect(svc.assertWaiterOwnsOrder).toHaveBeenCalledWith(waiter, 'o2');
    });
  });

  it('changes nothing when the setting is off or the user can work any table', async () => {
    svc.assertWaiterOwnsOrder.mockResolvedValue(null);
    await controller.setWaiter(waiter, 'o1', { waiterId: 'w2' });
    await controller.setSource(waiter, 'o1', { source: 'Dine In', tableId: 't2' });
    await controller.moveItems(waiter, 'o1', { items: [], tableId: 't2' });
    expect(svc.setWaiter).toHaveBeenCalled();
    expect(svc.setSource).toHaveBeenCalled();
    expect(svc.moveItems).toHaveBeenCalled();
  });
});
