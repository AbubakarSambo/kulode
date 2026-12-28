import { BadRequestException } from '@nestjs/common';
import { MenuService } from './menu.service';

describe('US dollar prices on menu items', () => {
  const saved = { id: 'm1', name: 'Lounge Pass', categories: [], ingredients: [] };
  const prisma = { menuItem: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() } };
  const service = new MenuService(prisma as never, undefined as never);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.menuItem.create.mockResolvedValue(saved);
    prisma.menuItem.update.mockResolvedValue(saved);
  });

  it('saves the dollar price with no naira price', async () => {
    await service.createItem('org', { name: 'Lounge Pass', price: 0, usdPrice: 20 });
    expect(prisma.menuItem.create.mock.calls[0][0].data).toMatchObject({ price: 0, usdPrice: 20 });
  });

  it('refuses an item priced in both', async () => {
    await expect(service.createItem('org', { name: 'X', price: 500, usdPrice: 20 })).rejects.toThrow(BadRequestException);
    prisma.menuItem.findFirst.mockResolvedValue({ ...saved, price: 0, usdPrice: 20 });
    await expect(service.updateItem('org', 'm1', { price: 500 })).rejects.toThrow('not both');
    prisma.menuItem.findFirst.mockResolvedValue({ ...saved, price: 500, usdPrice: null });
    await expect(service.updateItem('org', 'm1', { usdPrice: 20 })).rejects.toThrow('not both');
    expect(prisma.menuItem.update).not.toHaveBeenCalled();
  });

  it('switches an item back to naira, and leaves the dollar price alone on other edits', async () => {
    prisma.menuItem.findFirst.mockResolvedValue({ ...saved, price: 0, usdPrice: 20 });
    await service.updateItem('org', 'm1', { price: 500, usdPrice: null });
    expect(prisma.menuItem.update.mock.calls[0][0].data).toMatchObject({ price: 500, usdPrice: null });
    await service.updateItem('org', 'm1', { isAvailable: false });
    expect(prisma.menuItem.update.mock.calls[1][0].data).not.toHaveProperty('usdPrice');
  });
});
