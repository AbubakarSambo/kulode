import { DiagnoseStockDeductionTool, summarizeStockDiagnosis } from './diagnose-stock-deduction';

const NOW = new Date('2026-12-20T12:00:00Z');
const DEFAULTS = {
  mode: 'RESTAURANT', matches: [] as { id: string; name: string }[], stockItems: 40, menuItems: 10, withRecipe: 10, linkedDirectly: 0,
  sold: 100, served: 95, recipeSold: 100, recipeServed: 95, unpaid: 0, last: null as Date | null, itemLinked: 1, runOut: [] as string[],
};

// Answers each query from its shape, so a changed filter shows up as a wrong number.
function setup(over: Partial<typeof DEFAULTS> = {}) {
  const s = { ...DEFAULTS, ...over };
  const wheres: any[] = [];
  const seen = <T>(value: (where: any, arg: any) => T) => jest.fn(async (arg: any) => { wheres.push(arg.where); return value(arg.where, arg); });
  const prisma = {
    organization: { findUnique: jest.fn(async () => ({ posMode: s.mode })) },
    menuItem: {
      findMany: seen(() => s.matches),
      count: seen((w) => (w.id ? s.itemLinked : w.ingredients?.some ? s.withRecipe : w.inventoryItemId ? s.linkedDirectly : s.menuItems)),
    },
    inventoryItem: { count: seen(() => s.stockItems), findMany: seen((w) => (w.onHandQuantity ? s.runOut.map((name) => ({ name })) : s.matches)) },
    orderItem: {
      count: seen((w) => {
        const text = JSON.stringify(w.AND[1]);
        if (w.order.status.in) return s.unpaid;
        const recipe = text.includes('ingredients');
        const served = text.includes('SERVED');
        return recipe ? (served ? s.recipeServed : s.recipeSold) : served ? s.served : s.sold;
      }),
    },
    stockMovement: { findFirst: seen(() => (s.last ? { createdAt: s.last } : null)) },
  };
  return { tool: new DiagnoseStockDeductionTool(prisma as any), prisma, wheres };
}
const run = (over: Partial<typeof DEFAULTS> = {}, input: unknown = {}) => setup(over).tool.run({ organizationId: 'org-1' }, input, NOW);
const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);

describe('DiagnoseStockDeductionTool', () => {
  it('limits every query to the business from the session, whatever the model passes', async () => {
    const { tool, prisma, wheres } = setup({ matches: [{ id: 'i1', name: 'Jollof' }] });
    await tool.run({ organizationId: 'org-1' }, { item: 'jollof', organizationId: 'org-evil' }, NOW);
    expect(prisma.organization.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'org-1' } }));
    expect(wheres.length).toBeGreaterThan(8);
    for (const w of wheres) expect(w.organizationId ?? w.order?.organizationId).toBe('org-1');
    expect(JSON.stringify(wheres)).not.toContain('org-evil');
  });

  it('nothing in Inventory: says that first, then that dishes are rarely marked Served', async () => {
    const r = await run({ stockItems: 0, menuItems: 421, withRecipe: 0, sold: 9869, served: 10, recipeSold: 0, recipeServed: 0 });
    expect(codes(r)).toEqual(['NO_STOCK_ITEMS', 'SERVED_RARELY_USED']);
    expect(r.findings[0].evidence).toEqual({ stockItems: 0, menuItems: 421, withRecipe: 0 });
    expect(r.findings[1].evidence).toEqual({ days: 14, sold: 9869, markedServed: 10 });
  });

  it('stock but no recipes', async () => {
    expect(codes(await run({ withRecipe: 0, recipeSold: 0, recipeServed: 0 }))).toEqual(['NOTHING_LINKED']);
  });

  it('a named dish without a recipe, when others have one', async () => {
    const r = await run({ matches: [{ id: 'i1', name: 'Chicken Katsu' }], itemLinked: 0, recipeSold: 0, recipeServed: 0 }, { item: 'katsu' });
    expect(r.item).toEqual({ id: 'i1', name: 'Chicken Katsu' });
    expect(codes(r)).toEqual(['ITEM_NOT_LINKED']);
  });

  it('recipes, but dishes are not marked Served', async () => {
    const r = await run({ recipeServed: 3, served: 3 });
    expect(codes(r)).toEqual(['NOT_MARKED_SERVED']);
    expect(r.findings[0].evidence).toEqual({ days: 14, sold: 100, markedServed: 3 });
  });

  it('an ingredient already at zero is the problem for a named dish, a note for the whole business', async () => {
    const one = await run({ matches: [{ id: 'i1', name: 'Jollof' }], runOut: ['Rice'] }, { item: 'jollof' });
    expect(one.findings).toEqual([expect.objectContaining({ code: 'INGREDIENT_AT_ZERO', severity: 'problem', evidence: { ingredients: ['Rice'] } })]);
    expect((await run({ runOut: ['Rice'] })).findings[0].severity).toBe('note');
  });

  it('finds nothing wrong when all is set up, and says when stock last moved', async () => {
    expect(codes(await run())).toEqual([]);
    const r = await run({ last: new Date('2026-12-20T09:00:00Z') });
    expect(codes(r)).toEqual(['RECENTLY_DEDUCTED']);
    expect(r.lastDeductedAt).toBe('2026-12-20T09:00:00.000Z');
  });

  it('notes the menu items that have no recipe', async () => {
    expect((await run({ menuItems: 60 })).findings).toEqual([expect.objectContaining({ code: 'SOME_ITEMS_NOT_LINKED', evidence: { menuItems: 60, linked: 10 } })]);
  });

  it('a shop: payment matters, recipes and Served never come up', async () => {
    const shop = { mode: 'RETAIL', menuItems: 0, withRecipe: 0, recipeSold: 0, recipeServed: 0, served: 0 };
    expect(codes(await run(shop))).toEqual([]);
    expect(codes(await run({ ...shop, unpaid: 4 }))).toEqual(['NOT_FULLY_PAID']);
    const empty = await run({ ...shop, stockItems: 0 });
    expect(codes(empty)).toEqual(['NO_STOCK_ITEMS']);
    expect(JSON.stringify(empty.findings)).not.toMatch(/Served|Recipe/);
  });

  it('returns candidates when several items match, and takes an exact name over the rest', async () => {
    const matches = [{ id: 'a', name: 'Fried Rice' }, { id: 'b', name: 'Rice' }];
    expect((await run({ matches }, { item: 'ric' })).candidates).toEqual(matches);
    expect((await run({ matches }, { item: 'rice' })).item).toEqual(matches[1]);
  });

  it('rejects an item that is not a short piece of text', async () => {
    await expect(run({}, { item: 5 })).rejects.toThrow('item must be a string');
    await expect(run({}, { item: 'x'.repeat(101) })).rejects.toThrow('1 to 100');
  });

  it('keeps counts and codes in the trace, never names', async () => {
    const r = await run({ matches: [{ id: 'i1', name: 'Secret Dish' }], runOut: ['Secret Rice'] }, { item: 'secret dish' });
    const kept = summarizeStockDiagnosis(r);
    expect(kept.summary).toMatchObject({ itemFound: true, findings: ['INGREDIENT_AT_ZERO'] });
    expect(JSON.stringify(kept)).not.toContain('Secret');
  });
});
