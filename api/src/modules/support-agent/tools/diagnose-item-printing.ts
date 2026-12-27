import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AGENT_ONLINE_WINDOW_MS } from '../../printers/print-agent.guard';
import { printerRoutesItem } from '../../printers/printing-routing';

// Read-only. The organization comes from the signed-in session, never from the model: the model
// only supplies the item name as the customer said it, or nothing when they did not name one
// ("some things aren't printing"), and then the whole menu is checked.
export type ToolContext = { organizationId: string };

export const MAX_ITEM_QUERY_LENGTH = 100;
const MAX_CANDIDATES = 6;
const JOB_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_JOBS = 10;
// Names in the overview are examples for the reply; the totals say how many there are.
const MAX_EXAMPLES = 8;
const MAX_FAILED_JOBS = 100;
const PRINTING_ARTICLE = 'articles/printing.md#troubleshooting';

export type FindingCode =
  | 'NO_DOCKET_PRINTER'
  | 'ITEM_HAS_NO_CATEGORY'
  | 'CATEGORY_NOT_ON_ANY_PRINTER'
  | 'ITEMS_PRINT_NOWHERE'
  | 'AGENT_OFFLINE'
  | 'RECENT_JOB_FAILED'
  | 'PRINTS_AT_MULTIPLE'
  | 'ITEMS_PRINT_AT_MULTIPLE'
  | 'ITEM_UNAVAILABLE'
  | 'RECENTLY_PRINTED';

export type Finding = {
  code: FindingCode;
  severity: 'problem' | 'note' | 'info';
  evidence: Record<string, unknown>;
  fix: string;
  kb: string;
};

// The whole menu, checked when the customer named no item. Unavailable items are left out, as in the
// app's own "menu items don't print anywhere" box (client/src/lib/printRouting.ts).
export type PrintingOverview = {
  itemsChecked: number;
  printNowhere: { total: number; examples: string[]; categories: { name: string; items: number }[]; withoutCategory: number };
  printAtSeveral: { total: number; examples: { name: string; printers: string[] }[] };
  failedDockets: number;
};

export type DiagnoseItemPrintingResult = {
  item: { id: string; name: string; isAvailable: boolean } | null;
  candidates: { id: string; name: string }[];
  agent: { online: boolean; lastSeenAt: string | null };
  docketPrinters: { id: string; name: string; station: string; mode: 'broadcast' | 'routed'; categories: string[] }[];
  routedTo: { printerId: string; name: string; station: string; via: 'broadcast' | 'category' }[];
  recentJobs: { printerName: string; status: string; error: string | null; at: string }[];
  findings: Finding[];
  // Null when an item was named.
  overview: PrintingOverview | null;
};

// Most likely cause first, so the agent leads with it.
const ORDER: FindingCode[] = [
  'NO_DOCKET_PRINTER',
  'ITEM_HAS_NO_CATEGORY',
  'CATEGORY_NOT_ON_ANY_PRINTER',
  'AGENT_OFFLINE',
  'ITEMS_PRINT_NOWHERE',
  'RECENT_JOB_FAILED',
  'PRINTS_AT_MULTIPLE',
  'ITEMS_PRINT_AT_MULTIPLE',
  'ITEM_UNAVAILABLE',
  'RECENTLY_PRINTED',
];

export function parseItemQuery(input: unknown): string {
  const raw = typeof input === 'object' && input !== null ? (input as { item?: unknown }).item : undefined;
  if (typeof raw !== 'string') throw new Error('item must be a string');
  const item = raw.trim();
  if (item.length === 0 || item.length > MAX_ITEM_QUERY_LENGTH) {
    throw new Error(`item must be 1 to ${MAX_ITEM_QUERY_LENGTH} characters`);
  }
  return item;
}

// What a trace keeps of a result: finding codes and counts, no names and no rows.
export function summarizeDiagnosis(result: DiagnoseItemPrintingResult) {
  return {
    summary: {
      itemFound: result.item !== null,
      candidates: result.candidates.length,
      docketPrinters: result.docketPrinters.length,
      routedTo: result.routedTo.length,
      agentOnline: result.agent.online,
      findings: result.findings.map((f) => f.code),
      ...(result.overview && {
        itemsChecked: result.overview.itemsChecked,
        printNowhere: result.overview.printNowhere.total,
        printAtSeveral: result.overview.printAtSeveral.total,
        failedDockets: result.overview.failedDockets,
      }),
    },
    rowCount: result.findings.length,
  };
}

const noDocketPrinter = (): Finding => ({
  code: 'NO_DOCKET_PRINTER',
  severity: 'problem',
  evidence: {},
  fix: 'Settings, Printers: add a printer, or switch on "Print kitchen/bar dockets here" on an active one. Until then no dockets print for any item.',
  kb: PRINTING_ARTICLE,
});

const agentOffline = (lastSeenAt: string | null): Finding => ({
  code: 'AGENT_OFFLINE',
  severity: 'problem',
  evidence: { lastSeenAt, neverConnected: !lastSeenAt },
  fix: 'The print agent has not checked in for 90 seconds. Turn on the computer where it is installed and sign in to Windows; it starts by itself. Dockets that waited more than 10 minutes were marked failed and will not print.',
  kb: PRINTING_ARTICLE,
});

type DocketPrinter = { id: string; name: string; categories: { categoryId: string }[] };

@Injectable()
export class DiagnoseItemPrintingTool {
  constructor(private prisma: PrismaService) {}

  async run(ctx: ToolContext, input: unknown): Promise<DiagnoseItemPrintingResult> {
    const named = (input as { item?: unknown } | null | undefined)?.item;
    const noItem = named === undefined || named === null || (typeof named === 'string' && named.trim() === '');
    const query = noItem ? null : parseItemQuery(input);
    const { organizationId } = ctx;

    const matches = query === null ? [] : await this.prisma.menuItem.findMany({
      where: { organizationId, name: { contains: query, mode: 'insensitive' } },
      orderBy: { name: 'asc' },
      take: MAX_CANDIDATES + 1,
      select: {
        id: true,
        name: true,
        isAvailable: true,
        categories: { select: { categoryId: true, category: { select: { name: true } } } },
      },
    });

    const exact = matches.filter((m) => m.name.toLowerCase() === query?.toLowerCase());
    const picked = exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : null;

    const [org, printers] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: organizationId }, select: { printAgentLastSeenAt: true } }),
      this.prisma.printer.findMany({
        where: { organizationId, isActive: true, printsDockets: true },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          station: true,
          categories: { select: { categoryId: true, category: { select: { name: true } } } },
        },
      }),
    ]);

    const lastSeenAt = org?.printAgentLastSeenAt ?? null;
    const agentOnline = !!lastSeenAt && Date.now() - lastSeenAt.getTime() < AGENT_ONLINE_WINDOW_MS;

    const docketPrinters = printers.map((p) => ({
      id: p.id,
      name: p.name,
      station: p.station,
      mode: (p.categories.length === 0 ? 'broadcast' : 'routed') as 'broadcast' | 'routed',
      categories: p.categories.map((c) => c.category.name),
    }));

    const base = {
      agent: { online: agentOnline, lastSeenAt: lastSeenAt ? lastSeenAt.toISOString() : null },
      docketPrinters,
    };

    if (query === null) return { ...base, ...(await this.wholeMenu(organizationId, printers, base.agent)) };

    if (!picked) {
      return {
        ...base,
        item: null,
        candidates: matches.slice(0, MAX_CANDIDATES).map((m) => ({ id: m.id, name: m.name })),
        routedTo: [],
        recentJobs: [],
        findings: [],
        overview: null,
      };
    }

    const item = { id: picked.id, name: picked.name, isAvailable: picked.isAvailable };
    const itemCategoryIds = new Set(picked.categories.map((c) => c.categoryId));
    const itemCategoryNames = picked.categories.map((c) => c.category.name);

    const routedPrinters = printers.filter((p) => printerRoutesItem(p, itemCategoryIds));
    const routedTo = routedPrinters.map((p) => ({
      printerId: p.id,
      name: p.name,
      station: p.station,
      via: (p.categories.length === 0 ? 'broadcast' : 'category') as 'broadcast' | 'category',
    }));

    const recentJobs = routedPrinters.length > 0 ? await this.recentJobsFor(organizationId, routedPrinters.map((p) => p.id), picked.name) : [];

    const findings: Finding[] = [];

    if (printers.length === 0) {
      findings.push(noDocketPrinter());
    } else if (routedTo.length === 0) {
      if (itemCategoryIds.size === 0) {
        findings.push({
          code: 'ITEM_HAS_NO_CATEGORY',
          severity: 'problem',
          evidence: { item: picked.name, printers: docketPrinters.map((p) => p.name) },
          fix: 'Put the item in a menu category, then make sure that category is selected on the right printer under Manage routing. An item with no category only prints at a printer that prints every order.',
          kb: PRINTING_ARTICLE,
        });
      } else {
        findings.push({
          code: 'CATEGORY_NOT_ON_ANY_PRINTER',
          severity: 'problem',
          evidence: { categories: itemCategoryNames, printers: docketPrinters.map((p) => p.name) },
          fix: 'Settings, Printers, Manage routing on the right printer: tick one of the item\'s categories and save. Orders placed from then on print; ones already placed do not reprint, so tell the kitchen by hand.',
          kb: PRINTING_ARTICLE,
        });
      }
    }

    if (printers.length > 0 && !agentOnline) {
      findings.push(agentOffline(base.agent.lastSeenAt));
    }

    const failed = recentJobs.filter((j) => j.status === 'FAILED');
    if (failed.length > 0) {
      findings.push({
        code: 'RECENT_JOB_FAILED',
        severity: 'problem',
        evidence: { failed: failed.length, errors: [...new Set(failed.map((j) => j.error).filter(Boolean))].slice(0, 3) },
        fix: 'A docket for this item failed in the last 24 hours. There is no reprint button for kitchen dockets, so tell the kitchen by hand, then check the agent is online and press Test print on the printer.',
        kb: PRINTING_ARTICLE,
      });
    }

    if (routedTo.length > 1) {
      findings.push({
        code: 'PRINTS_AT_MULTIPLE',
        severity: 'note',
        evidence: { printers: routedTo.map((r) => ({ name: r.name, via: r.via })) },
        fix: 'An item prints at every printer that has any of its categories, and a printer with no categories prints everything. Change the item\'s categories or the printers\' routing if it should print at one.',
        kb: PRINTING_ARTICLE,
      });
    }

    if (!item.isAvailable) {
      findings.push({
        code: 'ITEM_UNAVAILABLE',
        severity: 'note',
        evidence: { item: picked.name },
        fix: 'The item is marked unavailable on the menu.',
        kb: 'articles/menu-and-categories.md',
      });
    }

    const sent = recentJobs.filter((j) => j.status === 'SENT');
    if (sent.length > 0 && failed.length === 0) {
      findings.push({
        code: 'RECENTLY_PRINTED',
        severity: 'info',
        evidence: { sent: sent.length, lastPrinter: sent[0].printerName, lastAt: sent[0].at },
        fix: 'Tarione did send this item to a printer recently, so routing is working. If paper did not come out, check that printer: power, paper, and Test print.',
        kb: PRINTING_ARTICLE,
      });
    }

    findings.sort((a, b) => ORDER.indexOf(a.code) - ORDER.indexOf(b.code));

    return { ...base, item, candidates: [], routedTo, recentJobs, findings, overview: null };
  }

  // No item named: every item on the menu against every docket printer, by the same routing rule.
  private async wholeMenu(organizationId: string, printers: DocketPrinter[], agent: DiagnoseItemPrintingResult['agent']) {
    const [items, failed] = await Promise.all([
      this.prisma.menuItem.findMany({
        where: { organizationId, isAvailable: true },
        orderBy: { name: 'asc' },
        select: { name: true, categories: { select: { categoryId: true, category: { select: { name: true } } } } },
      }),
      printers.length === 0 ? [] : this.failedDockets(organizationId, printers.map((p) => p.id)),
    ]);

    // With no docket printer nothing prints for any item: that is one finding, not one per item.
    const nowhere: typeof items = [];
    const several: { name: string; printers: string[] }[] = [];
    if (printers.length > 0) {
      for (const item of items) {
        const ids = new Set(item.categories.map((c) => c.categoryId));
        const at = printers.filter((p) => printerRoutesItem(p, ids)).map((p) => p.name);
        if (at.length === 0) nowhere.push(item);
        else if (at.length > 1) several.push({ name: item.name, printers: at });
      }
    }

    const byCategory = new Map<string, { name: string; items: number }>();
    for (const c of nowhere.flatMap((i) => i.categories)) {
      const entry = byCategory.get(c.categoryId) ?? { name: c.category.name, items: 0 };
      entry.items += 1;
      byCategory.set(c.categoryId, entry);
    }
    const overview: PrintingOverview = {
      itemsChecked: items.length,
      printNowhere: {
        total: nowhere.length,
        examples: nowhere.slice(0, MAX_EXAMPLES).map((i) => i.name),
        categories: [...byCategory.values()].sort((a, b) => b.items - a.items || a.name.localeCompare(b.name)).slice(0, MAX_EXAMPLES),
        withoutCategory: nowhere.filter((i) => i.categories.length === 0).length,
      },
      printAtSeveral: { total: several.length, examples: several.slice(0, MAX_EXAMPLES) },
      failedDockets: failed.length,
    };

    const findings: Finding[] = [];
    if (printers.length === 0) findings.push(noDocketPrinter());
    if (printers.length > 0 && !agent.online) findings.push(agentOffline(agent.lastSeenAt));
    if (nowhere.length > 0) {
      findings.push({
        code: 'ITEMS_PRINT_NOWHERE',
        // Items with no category at all are often fees and extras nobody needs in the kitchen, so on
        // their own they come after a docket that really failed.
        severity: overview.printNowhere.withoutCategory === nowhere.length ? 'note' : 'problem',
        evidence: { ...overview.printNowhere },
        fix: 'Settings, Printers, Manage routing on the right printer: tick the categories listed and save. An item with no category needs one first, unless it is a fee or an extra the kitchen does not need. The red "menu items don\'t print anywhere" box on Menu and on Settings, Printers lists every item. Orders placed from then on print; ones already placed do not reprint, so tell the kitchen by hand.',
        kb: PRINTING_ARTICLE,
      });
    }
    if (failed.length > 0) {
      findings.push({
        code: 'RECENT_JOB_FAILED',
        severity: 'problem',
        evidence: {
          failed: failed.length,
          printers: [...new Set(failed.map((j) => j.printerName))],
          errors: [...new Set(failed.map((j) => j.error).filter(Boolean))].slice(0, 3),
        },
        fix: 'Dockets failed in the last 24 hours. There is no reprint button for kitchen dockets, so tell the kitchen by hand, then check the agent is online and press Test print on the printer.',
        kb: PRINTING_ARTICLE,
      });
    }
    if (several.length > 0) {
      findings.push({
        code: 'ITEMS_PRINT_AT_MULTIPLE',
        severity: 'note',
        evidence: {
          ...overview.printAtSeveral,
          printersThatPrintEverything: printers.filter((p) => p.categories.length === 0).map((p) => p.name),
        },
        fix: 'This can be on purpose. The red box on Menu does not list these: it is only for items that print nowhere. An item prints at every printer that has any of its categories, and a printer with no categories prints everything. If each item should print at one place, decide which printer makes what, then change the items\' categories or the printers\' categories under Manage routing.',
        kb: PRINTING_ARTICLE,
      });
    }
    const rank = (f: Finding) => (f.severity === 'problem' ? 0 : ORDER.length) + ORDER.indexOf(f.code);
    findings.sort((a, b) => rank(a) - rank(b));

    return { item: null, candidates: [], routedTo: [], recentJobs: [], findings, overview };
  }

  // Failed dockets only: a test print or a customer bill at the same printer has no items list.
  private async failedDockets(organizationId: string, printerIds: string[]) {
    const jobs = await this.prisma.printJob.findMany({
      where: {
        printerId: { in: printerIds },
        printer: { organizationId },
        status: 'FAILED',
        createdAt: { gte: new Date(Date.now() - JOB_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
      take: MAX_FAILED_JOBS,
      select: { error: true, payload: true, printer: { select: { name: true } } },
    });
    return jobs
      .filter((j) => Array.isArray(((j.payload ?? {}) as { items?: unknown }).items))
      .map((j) => ({ printerName: j.printer.name, error: j.error }));
  }

  // Docket jobs from the last 24 hours at these printers that include this item. The payload is
  // read here to match the item's name; it is not returned.
  private async recentJobsFor(organizationId: string, printerIds: string[], itemName: string) {
    const jobs = await this.prisma.printJob.findMany({
      where: {
        printerId: { in: printerIds },
        printer: { organizationId },
        createdAt: { gte: new Date(Date.now() - JOB_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { status: true, error: true, createdAt: true, payload: true, printer: { select: { name: true } } },
    });
    return jobs
      .filter((j) => {
        const items = ((j.payload ?? {}) as { items?: { itemName?: string }[] }).items;
        return Array.isArray(items) && items.some((i) => i.itemName === itemName);
      })
      .slice(0, MAX_JOBS)
      .map((j) => ({ printerName: j.printer.name, status: j.status as string, error: j.error, at: j.createdAt.toISOString() }));
  }
}
