import { DiagnoseItemPrintingTool, parseItemQuery, summarizeDiagnosis } from './diagnose-item-printing';

type Cat = { categoryId: string; category: { name: string } };
const cat = (id: string, name: string): Cat => ({ categoryId: id, category: { name } });

const now = Date.now();
const minutesAgo = (m: number) => new Date(now - m * 60_000);

// Two businesses, each with a "Jollof Rice", so a query that forgot the organization filter would
// return the wrong one.
const db = {
  orgs: {
    'org-a': { printAgentLastSeenAt: minutesAgo(0.5) as Date | null },
    'org-b': { printAgentLastSeenAt: minutesAgo(0.5) as Date | null },
    'org-c': { printAgentLastSeenAt: minutesAgo(0.5) as Date | null },
  },
  items: [
    { organizationId: 'org-a', id: 'i-jollof', name: 'Jollof Rice', isAvailable: true, categories: [cat('rice', 'Rice')] },
    { organizationId: 'org-a', id: 'i-fried', name: 'Fried Rice', isAvailable: true, categories: [cat('rice', 'Rice')] },
    { organizationId: 'org-a', id: 'i-soup', name: 'Egusi Soup', isAvailable: true, categories: [] },
    { organizationId: 'org-a', id: 'i-pepper', name: 'Pepper Soup', isAvailable: true, categories: [cat('food', 'Food'), cat('drinks', 'Drinks')] },
    { organizationId: 'org-a', id: 'i-suya', name: 'Suya', isAvailable: true, categories: [cat('food', 'Food')] },
    { organizationId: 'org-a', id: 'i-fish', name: 'Grilled Fish', isAvailable: true, categories: [cat('food', 'Food')] },
    { organizationId: 'org-a', id: 'i-water', name: 'Water', isAvailable: false, categories: [cat('drinks', 'Drinks')] },
    { organizationId: 'org-b', id: 'i-jollof-b', name: 'Jollof Rice', isAvailable: true, categories: [cat('rice-b', 'Rice B')] },
    { organizationId: 'org-c', id: 'i-soup-c', name: 'Egusi Soup', isAvailable: true, categories: [] },
  ],
  printers: [
    { organizationId: 'org-a', id: 'p-kitchen', name: 'Kitchen', station: 'Kitchen', isActive: true, printsDockets: true, categories: [cat('food', 'Food')] },
    { organizationId: 'org-a', id: 'p-bar', name: 'Bar', station: 'Bar', isActive: true, printsDockets: true, categories: [cat('drinks', 'Drinks')] },
    { organizationId: 'org-a', id: 'p-desk', name: 'Cashier', station: 'Desk', isActive: true, printsDockets: false, categories: [] },
    { organizationId: 'org-c', id: 'p-all', name: 'Everything', station: 'Kitchen', isActive: true, printsDockets: true, categories: [] },
  ],
  jobs: [] as { printerId: string; organizationId: string; status: string; error: string | null; createdAt: Date; payload: unknown; printerName: string }[],
};

const calls: { model: string; where: any }[] = [];
const prisma = {
  menuItem: {
    findMany: jest.fn(async ({ where, take }: any) => {
      calls.push({ model: 'menuItem', where });
      const q = where.name?.contains.toLowerCase() ?? '';
      return db.items
        .filter((i) => i.organizationId === where.organizationId && (where.isAvailable === undefined || i.isAvailable === where.isAvailable) && i.name.toLowerCase().includes(q))
        .sort((x, y) => x.name.localeCompare(y.name))
        .slice(0, take);
    }),
  },
  organization: {
    findUnique: jest.fn(async ({ where }: any) => {
      calls.push({ model: 'organization', where: { organizationId: where.id } });
      return (db.orgs as any)[where.id] ?? null;
    }),
  },
  printer: {
    findMany: jest.fn(async ({ where }: any) => {
      calls.push({ model: 'printer', where });
      return db.printers.filter((p) => p.organizationId === where.organizationId && p.isActive === where.isActive && p.printsDockets === where.printsDockets);
    }),
  },
  printJob: {
    findMany: jest.fn(async ({ where }: any) => {
      calls.push({ model: 'printJob', where });
      return db.jobs
        .filter((j) => where.printerId.in.includes(j.printerId) && j.organizationId === where.printer.organizationId && j.createdAt >= where.createdAt.gte && (!where.status || j.status === where.status))
        .map((j) => ({ status: j.status, error: j.error, createdAt: j.createdAt, payload: j.payload, printer: { name: j.printerName } }));
    }),
  },
};

const tool = new DiagnoseItemPrintingTool(prisma as any);
const A = { organizationId: 'org-a' };
const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);

beforeEach(() => {
  calls.length = 0;
  db.jobs = [];
  db.orgs['org-a'].printAgentLastSeenAt = minutesAgo(0.5);
});

describe('DiagnoseItemPrintingTool', () => {
  it('finds an item whose category is on no printer, and names the categories to add', async () => {
    const r = await tool.run(A, { item: 'jollof' });
    expect(r.item?.name).toBe('Jollof Rice');
    expect(r.routedTo).toEqual([]);
    expect(codes(r)).toEqual(['CATEGORY_NOT_ON_ANY_PRINTER']);
    expect(r.findings[0].evidence).toMatchObject({ categories: ['Rice'] });
    expect(r.findings[0].kb).toBe('articles/printing.md#troubleshooting');
  });

  it('finds an item with no category at all', async () => {
    const r = await tool.run(A, { item: 'egusi soup' });
    expect(codes(r)).toEqual(['ITEM_HAS_NO_CATEGORY']);
  });

  it('flags an item that prints at two printers, and finds nothing wrong otherwise', async () => {
    const r = await tool.run(A, { item: 'pepper soup' });
    expect(r.routedTo.map((x) => x.name).sort()).toEqual(['Bar', 'Kitchen']);
    expect(codes(r)).toEqual(['PRINTS_AT_MULTIPLE']);
  });

  it('says a recently sent item was printed, so the problem is at the printer', async () => {
    db.jobs.push({ printerId: 'p-kitchen', organizationId: 'org-a', status: 'SENT', error: null, createdAt: minutesAgo(20), printerName: 'Kitchen', payload: { items: [{ itemName: 'Suya' }] } });
    const r = await tool.run(A, { item: 'suya' });
    expect(codes(r)).toEqual(['RECENTLY_PRINTED']);
    expect(r.findings[0].severity).toBe('info');
  });

  it('reports a failed docket with its error', async () => {
    db.jobs.push({ printerId: 'p-kitchen', organizationId: 'org-a', status: 'FAILED', error: 'Printer connection timed out', createdAt: minutesAgo(30), printerName: 'Kitchen', payload: { items: [{ itemName: 'Grilled Fish' }] } });
    const r = await tool.run(A, { item: 'grilled fish' });
    expect(codes(r)).toEqual(['RECENT_JOB_FAILED']);
    expect(r.findings[0].evidence).toMatchObject({ failed: 1, errors: ['Printer connection timed out'] });
  });

  it('ignores jobs for other items and jobs older than a day', async () => {
    db.jobs.push({ printerId: 'p-kitchen', organizationId: 'org-a', status: 'FAILED', error: 'x', createdAt: minutesAgo(30), printerName: 'Kitchen', payload: { items: [{ itemName: 'Suya' }] } });
    db.jobs.push({ printerId: 'p-kitchen', organizationId: 'org-a', status: 'FAILED', error: 'x', createdAt: minutesAgo(60 * 26), printerName: 'Kitchen', payload: { items: [{ itemName: 'Grilled Fish' }] } });
    const r = await tool.run(A, { item: 'grilled fish' });
    expect(r.recentJobs).toEqual([]);
    expect(codes(r)).toEqual([]);
  });

  it('puts an offline agent first among the problems and says when it never connected', async () => {
    db.orgs['org-a'].printAgentLastSeenAt = null;
    const r = await tool.run(A, { item: 'suya' });
    expect(codes(r)).toEqual(['AGENT_OFFLINE']);
    expect(r.findings[0].evidence).toMatchObject({ neverConnected: true });

    db.orgs['org-a'].printAgentLastSeenAt = minutesAgo(5);
    expect(codes(await tool.run(A, { item: 'suya' }))).toEqual(['AGENT_OFFLINE']);
  });

  it('notes an unavailable item', async () => {
    const r = await tool.run(A, { item: 'water' });
    expect(codes(r)).toEqual(['ITEM_UNAVAILABLE']);
    expect(r.item?.isAvailable).toBe(false);
  });

  it('lists candidates instead of guessing when the name matches several items', async () => {
    const r = await tool.run(A, { item: 'rice' });
    expect(r.item).toBeNull();
    expect(r.candidates.map((c) => c.name)).toEqual(['Fried Rice', 'Jollof Rice']);
    expect(r.findings).toEqual([]);
  });

  it('returns no item and no candidates when nothing matches', async () => {
    const r = await tool.run(A, { item: 'pizza' });
    expect(r.item).toBeNull();
    expect(r.candidates).toEqual([]);
  });

  it('prefers an exact name over a longer partial match', async () => {
    const r = await tool.run(A, { item: 'water' });
    expect(r.item?.name).toBe('Water');
  });

  it('treats a printer that prints every order as catching an item with no category', async () => {
    const r = await tool.run({ organizationId: 'org-c' }, { item: 'egusi soup' });
    expect(r.routedTo).toEqual([{ printerId: 'p-all', name: 'Everything', station: 'Kitchen', via: 'broadcast' }]);
    expect(codes(r)).toEqual([]);
  });

  it('says no docket printer exists, and does not also blame the item or the agent', async () => {
    const r = await tool.run({ organizationId: 'org-b' }, { item: 'jollof rice' });
    expect(codes(r)).toEqual(['NO_DOCKET_PRINTER']);
  });

  it('never returns another business\'s data, even for an identically named item', async () => {
    const a = await tool.run(A, { item: 'Jollof Rice' });
    const b = await tool.run({ organizationId: 'org-b' }, { item: 'Jollof Rice' });
    expect(a.item?.id).toBe('i-jollof');
    expect(b.item?.id).toBe('i-jollof-b');
    expect(JSON.stringify(b)).not.toContain('Kitchen');
    expect(JSON.stringify(b)).not.toContain('p-kitchen');
    expect(JSON.stringify(a)).not.toContain('i-jollof-b');
  });

  it('scopes every query to the organization it was given', async () => {
    db.jobs.push({ printerId: 'p-kitchen', organizationId: 'org-a', status: 'SENT', error: null, createdAt: minutesAgo(5), printerName: 'Kitchen', payload: { items: [{ itemName: 'Suya' }] } });
    await tool.run(A, { item: 'suya' });
    expect(calls.map((c) => c.model).sort()).toEqual(['menuItem', 'organization', 'printJob', 'printer']);
    for (const c of calls) {
      const scoped = c.where.organizationId ?? c.where.printer?.organizationId;
      expect(scoped).toBe('org-a');
    }
  });

  describe('with no item named', () => {
    it('checks the whole menu: what prints nowhere, the categories to add, and what prints twice', async () => {
      const r = await tool.run(A, {});
      expect(r.item).toBeNull();
      expect(codes(r)).toEqual(['ITEMS_PRINT_NOWHERE', 'ITEMS_PRINT_AT_MULTIPLE']);
      // Water is unavailable, so it is not counted, the same as the red box in the app.
      expect(r.overview).toEqual({
        itemsChecked: 6,
        printNowhere: { total: 3, examples: ['Egusi Soup', 'Fried Rice', 'Jollof Rice'], categories: [{ name: 'Rice', items: 2 }], withoutCategory: 1 },
        printAtSeveral: { total: 1, examples: [{ name: 'Pepper Soup', printers: ['Kitchen', 'Bar'] }] },
        failedDockets: 0,
      });
    });

    it('treats an empty or blank name as none', async () => {
      expect((await tool.run(A, { item: '' })).overview?.itemsChecked).toBe(6);
      expect((await tool.run(A, { item: '  ' })).overview?.itemsChecked).toBe(6);
      await expect(tool.run(A, { item: 42 })).rejects.toThrow();
    });

    it('finds nothing wrong when a printer prints every order', async () => {
      const r = await tool.run({ organizationId: 'org-c' }, {});
      expect(codes(r)).toEqual([]);
      expect(r.overview?.printNowhere.total).toBe(0);
    });

    it('says only that there is no docket printer, not that every item prints nowhere', async () => {
      const r = await tool.run({ organizationId: 'org-b' }, {});
      expect(codes(r)).toEqual(['NO_DOCKET_PRINTER']);
      expect(r.overview?.printNowhere.total).toBe(0);
    });

    it('counts failed dockets, but not failed bills or test prints, and reports an offline agent', async () => {
      const job = { printerId: 'p-kitchen', organizationId: 'org-a', status: 'FAILED', error: 'Printer connection timed out', createdAt: minutesAgo(30), printerName: 'Kitchen' };
      db.jobs.push({ ...job, payload: { items: [{ itemName: 'Suya' }] } }, { ...job, payload: { type: 'BILL' } }, { ...job, payload: { type: 'TEST' } });
      db.orgs['org-a'].printAgentLastSeenAt = minutesAgo(5);
      const r = await tool.run(A, {});
      expect(codes(r)).toEqual(['AGENT_OFFLINE', 'ITEMS_PRINT_NOWHERE', 'RECENT_JOB_FAILED', 'ITEMS_PRINT_AT_MULTIPLE']);
      expect(r.findings[2].evidence).toEqual({ failed: 1, printers: ['Kitchen'], errors: ['Printer connection timed out'] });
    });

    it('puts a failed docket ahead of items that only lack a category, such as a fee', async () => {
      const all = db.items;
      db.items = all.filter((i) => i.name !== 'Jollof Rice' && i.name !== 'Fried Rice');
      db.jobs.push({ printerId: 'p-kitchen', organizationId: 'org-a', status: 'FAILED', error: 'x', createdAt: minutesAgo(30), printerName: 'Kitchen', payload: { items: [{ itemName: 'Suya' }] } });
      const r = await tool.run(A, {});
      db.items = all;
      expect(codes(r)).toEqual(['RECENT_JOB_FAILED', 'ITEMS_PRINT_NOWHERE', 'ITEMS_PRINT_AT_MULTIPLE']);
      expect(r.findings[1].severity).toBe('note');
    });

    it('scopes every query to the organization and keeps names out of the trace', async () => {
      const r = await tool.run(A, {});
      expect(calls.map((c) => c.model).sort()).toEqual(['menuItem', 'organization', 'printJob', 'printer']);
      for (const c of calls) expect(c.where.organizationId ?? c.where.printer?.organizationId).toBe('org-a');
      const s = summarizeDiagnosis(r);
      expect(s.summary).toMatchObject({ itemFound: false, itemsChecked: 6, printNowhere: 3, printAtSeveral: 1, failedDockets: 0 });
      expect(JSON.stringify(s)).not.toMatch(/Jollof|Rice|Kitchen/);
    });
  });

  it('rejects a missing, empty or oversized item name', () => {
    expect(() => parseItemQuery({})).toThrow();
    expect(() => parseItemQuery({ item: '   ' })).toThrow();
    expect(() => parseItemQuery({ item: 'x'.repeat(101) })).toThrow();
    expect(() => parseItemQuery({ item: 42 })).toThrow();
    expect(parseItemQuery({ item: '  jollof ' })).toBe('jollof');
  });

  it('summarizes a result as codes and counts only', async () => {
    const r = await tool.run(A, { item: 'jollof' });
    const s = summarizeDiagnosis(r);
    expect(s.summary).toEqual({ itemFound: true, candidates: 0, docketPrinters: 2, routedTo: 0, agentOnline: true, findings: ['CATEGORY_NOT_ON_ANY_PRINTER'] });
    expect(JSON.stringify(s)).not.toContain('Jollof');
    expect(JSON.stringify(s)).not.toContain('Kitchen');
  });
});
