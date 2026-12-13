import { DeliveryAreasService } from './delivery-areas.service';

describe('delivery areas', () => {
  const tx = {
    deliveryArea: { findMany: jest.fn(), createMany: jest.fn() },
    menuItem: { updateMany: jest.fn() },
  };
  const service = new DeliveryAreasService({ $transaction: (run: (t: unknown) => unknown) => run(tx) } as never);

  beforeEach(() => {
    jest.resetAllMocks();
    tx.deliveryArea.findMany.mockResolvedValue([{ name: 'Utako' }]);
    tx.deliveryArea.createMany.mockResolvedValue({ count: 1 });
    tx.menuItem.updateMany.mockResolvedValue({ count: 3 });
  });

  it('makes one area from two spellings and hides every dish ticked', async () => {
    await expect(
      service.importFromMenu('org1', [
        { menuItemId: 'm1', name: 'Jabi', price: 4000 },
        { menuItemId: 'm2', name: 'jabi', price: 4000 },
        { menuItemId: 'm3', name: 'utako', price: 9999 },
      ]),
    ).resolves.toEqual({ added: 1, hidden: 3 });
    expect(tx.deliveryArea.createMany).toHaveBeenCalledWith({
      data: [{ organizationId: 'org1', name: 'Jabi', price: 4000 }],
      skipDuplicates: true,
    });
    expect(tx.menuItem.updateMany).toHaveBeenCalledWith({
      where: { organizationId: 'org1', id: { in: ['m1', 'm2', 'm3'] } },
      data: { isAvailable: false },
    });
  });

  it('never picks between two prices for the same name', async () => {
    await expect(
      service.importFromMenu('org1', [
        { menuItemId: 'm1', name: 'Jabi', price: 3500 },
        { menuItemId: 'm2', name: 'Jabi', price: 4000 },
      ]),
    ).rejects.toThrow('Choose one price for Jabi');
    expect(tx.menuItem.updateMany).not.toHaveBeenCalled();
  });
});
