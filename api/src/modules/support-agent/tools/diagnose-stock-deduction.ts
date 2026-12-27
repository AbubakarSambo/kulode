import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { parseItemQuery, type ToolContext } from './diagnose-item-printing';

const MAX_CANDIDATES = 6;
export const STOCK_WINDOW_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const INVENTORY_ARTICLE = 'articles/inventory.md';
const MENU_ARTICLE = 'articles/menu-and-categories.md';

export type StockFindingCode =
  | 'NO_STOCK_ITEMS'
  | 'NOTHING_LINKED'
  | 'ITEM_NOT_LINKED'
  | 'NOT_MARKED_SERVED'
  | 'INGREDIENT_AT_ZERO'
  | 'NOT_FULLY_PAID'
  | 'SOME_ITEMS_NOT_LINKED'
  | 'SERVED_RARELY_USED'
  | 'RECENTLY_DEDUCTED';

export type StockFinding = {
  code: StockFindingCode;
  severity: 'problem' | 'note' | 'info';
  evidence: Record<string, unknown>;
  fix: string;
  kb: string;
};

export type DiagnoseStockDeductionResult = {
  mode: string;
  // The dish (restaurant) or product (shop) asked about, when one was named and exactly one matches.
  item: { id: string; name: string } | null;
  candidates: { id: string; name: string }[];
  stockItems: number;
  menuItems: { total: number; withRecipe: number; linkedDirectly: number };
  // Lines on orders of the last STOCK_WINDOW_DAYS days (only the named item's, when there is one).
  soldLines: { days: number; total: number; served: number; withRecipe: number; withRecipeServed: number };
  lastDeductedAt: string | null;
  findings: StockFinding[];
};

// Most likely cause first, so the agent leads with it. Each one hides the ones after it: with nothing
// in Inventory, marking dishes Served changes nothing yet.
const ORDER: StockFindingCode[] = [
  'NO_STOCK_ITEMS',
  'NOTHING_LINKED',
  'ITEM_NOT_LINKED',
  'NOT_MARKED_SERVED',
  'INGREDIENT_AT_ZERO',
  'NOT_FULLY_PAID',
  'SOME_ITEMS_NOT_LINKED',
  'SERVED_RARELY_USED',
  'RECENTLY_DEDUCTED',
];

const SOLD = { notIn: ['DRAFT', 'CANCELLED', 'MERGED'] };

// What a trace keeps: counts and finding codes, no names.
export function summarizeStockDiagnosis(result: DiagnoseStockDeductionResult) {
  return {
    summary: {
      mode: result.mode,
      itemFound: result.item !== null,
      candidates: result.candidates.length,
      stockItems: result.stockItems,
      menuItems: result.menuItems.total,
      withRecipe: result.menuItems.withRecipe,
      soldLines: result.soldLines.total,
      servedLines: result.soldLines.served,
      findings: result.findings.map((f) => f.code),
    },
    rowCount: result.findings.length,
  };
}

// Read-only. The organization comes from the signed-in session, never from the model: the model only
// supplies, if the customer named one, the item as they said it.
//
// Mirrors when InventoryService takes stock off: deductRecipeForOrderItem on Served, for a dish with
// a recipe (stops at zero), and deductForOrder on full payment, for a shop's product or a dish with
// the older direct link.
@Injectable()
export class DiagnoseStockDeductionTool {
  constructor(private prisma: PrismaService) {}

  async run(ctx: ToolContext, input: unknown, now: Date = new Date()): Promise<DiagnoseStockDeductionResult> {
    const { organizationId } = ctx;
    const named = typeof input === 'object' && input !== null ? (input as { item?: unknown }).item : undefined;
    const query = named === undefined || named === null || named === '' ? null : parseItemQuery(input);

    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { posMode: true } });
    if (!org) throw new Error('Organization not found');
    const retail = org.posMode === 'RETAIL';

    const matches = query ? await this.findItems(organizationId, query, retail) : [];
    const exact = matches.filter((m) => m.name.toLowerCase() === query?.toLowerCase());
    const item = exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : null;

    // With several matches the agent has to ask which one, so counts for the whole business are enough.
    const itemFilter: Prisma.OrderItemWhereInput = item ? (retail ? { inventoryItemId: item.id } : { menuItemId: item.id }) : {};
    const lines = (extra: Prisma.OrderItemWhereInput, order: Prisma.OrderWhereInput = {}) =>
      this.prisma.orderItem.count({
        where: {
          AND: [itemFilter, extra],
          order: {
            organizationId,
            createdAt: { gte: new Date(now.getTime() - STOCK_WINDOW_DAYS * DAY_MS) },
            status: SOLD as Prisma.EnumOrderStatusFilter,
            ...order,
          },
        },
      });
    const hasRecipe: Prisma.OrderItemWhereInput = { menuItem: { ingredients: { some: {} } } };
    // Taken off on full payment, not on Served.
    const deductsOnPayment: Prisma.OrderItemWhereInput = {
      OR: [{ inventoryItemId: { not: null } }, { menuItem: { inventoryItemId: { not: null }, ingredients: { none: {} } } }],
    };

    const [stockItems, menuTotal, withRecipe, linkedDirectly, sold, served, recipeSold, recipeServed, unpaid, lastMovement, itemLinked, runOut] =
      await Promise.all([
        this.prisma.inventoryItem.count({ where: { organizationId, isActive: true } }),
        this.prisma.menuItem.count({ where: { organizationId } }),
        this.prisma.menuItem.count({ where: { organizationId, ingredients: { some: {} } } }),
        this.prisma.menuItem.count({ where: { organizationId, inventoryItemId: { not: null }, ingredients: { none: {} } } }),
        lines({}),
        lines({ status: 'SERVED' }),
        lines(hasRecipe),
        lines({ AND: [hasRecipe, { status: 'SERVED' }] }),
        lines(deductsOnPayment, { status: { in: ['OPEN', 'IN_KITCHEN', 'READY', 'CLOSED_UNPAID'] } }),
        this.prisma.stockMovement.findFirst({
          where: { organizationId, type: 'ORDER_DEDUCTED', ...(item && this.movementFor(item.id, retail)) },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        }),
        // Does the named dish take anything off stock, by a recipe or the older direct link?
        item && !retail
          ? this.prisma.menuItem.count({
              where: { id: item.id, organizationId, OR: [{ ingredients: { some: {} } }, { inventoryItemId: { not: null } }] },
            })
          : 0,
        // Stock items used in a recipe (the named dish's, when there is one) that have run out.
        retail
          ? Promise.resolve([] as { name: string }[])
          : this.prisma.inventoryItem.findMany({
              where: { organizationId, onHandQuantity: { lte: 0 }, menuItemIngredients: { some: item ? { menuItemId: item.id } : {} } },
              orderBy: { name: 'asc' },
              take: MAX_CANDIDATES,
              select: { name: true },
            }),
      ]);

    const findings: StockFinding[] = [];
    const add = (code: StockFindingCode, severity: StockFinding['severity'], evidence: Record<string, unknown>, fix: string, kb = INVENTORY_ARTICLE) =>
      findings.push({ code, severity, evidence, fix, kb });

    const linked = withRecipe + linkedDirectly;
    if (stockItems === 0) {
      add(
        'NO_STOCK_ITEMS',
        'problem',
        { stockItems, ...(retail ? {} : { menuItems: menuTotal, withRecipe }) },
        retail
          ? 'There are no products in the Catalog, so there is no stock to take off. Add them, or use Import CSV.'
          : 'There is nothing in Inventory, so there is no stock to take off. First add the stock items with how much is on hand, then open each menu item and use Edit Recipe to choose what it uses and how much per portion.',
      );
    } else if (!retail && linked === 0) {
      add(
        'NOTHING_LINKED',
        'problem',
        { stockItems, menuItems: menuTotal, withRecipe: 0 },
        'No menu item has a recipe, so a sale does not know what stock to take off. Open a menu item, use Edit Recipe, and choose the stock items it uses and how much per portion.',
        MENU_ARTICLE,
      );
    } else if (item && !retail && itemLinked === 0) {
      add(
        'ITEM_NOT_LINKED',
        'problem',
        { item: item.name },
        'This menu item has no recipe, so selling it takes nothing off stock. Open it, use Edit Recipe, and choose the stock items it uses and how much per portion.',
        MENU_ARTICLE,
      );
    }
    const setUp = findings.length === 0;

    if (!retail) {
      if (setUp && recipeSold > 0 && recipeServed < recipeSold / 2) {
        add(
          'NOT_MARKED_SERVED',
          'problem',
          { days: STOCK_WINDOW_DAYS, sold: recipeSold, markedServed: recipeServed },
          'Stock for a dish with a recipe comes off when the dish is marked Served on the kitchen board or the order, not when the bill is paid. Most were never marked Served, so staff need to do that on every order.',
        );
      } else if (!setUp && sold > 0 && served < sold / 2) {
        add(
          'SERVED_RARELY_USED',
          'note',
          { days: STOCK_WINDOW_DAYS, sold, markedServed: served },
          'This is the next thing that would stop stock moving once recipes are set up: a recipe takes stock off when the dish is marked Served, not when the bill is paid, and staff rarely mark dishes Served at the moment.',
        );
      }
      if (runOut.length > 0) {
        add(
          'INGREDIENT_AT_ZERO',
          item ? 'problem' : 'note',
          { ingredients: runOut.map((r) => r.name) },
          'These stock items are already at zero, and a recipe never takes stock below zero, so the count stays where it is. Count them and use Adjust Stock, Restock.',
        );
      }
      if (setUp && !item && linked < menuTotal) {
        add(
          'SOME_ITEMS_NOT_LINKED',
          'note',
          { menuItems: menuTotal, linked },
          'Only menu items with a recipe take stock off. The rest sell without touching Inventory.',
          MENU_ARTICLE,
        );
      }
    }

    if (setUp && unpaid > 0) {
      add(
        'NOT_FULLY_PAID',
        'note',
        { days: STOCK_WINDOW_DAYS, lines: unpaid },
        retail
          ? 'A product comes off stock when its sale is fully paid. These were sold on sales that are not fully paid yet.'
          : 'Some menu items are linked straight to one stock item instead of through a recipe. Those come off when the order is fully paid, and these orders are not fully paid yet.',
      );
    }

    if (lastMovement) {
      add(
        'RECENTLY_DEDUCTED',
        'info',
        { lastDeductedAt: lastMovement.createdAt.toISOString() },
        'A sale did take stock off at this time, so it has worked. Compare it with the sale the customer is asking about.',
      );
    }

    findings.sort((a, b) => ORDER.indexOf(a.code) - ORDER.indexOf(b.code));

    return {
      mode: org.posMode,
      item,
      candidates: item ? [] : matches.slice(0, MAX_CANDIDATES),
      stockItems,
      menuItems: { total: menuTotal, withRecipe, linkedDirectly },
      soldLines: { days: STOCK_WINDOW_DAYS, total: sold, served, withRecipe: recipeSold, withRecipeServed: recipeServed },
      lastDeductedAt: lastMovement ? lastMovement.createdAt.toISOString() : null,
      findings,
    };
  }

  private findItems(organizationId: string, query: string, retail: boolean): Promise<{ id: string; name: string }[]> {
    const args = {
      where: { organizationId, name: { contains: query, mode: 'insensitive' as const } },
      orderBy: { name: 'asc' as const },
      take: MAX_CANDIDATES + 1,
      select: { id: true, name: true },
    };
    return retail ? this.prisma.inventoryItem.findMany(args) : this.prisma.menuItem.findMany(args);
  }

  // A movement names the stock item, not the dish, so a dish's are the ones on orders that had it, for
  // stock it uses.
  private movementFor(itemId: string, retail: boolean): Prisma.StockMovementWhereInput {
    if (retail) return { inventoryItemId: itemId };
    return {
      order: { items: { some: { menuItemId: itemId } } },
      inventoryItem: { OR: [{ menuItemIngredients: { some: { menuItemId: itemId } } }, { menuItems: { some: { id: itemId } } }] },
    };
  }
}
