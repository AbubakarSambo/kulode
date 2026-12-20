import { printerRoutesItem } from './printing-routing';

describe('printerRoutesItem', () => {
  const broadcast = { categories: [] };
  const kitchen = { categories: [{ categoryId: 'food' }] };

  it('lets a printer with no categories print every item, even one with no categories', () => {
    expect(printerRoutesItem(broadcast, new Set(['drinks']))).toBe(true);
    expect(printerRoutesItem(broadcast, new Set())).toBe(true);
    expect(printerRoutesItem(broadcast, undefined)).toBe(true);
  });

  it('prints an item at a routed printer only when one of its categories is selected there', () => {
    expect(printerRoutesItem(kitchen, new Set(['food']))).toBe(true);
    expect(printerRoutesItem(kitchen, new Set(['drinks', 'food']))).toBe(true);
    expect(printerRoutesItem(kitchen, new Set(['drinks']))).toBe(false);
  });

  it('never prints an item with no categories at a routed printer', () => {
    expect(printerRoutesItem(kitchen, new Set())).toBe(false);
    expect(printerRoutesItem(kitchen, undefined)).toBe(false);
  });
});
