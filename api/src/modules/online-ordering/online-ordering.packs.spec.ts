import { packQuantities } from './online-ordering.rules';

describe('packQuantities', () => {
  const dish = (id: string, takeoutPackId: string | null = null) => [id, { id, takeoutPackId }] as const;
  const dishes = new Map([
    dish('rice', 'mid-pack'),
    dish('stew', 'mid-pack'),
    dish('platter', 'platter-pack'),
    dish('water'),
    dish('mid-pack'),
  ]);
  const packIds = new Set(['mid-pack', 'platter-pack']);

  it('adds one pack per portion, summed across dishes that share a pack', () => {
    const needed = packQuantities([{ menuItemId: 'rice', quantity: 30 }, { menuItemId: 'stew', quantity: 10 }], dishes, packIds);
    expect(needed.get('mid-pack')).toBe(40);
  });

  it("uses each dish's own pack, and adds nothing for a dish with none", () => {
    const needed = packQuantities(
      [{ menuItemId: 'platter', quantity: 2 }, { menuItemId: 'water', quantity: 6 }, { menuItemId: 'rice', quantity: 1 }],
      dishes, packIds,
    );
    expect([...needed]).toEqual([['platter-pack', 2], ['mid-pack', 1]]);
  });

  it('never packs a pack', () => {
    const odd = new Map([dish('mid-pack', 'platter-pack')]);
    expect(packQuantities([{ menuItemId: 'mid-pack', quantity: 3 }], odd, packIds).size).toBe(0);
  });
});

describe('OnlineOrderingService.packLines', () => {
  const { OnlineOrderingService } = jest.requireActual('./online-ordering.service');
  const dishLine = (menuItemId: string, quantity: number) => ({ menuItemId, itemName: menuItemId, quantity, unitPrice: 3000, amount: 3000 * quantity, notes: null });

  const setup = (pack: Record<string, unknown>) => {
    const prisma: any = {
      menuItem: {
        findMany: jest
          .fn()
          // dishes in the cart, then dishes linked to a pack, then the packs themselves
          .mockResolvedValueOnce([{ id: 'rice', takeoutPackId: 'mid' }, { id: 'water', takeoutPackId: null }])
          .mockResolvedValueOnce([{ takeoutPackId: 'mid' }])
          .mockResolvedValueOnce([pack]),
      },
    };
    return new OnlineOrderingService(prisma, {} as any, {} as any) as any;
  };

  it("prices 40 meals as 40 packs at the pack's own price, and leaves drinks alone", async () => {
    const service = setup({ id: 'mid', name: 'Takeout Mid Pack', price: 700, isAvailable: true });
    const lines = await service.packLines('org', [dishLine('rice', 40), dishLine('water', 4)]);
    expect(lines).toEqual([
      { menuItemId: 'mid', itemName: 'Takeout Mid Pack', quantity: 40, unitPrice: 700, amount: 28000, notes: null, isPack: true },
    ]);
  });

  it('skips a pack that is switched off instead of blocking the order', async () => {
    const service = setup({ id: 'mid', name: 'Takeout Mid Pack', price: 700, isAvailable: false });
    await expect(service.packLines('org', [dishLine('rice', 2)])).resolves.toEqual([]);
  });
});
