import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { BillReceipt, ReturnReceipt, formatBillEscPos, formatReturnEscPos } from './bill-escpos';
import { AGENT_ONLINE_WINDOW_MS } from './print-agent.guard';
import { printerRoutesItem } from './printing-routing';

export interface DocketOrderContext {
  id: string;
  tableName?: string | null;
  waiterName?: string | null;
  source: string;
  /** Printed large above the items, e.g. "ONLINE DELIVERY". Plain ASCII only. */
  heading?: string;
}

export interface DocketItem {
  id: string;
  menuItemId?: string | null;
  itemName: string;
  quantity: number;
  notes?: string | null;
}

type DocketType = 'NEW' | 'CANCELLED';

const ESC = '\x1b';
const GS = '\x1d';
const INIT = `${ESC}@`; // reset printer state
const BOLD_ON = `${ESC}E\x01`;
const BOLD_OFF = `${ESC}E\x00`;
const DOUBLE_HEIGHT_ON = `${GS}!\x01`;
const DOUBLE_HEIGHT_OFF = `${GS}!\x00`;
const CENTER = `${ESC}a\x01`;
const LEFT = `${ESC}a\x00`;
const CUT = `${GS}V\x00`;
// Generous feed before the cut — a docket handed off with its last line right at the tear edge
// gets its text sliced or crumpled; this leaves clean blank paper to hold/tear by.
const FEED_LINES = '\n\n\n\n\n\n';

// Stale-job cutoff: if a print agent has been offline long enough that a pending job is this
// old, it's no longer "immediate" — surface it as failed instead of silently printing a
// docket for an order from an hour ago once the agent reconnects.
const STALE_JOB_MS = 10 * 60 * 1000;

// A docket whose printer could not be reached (a printer that briefly drops off the network
// is the usual cause) is put back in the queue instead of being left failed for someone to
// notice. Total tries per docket, and the pause before each retry so a printer that is
// restarting its network link gets a moment. Retries stop once the job is older than
// STALE_JOB_MS, so a late docket never prints for an order that has long since been served.
const MAX_DOCKET_ATTEMPTS = 3;
const DOCKET_RETRY_DELAY_MS = 15 * 1000;

// Kulode's backend runs off-premise and has no route to a printer's private LAN IP (e.g.
// 192.168.1.50) — only something physically on that network can reach it. So instead of
// printing directly, this service just queues one PrintJob row per (order, printer) and a
// small on-premise print agent (see PrintAgentController) polls for pending jobs, does the
// actual local TCP socket write to the printer, and reports the result back.
@Injectable()
export class PrintingService {
  private readonly logger = new Logger(PrintingService.name);

  constructor(
    private prisma: PrismaService,
    @Optional() private analytics?: AnalyticsService,
  ) {}

  async dispatchDocketsForNewItems(
    organizationId: string,
    order: DocketOrderContext,
    newItems: DocketItem[],
  ): Promise<void> {
    return this.dispatchDockets(organizationId, order, newItems, 'NEW');
  }

  // Same routing/filtering as a new-order docket, but the ticket is visibly marked CANCELLED so
  // kitchen/bar staff know to stop or discard the items rather than start them.
  async dispatchDocketsForCancellation(
    organizationId: string,
    order: DocketOrderContext,
    cancelledItems: DocketItem[],
  ): Promise<void> {
    return this.dispatchDockets(organizationId, order, cancelledItems, 'CANCELLED');
  }

  private async dispatchDockets(
    organizationId: string,
    order: DocketOrderContext,
    items: DocketItem[],
    docketType: DocketType,
  ): Promise<void> {
    if (items.length === 0) return;

    // printsDockets is off for a printer that only prints bills (a cashier's desk printer).
    const printers = await this.prisma.printer.findMany({
      where: { organizationId, isActive: true, printsDockets: true },
      include: { categories: { select: { categoryId: true } } },
    });
    if (printers.length === 0) {
      // Otherwise this is a totally silent no-op — no PrintJob row, nothing in the printers
      // UI, nothing anywhere — which is exactly what made a real "why didn't this print"
      // report impossible to diagnose from logs alone.
      this.logger.warn(
        `No active docket printer configured for org ${organizationId} — skipping ${docketType} docket for order ${order.id}`,
      );
      return;
    }

    const menuItemIds = [...new Set(items.map((i) => i.menuItemId).filter((id): id is string => !!id))];
    const menuItemCategories =
      menuItemIds.length > 0
        ? await this.prisma.menuItemCategory.findMany({
            where: { menuItemId: { in: menuItemIds } },
            select: { menuItemId: true, categoryId: true },
          })
        : [];
    const categoryIdsByMenuItem = new Map<string, Set<string>>();
    for (const mc of menuItemCategories) {
      const set = categoryIdsByMenuItem.get(mc.menuItemId) ?? new Set<string>();
      set.add(mc.categoryId);
      categoryIdsByMenuItem.set(mc.menuItemId, set);
    }

    const jobsCreated = await Promise.all(
      printers.map(async (printer) => {
        const printerItems = items.filter((item) =>
          printerRoutesItem(printer, item.menuItemId ? categoryIdsByMenuItem.get(item.menuItemId) : undefined),
        );

        if (printerItems.length === 0) return false;

        const payload = {
          orderId: order.id,
          tableName: order.tableName ?? null,
          waiterName: order.waiterName ?? null,
          source: order.source,
          type: docketType,
          items: printerItems.map((i) => ({ itemName: i.itemName, quantity: i.quantity, notes: i.notes ?? null })),
          station: printer.station,
          printedAt: new Date().toISOString(),
          // base64-encoded: the raw ESC/POS bytes include a literal null byte (the
          // "cut paper" command), which Postgres text/JSON columns reject outright.
          // Only decoded back to raw bytes by the agent, right before writing to the printer.
          escposText: Buffer.from(
            this.formatDocketEscPos(printer.station, order, printerItems, docketType),
            'binary',
          ).toString('base64'),
        };

        await this.prisma.printJob.create({
          data: { orderId: order.id, printerId: printer.id, payload },
        });
        return true;
      }),
    );

    if (!jobsCreated.some(Boolean)) {
      // Every configured printer filtered out every item via category routing — as silent as
      // the "no printers at all" case above, but points at a different fix (assign the item's
      // category to a printer, or clear the printer's category list to broadcast everything).
      this.logger.warn(
        `${printers.length} printer(s) configured for org ${organizationId} but none matched any of the ` +
          `${items.length} item(s) on order ${order.id} — check printer category routing`,
      );
    }
  }

  // Queues a small test page for one printer, so whoever is setting up can prove the whole
  // chain (Tarione > agent > printer) without placing an order. Returns the job id so the
  // settings page can watch for the agent's result.
  async queueTestPrint(organizationId: string, printerId: string): Promise<{ jobId: string }> {
    const printer = await this.prisma.printer.findFirst({ where: { id: printerId, organizationId } });
    if (!printer) throw new NotFoundException('Printer not found');

    const text = [
      INIT,
      CENTER, BOLD_ON, DOUBLE_HEIGHT_ON, 'TEST PRINT\n', DOUBLE_HEIGHT_OFF, BOLD_OFF,
      '\n',
      `${printer.name}\n`,
      `${printer.station}\n`,
      `${new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}\n`,
      '\n',
      'If you can read this, the printer\n',
      'is set up correctly.\n',
      LEFT,
      FEED_LINES,
      CUT,
    ].join('');

    const job = await this.prisma.printJob.create({
      data: {
        printerId: printer.id,
        payload: {
          type: 'TEST',
          station: printer.station,
          printedAt: new Date().toISOString(),
          escposText: Buffer.from(text, 'binary').toString('base64'),
        },
      },
    });
    return { jobId: job.id };
  }

  // Sends a customer bill/receipt to every active printer marked "prints bills". Returns
  // queued: false when there is none, so the caller can fall back to the browser's own print
  // dialog — which is how every bill was printed before this existed. orderId is null for a
  // preview printed before the order has been placed.
  async queueBill(
    organizationId: string,
    receipt: BillReceipt,
    orderId: string | null,
  ): Promise<{ queued: boolean; agentOffline?: boolean; printers: string[]; jobIds: string[] }> {
    return this.queueEscPos(organizationId, orderId, receipt.table?.name ?? null, (width) => formatBillEscPos(receipt, width));
  }

  // The same for the slip handed over when goods are taken back, which goes to the bill printers too.
  async queueReturnReceipt(
    organizationId: string,
    receipt: ReturnReceipt,
    orderId: string,
  ): Promise<{ queued: boolean; agentOffline?: boolean; printers: string[]; jobIds: string[] }> {
    return this.queueEscPos(organizationId, orderId, null, (width) => formatReturnEscPos(receipt, width));
  }

  private async queueEscPos(
    organizationId: string,
    orderId: string | null,
    tableName: string | null,
    render: (paperWidthMm: number) => string,
  ): Promise<{ queued: boolean; agentOffline?: boolean; printers: string[]; jobIds: string[] }> {
    const printers = await this.prisma.printer.findMany({
      where: { organizationId, isActive: true, printsBills: true },
      orderBy: { name: 'asc' },
    });
    if (printers.length === 0) return { queued: false, printers: [], jobIds: [] };

    // A docket can wait a minute for the agent to come back; a guest waiting for the bill can't.
    // With the agent offline, say so, and let the POS print through the browser straight away.
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { printAgentLastSeenAt: true },
    });
    const lastSeenAt = organization?.printAgentLastSeenAt;
    if (!lastSeenAt || Date.now() - lastSeenAt.getTime() >= AGENT_ONLINE_WINDOW_MS) {
      return { queued: false, agentOffline: true, printers: printers.map((p) => p.name), jobIds: [] };
    }

    const jobs = await Promise.all(
      printers.map((printer) =>
        this.prisma.printJob.create({
          data: {
            orderId,
            printerId: printer.id,
            payload: {
              type: 'BILL',
              orderId,
              tableName,
              station: printer.station,
              printedAt: new Date().toISOString(),
              escposText: Buffer.from(render(printer.paperWidthMm), 'binary').toString('base64'),
            },
          },
        }),
      ),
    );
    return { queued: true, printers: printers.map((p) => p.name), jobIds: jobs.map((j) => j.id) };
  }

  async getJobStatus(organizationId: string, jobId: string) {
    const job = await this.prisma.printJob.findFirst({
      where: { id: jobId, printer: { organizationId } },
      select: { id: true, status: true, error: true },
    });
    if (!job) throw new NotFoundException('Print job not found');
    return job;
  }

  // Re-queues a previously failed job so the agent picks it up on its next poll — used by the
  // "reprint" action on the order screen.
  async retryJob(organizationId: string, jobId: string): Promise<void> {
    const job = await this.prisma.printJob.findFirst({ where: { id: jobId, printer: { organizationId } } });
    if (!job) return;

    // attempts back to 0: a reprint someone asked for gets the full automatic-retry allowance
    // again and is picked up on the next poll, without the pause automatic retries wait for.
    await this.prisma.printJob.update({
      where: { id: job.id },
      data: { status: 'PENDING', error: null, attempts: 0 },
    });
  }

  // Called by the print agent's poll loop. Atomically claims pending jobs (flips them to
  // DISPATCHED) so two overlapping polls — or a slow one running long — never hand the same
  // job to the agent twice.
  async claimPendingJobs(organizationId: string) {
    const staleCutoff = new Date(Date.now() - STALE_JOB_MS);

    // A job waiting on an automatic retry (attempts > 0) is held back until its pause is over;
    // updatedAt is when it was put back in the queue.
    const retryReadyCutoff = new Date(Date.now() - DOCKET_RETRY_DELAY_MS);

    const jobs = await this.prisma.printJob.findMany({
      where: {
        status: 'PENDING',
        printer: { organizationId },
        createdAt: { gte: staleCutoff },
        OR: [{ attempts: 0 }, { updatedAt: { lte: retryReadyCutoff } }],
      },
      include: {
        printer: {
          select: { id: true, name: true, station: true, connectionType: true, ipAddress: true, port: true, devicePath: true },
        },
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });

    // Anything past the cutoff that never got printed is dead — fail it out rather than
    // leaving it PENDING forever (which would otherwise print a very late, confusing docket
    // the moment an agent eventually reconnects).
    await this.prisma.printJob.updateMany({
      where: { status: 'PENDING', printer: { organizationId }, createdAt: { lt: staleCutoff } },
      data: { status: 'FAILED', error: 'No print agent picked up this job in time' },
    });

    if (jobs.length === 0) return [];

    // Claim each job only if it is still PENDING, and hand back only the ones this call claimed.
    // Two agents running for the same org (installed twice, or on two PCs) poll every 2 seconds;
    // with a plain read-then-mark, both could read the same PENDING jobs before either marked
    // them, and every such docket printed twice. Postgres makes the second conditional update
    // wait for the first and then match nothing, so exactly one poll gets each job.
    const claimed = await Promise.all(
      jobs.map(async (job) => {
        const result = await this.prisma.printJob.updateMany({
          where: { id: job.id, status: 'PENDING' },
          data: { status: 'DISPATCHED' },
        });
        return result.count === 1 ? job : null;
      }),
    );

    return claimed.filter((job): job is (typeof jobs)[number] => job !== null).map((job) => ({
      id: job.id,
      printer: {
        id: job.printer.id,
        name: job.printer.name,
        station: job.printer.station,
        connectionType: job.printer.connectionType,
        ipAddress: job.printer.ipAddress,
        port: job.printer.port,
        devicePath: job.printer.devicePath,
      },
      escposText: (job.payload as { escposText?: string }).escposText ?? '',
    }));
  }

  async reportJobResult(organizationId: string, jobId: string, status: 'SENT' | 'FAILED', error?: string) {
    const job = await this.prisma.printJob.findFirst({
      where: { id: jobId, printer: { organizationId } },
      include: { printer: { include: { organization: { select: { name: true } } } } },
    });
    if (!job) return;
    const orgLabel = `${job.printer.organization.name} (${organizationId})`;

    const jobType = (job.payload as { type?: string } | null)?.type;
    // Only kitchen/bar dockets are retried. A test print has nobody waiting on it and a bill is
    // better re-sent by the cashier than to appear on its own a minute later.
    const willRetry =
      status === 'FAILED' &&
      !!job.orderId &&
      (jobType === 'NEW' || jobType === 'CANCELLED') &&
      job.attempts + 1 < MAX_DOCKET_ATTEMPTS &&
      Date.now() - job.createdAt.getTime() < STALE_JOB_MS;

    await this.prisma.printJob.update({
      where: { id: job.id },
      data: {
        status: willRetry ? 'PENDING' : status,
        error: status === 'FAILED' ? (error ?? 'Unknown error') : null,
        printedAt: status === 'SENT' ? new Date() : job.printedAt,
        attempts: { increment: 1 },
      },
    });

    this.analytics?.capture(organizationId, 'print_job_result', {
      status,
      job_type: (job.payload as { type?: string } | null)?.type ?? 'UNKNOWN',
      attempts: job.attempts + 1,
    });

    if (willRetry) {
      this.logger.warn(
        `Print agent reported failure for job ${jobId} (org ${orgLabel}), retrying (attempt ${job.attempts + 1} of ${MAX_DOCKET_ATTEMPTS}): ${error}`,
      );
    } else if (status === 'FAILED') {
      this.logger.warn(`Print agent reported failure for job ${jobId} (org ${orgLabel}): ${error}`);
    } else {
      this.logger.log(`Print agent confirmed job ${jobId} printed successfully (org ${orgLabel})`);
    }
  }

  private formatDocketEscPos(
    station: string,
    order: DocketOrderContext,
    items: DocketItem[],
    docketType: DocketType,
  ): string {
    const lines: string[] = [];
    const isCancelled = docketType === 'CANCELLED';

    lines.push(INIT);
    lines.push(CENTER, BOLD_ON, DOUBLE_HEIGHT_ON, `${station}\n`, DOUBLE_HEIGHT_OFF, BOLD_OFF);
    if (isCancelled) {
      lines.push(BOLD_ON, DOUBLE_HEIGHT_ON, '*** CANCELLED ***\n', DOUBLE_HEIGHT_OFF, BOLD_OFF);
    }
    if (order.heading) lines.push(BOLD_ON, `${order.heading}\n`, BOLD_OFF);
    lines.push(LEFT);
    lines.push('\n');
    if (order.tableName) lines.push(`Table: ${order.tableName}\n`);
    if (order.waiterName) lines.push(`Waiter: ${order.waiterName}\n`);
    lines.push(`Order: ${order.id.slice(0, 8)}\n`);
    lines.push(`${new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}\n`);
    lines.push('\n--------------------------------\n\n');

    for (const item of items) {
      const prefix = isCancelled ? 'VOID ' : '';
      // Double-height item lines — this is the one thing kitchen/bar staff actually need to read
      // at a glance from across the station, everything else here is just context.
      lines.push(BOLD_ON, DOUBLE_HEIGHT_ON, `${prefix}${item.quantity} x ${item.itemName}\n`, DOUBLE_HEIGHT_OFF, BOLD_OFF);
      if (item.notes) lines.push(`  Note: ${item.notes}\n`);
      lines.push('\n');
    }

    lines.push('--------------------------------\n');
    lines.push(FEED_LINES);
    lines.push(CUT);

    return lines.join('');
  }
}
