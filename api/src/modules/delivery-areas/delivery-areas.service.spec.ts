import { areaNameFromDish, DeliveryAreasService } from './delivery-areas.service';

describe('delivery areas', () => {
  it('names an area after the dish that stood in for it', () => {
    expect(areaNameFromDish('Delivery - Gwarinpa')).toBe('Gwarinpa');
    expect(areaNameFromDish('delivery fee to Wuse 2')).toBe('Wuse 2');
    expect(areaNameFromDish('Delivery (Maitama)')).toBe('Maitama');
    expect(areaNameFromDish('Delivery')).toBe('Delivery');
    expect(areaNameFromDish('Asokoro')).toBe('Asokoro');
  });

  it('copies name and price across and hides the dishes without deleting them', async () => {
    const tx = {
      menuItem: { findMany: jest.fn().mockResolvedValue([{ id: 'm1', name: 'Delivery - Gwarinpa', price: 3500 }]), updateMany: jest.fn() },
      deliveryArea: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const service = new DeliveryAreasService({ $transaction: (run: (t: unknown) => unknown) => run(tx) } as never);

    await expect(service.importFromMenu('org1', ['m1'])).resolves.toEqual({ added: 1, hidden: 1 });
    expect(tx.deliveryArea.createMany).toHaveBeenCalledWith({
      data: [{ organizationId: 'org1', name: 'Gwarinpa', price: 3500 }],
      skipDuplicates: true,
    });
    expect(tx.menuItem.updateMany).toHaveBeenCalledWith({ where: { organizationId: 'org1', id: { in: ['m1'] } }, data: { isAvailable: false } });
  });
});
