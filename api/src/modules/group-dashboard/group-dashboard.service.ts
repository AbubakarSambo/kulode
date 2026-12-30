import { Injectable, Logger } from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { percentageChange, PosDashboardService } from '../orders/pos-dashboard.service';
import { ReportFilterDto } from '../reports/dto';

// How many businesses are totalled at once — each one is about a dozen queries, so this keeps one
// viewer with many businesses from taking over the database connection pool.
const CONCURRENCY = 3;

type SalesBox = Awaited<ReturnType<PosDashboardService['getSalesBox']>>;

/**
 * "All businesses": the POS dashboard's Sales card for every business the user can already open
 * that dashboard for, plus a total. The list always comes from the user's own memberships — the
 * request carries no organisation ids.
 */
@Injectable()
export class GroupDashboardService {
  private readonly logger = new Logger(GroupDashboardService.name);

  constructor(
    private readonly authService: AuthService,
    private readonly posDashboardService: PosDashboardService,
  ) {}

  async getSummary(userId: string, filter: ReportFilterDto) {
    const organizations = (await this.authService.getMyOrganizations(userId)).filter((o) => o.hasSalesDashboard);

    const results: Array<{ organizationId: string; organizationName: string; box: SalesBox | null }> = [];
    for (let i = 0; i < organizations.length; i += CONCURRENCY) {
      results.push(
        ...(await Promise.all(
          organizations.slice(i, i + CONCURRENCY).map(async ({ organizationId, organizationName }) => {
            try {
              // Each org's own shift hours decide its business day, as on its dashboard.
              const box = await this.posDashboardService.getSalesBox(organizationId, filter);
              return { organizationId, organizationName, box };
            } catch (err) {
              this.logger.error(`Sales summary failed for org ${organizationId}: ${err instanceof Error ? err.message : err}`);
              return { organizationId, organizationName, box: null };
            }
          }),
        )),
      );
    }

    const loaded = results.flatMap((r) => (r.box ? [r.box] : []));
    const sum = (pick: (box: SalesBox) => number) => Math.round(loaded.reduce((total, box) => total + pick(box), 0) * 100) / 100;
    const salesTotal = sum((b) => b.sales.total);

    return {
      totals: {
        sales: {
          total: salesTotal,
          change: percentageChange(salesTotal, sum((b) => b.previousSalesTotal)),
          paymentCount: sum((b) => b.sales.paymentCount),
        },
        closedOrders: sum((b) => b.orderCount),
        open: { count: sum((b) => b.orderBreakdown.open.count), amount: sum((b) => b.orderBreakdown.open.amount) },
        paid: sum((b) => b.paymentBreakdown.paid.amount),
        other: sum((b) => b.paymentBreakdown.other.amount),
        complimentary: sum((b) => b.paymentBreakdown.complimentary.amount),
        owed: sum((b) => b.paymentBreakdown.owed.amount),
        // US dollar items, never added to the naira figures above.
        usd: { total: sum((b) => b.usd.total), openTotal: sum((b) => b.usd.openTotal) },
        // Businesses left out of the figures above because they couldn't be loaded.
        failedCount: results.length - loaded.length,
      },
      // Biggest seller first; any that failed to load go last.
      businesses: results
        .sort((a, b) => (b.box?.sales.total ?? -Infinity) - (a.box?.sales.total ?? -Infinity))
        .map(({ organizationId, organizationName, box }) => ({
          organizationId,
          organizationName,
          summary: box && {
            sales: box.sales,
            closedOrders: box.orderCount,
            open: box.orderBreakdown.open,
            paid: box.paymentBreakdown.paid.amount,
            other: box.paymentBreakdown.other.amount,
            complimentary: box.paymentBreakdown.complimentary.amount,
            owed: box.paymentBreakdown.owed.amount,
            usd: { total: box.usd.total, openTotal: box.usd.openTotal },
          },
        })),
    };
  }
}
