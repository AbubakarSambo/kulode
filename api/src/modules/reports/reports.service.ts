import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  addDaysToDate,
  applyShiftHours,
  businessDateFor,
  periodDates,
  SHIFT_HOURS_SELECT,
  ShiftHours,
  shiftHoursOf,
} from '../../common';

const DAY_MS = 24 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' moved by whole months, the day clamped to the target month's length. */
function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/** Days in an inclusive 'YYYY-MM-DD' range. */
function daysInRange(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
}
import { ReportFilterDto, ReportPeriod } from './dto';

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  private async getOrgShiftHours(organizationId: string): Promise<ShiftHours> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: SHIFT_HOURS_SELECT,
    });
    return shiftHoursOf(org);
  }

  /**
   * The report window: `from`/`to` are the organization's calendar dates, `startDate`/`endDate`
   * the instants they cover on its shift hours, in its own timezone.
   */
  private async getDateRange(
    organizationId: string,
    filter: ReportFilterDto,
  ): Promise<{ startDate: Date; endDate: Date; from: string; to: string; shift: ShiftHours }> {
    const shift = await this.getOrgShiftHours(organizationId);
    const today = businessDateFor(new Date(), shift);
    const { from, to } = periodDates(filter.period, today, {
      startDate: filter.startDate,
      endDate: filter.endDate,
      customStart: 'month',
    });
    return { ...applyShiftHours(from, to, shift), from, to, shift };
  }

  /** The period a summary is compared with: the same span a month, quarter or year earlier, or just before it. */
  private getPreviousDateRange(from: string, to: string, period: ReportPeriod | string, shift: ShiftHours): { startDate: Date; endDate: Date } {
    const monthsBack =
      period === ReportPeriod.THIS_MONTH || period === ReportPeriod.LAST_MONTH
        ? 1
        : period === ReportPeriod.THIS_QUARTER || period === ReportPeriod.LAST_QUARTER
          ? 3
          : period === ReportPeriod.THIS_YEAR || period === ReportPeriod.LAST_YEAR
            ? 12
            : 0;
    if (monthsBack > 0) return applyShiftHours(addMonths(from, -monthsBack), addMonths(to, -monthsBack), shift);
    // Anything else: the equally long run of days just before it.
    const days = daysInRange(from, to);
    return applyShiftHours(addDaysToDate(from, -days), addDaysToDate(to, -days), shift);
  }

  private calculatePercentageChange(current: number, previous: number): number {
    if (previous === 0) {
      return current > 0 ? 100 : 0;
    }
    return Number((((current - previous) / previous) * 100).toFixed(2));
  }

  async getSummary(organizationId: string, filter: ReportFilterDto) {
    const { startDate, endDate, from, to, shift } = await this.getDateRange(organizationId, filter);

    // Get previous period range for PoP calculations
    const prevRange = this.getPreviousDateRange(from, to, filter.period || 'THIS_MONTH', shift);

    // Get total income (payments received)
    const payments = await this.prisma.payment.aggregate({
      where: {
        organizationId,
        paymentDate: { gte: startDate, lte: endDate },
      },
      _sum: { amount: true },
      _count: true,
    });

    // Get total expenses
    const expenses = await this.prisma.expense.aggregate({
      where: {
        organizationId,
        expenseDate: { gte: startDate, lte: endDate },
        deletedAt: null,
      },
      _sum: { amount: true },
      _count: true,
    });

    // Get previous period income
    const prevPayments = await this.prisma.payment.aggregate({
      where: {
        organizationId,
        paymentDate: { gte: prevRange.startDate, lte: prevRange.endDate },
      },
      _sum: { amount: true },
    });

    // Get previous period expenses
    const prevExpenses = await this.prisma.expense.aggregate({
      where: {
        organizationId,
        expenseDate: { gte: prevRange.startDate, lte: prevRange.endDate },
        deletedAt: null,
      },
      _sum: { amount: true },
    });

    // Get cumulative payments (since inception)
    const allPayments = await this.prisma.payment.aggregate({
      where: { organizationId },
      _sum: { amount: true },
    });

    // Get cumulative expenses (since inception)
    const allExpenses = await this.prisma.expense.aggregate({
      where: { organizationId, deletedAt: null },
      _sum: { amount: true },
    });

    // Get unpaid/overdue invoice totals (outstanding receivables)
    const unpaidInvoices = await this.prisma.invoice.aggregate({
      where: {
        organizationId,
        status: { in: ['SENT', 'PARTIALLY_PAID', 'OVERDUE'] },
        deletedAt: null,
      },
      _sum: { total: true, amountPaid: true },
    });

    // Get invoice stats for active period
    const invoices = await this.prisma.invoice.groupBy({
      by: ['status'],
      where: {
        organizationId,
        issueDate: { gte: startDate, lte: endDate },
        deletedAt: null,
      },
      _count: true,
      _sum: { total: true },
    });

    const totalIncome = Number(payments._sum.amount || 0);
    const totalExpenses = Number(expenses._sum.amount || 0);
    const profit = totalIncome - totalExpenses;

    const prevIncome = Number(prevPayments._sum.amount || 0);
    const prevExpensesVal = Number(prevExpenses._sum.amount || 0);
    const prevProfit = prevIncome - prevExpensesVal;

    const incomeChange = this.calculatePercentageChange(totalIncome, prevIncome);
    const expensesChange = this.calculatePercentageChange(totalExpenses, prevExpensesVal);
    const profitChange = this.calculatePercentageChange(profit, prevProfit);

    const cumulativeCash = Number(allPayments._sum.amount || 0) - Number(allExpenses._sum.amount || 0);
    const totalOutstanding = Number(unpaidInvoices._sum.total || 0) - Number(unpaidInvoices._sum.amountPaid || 0);

    // Compute average monthly burn rate for active period
    const diffMonths = Math.max(
      1,
      (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
        (Number(to.slice(5, 7)) - Number(from.slice(5, 7))) +
        1
    );
    const monthlyBurn = totalExpenses / diffMonths;
    const runwayMonths = monthlyBurn > 0 ? (cumulativeCash > 0 ? cumulativeCash / monthlyBurn : 0) : null;

    // Calculate totals by invoice status
    const invoiceStats = invoices.reduce(
      (acc, inv) => {
        acc[inv.status.toLowerCase()] = {
          count: inv._count,
          total: Number(inv._sum.total || 0),
        };
        return acc;
      },
      {} as Record<string, { count: number; total: number }>,
    );

    // Compute Insights
    const insights: { id: string; type: 'info' | 'warning' | 'critical'; title: string; message: string }[] = [];

    // 1. Runway Warning
    if (runwayMonths !== null) {
      if (runwayMonths < 3) {
        insights.push({
          id: 'low-runway',
          type: 'critical',
          title: 'Critical Cash Runway',
          message: `Your cash runway is currently ${runwayMonths.toFixed(1)} months. Consider accelerating overdue invoice collection or optimizing operational expenses.`,
        });
      } else if (runwayMonths < 6) {
        insights.push({
          id: 'low-runway',
          type: 'warning',
          title: 'Low Cash Runway',
          message: `Your cash runway is currently ${runwayMonths.toFixed(1)} months. We recommend reviewing outstanding receivables to safeguard cash flow.`,
        });
      }
    }

    // 2. Client Concentration
    const topClientPayment = await this.prisma.$queryRaw<{ client_name: string; total: number }[]>`
      SELECT 
        c.name as client_name,
        SUM(p.amount)::numeric as total
      FROM payments p
      JOIN invoices i ON p.invoice_id = i.id
      JOIN clients c ON i.client_id = c.id
      WHERE p.organization_id = ${organizationId}
        AND p.payment_date >= ${startDate}
        AND p.payment_date <= ${endDate}
      GROUP BY c.id, c.name
      ORDER BY total DESC
      LIMIT 1
    `;

    if (topClientPayment && topClientPayment.length > 0 && totalIncome > 0) {
      const topClientRatio = (Number(topClientPayment[0].total) / totalIncome) * 100;
      if (topClientRatio > 30) {
        insights.push({
          id: 'client-concentration',
          type: 'warning',
          title: 'Client Concentration Risk',
          message: `${topClientPayment[0].client_name} accounts for ${topClientRatio.toFixed(1)}% of your income this period. High dependency detected; consider diversifying your client base.`,
        });
      }
    }

    // 3. Burn Rate Spike
    if (expensesChange > 20) {
      insights.push({
        id: 'expense-spike',
        type: 'warning',
        title: 'Expense Spike Detected',
        message: `Your expenses have increased by ${expensesChange.toFixed(1)}% compared to the prior period. Check your category breakdown to isolate the increase.`,
      });
    }

    // 4. Receivables Collector
    if (totalIncome > 0) {
      const receivablesRatio = (totalOutstanding / totalIncome) * 100;
      if (receivablesRatio > 30) {
        insights.push({
          id: 'receivables-leak',
          type: 'info',
          title: 'High Receivables Balance',
          message: `Outstanding overdue invoices equal ${receivablesRatio.toFixed(1)}% of your total income. Consider enabling automated reminders on pending invoices.`,
        });
      }
    }

    return {
      period: { startDate, endDate },
      income: {
        total: totalIncome,
        paymentCount: payments._count,
        change: incomeChange,
      },
      expenses: {
        total: totalExpenses,
        expenseCount: expenses._count,
        change: expensesChange,
      },
      profit,
      profitChange,
      profitMargin: totalIncome > 0 ? ((profit / totalIncome) * 100).toFixed(2) : 0,
      cumulativeCash,
      runwayMonths,
      invoices: invoiceStats,
      insights,
    };
  }

  async getIncomeBreakdown(organizationId: string, filter: ReportFilterDto) {
    const { startDate, endDate } = await this.getDateRange(organizationId, filter);

    // Income by month
    const monthlyIncome = await this.prisma.$queryRaw<
      { month: string; total: number; count: number }[]
    >`
      SELECT 
        TO_CHAR(payment_date, 'YYYY-MM') as month,
        SUM(amount)::numeric as total,
        COUNT(*)::integer as count
      FROM payments
      WHERE organization_id = ${organizationId}
        AND payment_date >= ${startDate}
        AND payment_date <= ${endDate}
      GROUP BY TO_CHAR(payment_date, 'YYYY-MM')
      ORDER BY month
    `;

    // Income by payment method
    const byMethod = await this.prisma.payment.groupBy({
      by: ['paymentMethod'],
      where: {
        organizationId,
        paymentDate: { gte: startDate, lte: endDate },
      },
      _sum: { amount: true },
      _count: true,
    });

    // Top clients by payment
    const topClients = await this.prisma.$queryRaw<
      { client_id: string; client_name: string; total: number; count: number }[]
    >`
      SELECT 
        c.id as client_id,
        c.name as client_name,
        SUM(p.amount)::numeric as total,
        COUNT(*)::integer as count
      FROM payments p
      JOIN invoices i ON p.invoice_id = i.id
      JOIN clients c ON i.client_id = c.id
      WHERE p.organization_id = ${organizationId}
        AND p.payment_date >= ${startDate}
        AND p.payment_date <= ${endDate}
      GROUP BY c.id, c.name
      ORDER BY total DESC
      LIMIT 10
    `;

    return {
      period: { startDate, endDate },
      monthly: monthlyIncome,
      byPaymentMethod: byMethod.map((m) => ({
        method: m.paymentMethod,
        total: Number(m._sum.amount || 0),
        count: m._count,
      })),
      topClients: topClients.map((c) => ({
        clientId: c.client_id,
        clientName: c.client_name,
        total: Number(c.total),
        paymentCount: c.count,
      })),
    };
  }

  async getExpenseBreakdown(organizationId: string, filter: ReportFilterDto) {
    const { startDate, endDate } = await this.getDateRange(organizationId, filter);

    // Expenses by month
    const monthlyExpenses = await this.prisma.$queryRaw<
      { month: string; total: number; count: number }[]
    >`
      SELECT 
        TO_CHAR(expense_date, 'YYYY-MM') as month,
        SUM(amount)::numeric as total,
        COUNT(*)::integer as count
      FROM expenses
      WHERE organization_id = ${organizationId}
        AND expense_date >= ${startDate}
        AND expense_date <= ${endDate}
        AND deleted_at IS NULL
      GROUP BY TO_CHAR(expense_date, 'YYYY-MM')
      ORDER BY month
    `;

    // Expenses by category
    const byCategory = await this.prisma.$queryRaw<
      { category_id: string | null; category_name: string; total: number; count: number }[]
    >`
      SELECT 
        ec.id as category_id,
        COALESCE(ec.name, 'Uncategorized') as category_name,
        SUM(e.amount)::numeric as total,
        COUNT(*)::integer as count
      FROM expenses e
      LEFT JOIN expense_categories ec ON e.category_id = ec.id
      WHERE e.organization_id = ${organizationId}
        AND e.expense_date >= ${startDate}
        AND e.expense_date <= ${endDate}
        AND e.deleted_at IS NULL
      GROUP BY ec.id, ec.name
      ORDER BY total DESC
    `;

    return {
      period: { startDate, endDate },
      monthly: monthlyExpenses,
      byCategory: byCategory.map((c) => ({
        categoryId: c.category_id,
        categoryName: c.category_name,
        total: Number(c.total),
        count: c.count,
      })),
    };
  }

  async getOutstandingInvoices(organizationId: string) {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        organizationId,
        status: { in: ['SENT', 'PARTIALLY_PAID', 'OVERDUE'] },
        deletedAt: null,
      },
      include: {
        client: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { dueDate: 'asc' },
    });

    const now = new Date();
    const summary = {
      totalOutstanding: 0,
      overdueCount: 0,
      overdueAmount: 0,
    };

    const processed = invoices.map((inv) => {
      const outstanding = Number(inv.total) - Number(inv.amountPaid);
      const isOverdue = new Date(inv.dueDate) < now && inv.status !== 'PAID';
      
      summary.totalOutstanding += outstanding;
      if (isOverdue) {
        summary.overdueCount++;
        summary.overdueAmount += outstanding;
      }

      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        client: inv.client,
        total: Number(inv.total),
        amountPaid: Number(inv.amountPaid),
        outstanding,
        dueDate: inv.dueDate,
        isOverdue,
        daysPastDue: isOverdue
          ? Math.floor((now.getTime() - new Date(inv.dueDate).getTime()) / (1000 * 60 * 60 * 24))
          : 0,
      };
    });

    return {
      summary,
      invoices: processed,
    };
  }

  async getTopServices(organizationId: string, filter: ReportFilterDto) {
    const { startDate, endDate } = await this.getDateRange(organizationId, filter);

    const services = await this.prisma.$queryRaw<
      { id: string; label: string; revenue: number; volume: number; count: number }[]
    >`
      SELECT 
        ii.service_item_id as id,
        COALESCE(si.name, ii.description) as label,
        SUM(ii.amount)::numeric as revenue,
        SUM(ii.quantity)::numeric as volume,
        COUNT(ii.id)::integer as count
      FROM invoice_items ii
      JOIN invoices i ON ii.invoice_id = i.id
      LEFT JOIN service_items si ON ii.service_item_id = si.id
      WHERE i.organization_id = ${organizationId}
        AND ii.service_item_id IS NOT NULL
        AND i.status IN ('PAID', 'PARTIALLY_PAID')
        AND i.issue_date >= ${startDate}
        AND i.issue_date <= ${endDate}
        AND i.deleted_at IS NULL
      GROUP BY ii.service_item_id, si.name, ii.description
      ORDER BY revenue DESC
    `;

    return { 
      period: { startDate, endDate }, 
      services: services.map(s => ({
        id: s.id,
        label: s.label,
        revenue: Number(s.revenue || 0),
        volume: Number(s.volume || 0),
        count: Number(s.count || 0)
      })) 
    };
  }

  async getTopProducts(organizationId: string, filter: ReportFilterDto) {
    const { startDate, endDate } = await this.getDateRange(organizationId, filter);

    const products = await this.prisma.$queryRaw<
      { id: string; label: string; revenue: number; volume: number; count: number }[]
    >`
      SELECT 
        ii.inventory_item_id as id,
        COALESCE(inv.name, ii.description) as label,
        SUM(ii.amount)::numeric as revenue,
        SUM(ii.quantity)::numeric as volume,
        COUNT(ii.id)::integer as count
      FROM invoice_items ii
      JOIN invoices i ON ii.invoice_id = i.id
      LEFT JOIN inventory_items inv ON ii.inventory_item_id = inv.id
      WHERE i.organization_id = ${organizationId}
        AND ii.inventory_item_id IS NOT NULL
        AND i.status IN ('PAID', 'PARTIALLY_PAID')
        AND i.issue_date >= ${startDate}
        AND i.issue_date <= ${endDate}
        AND i.deleted_at IS NULL
      GROUP BY ii.inventory_item_id, inv.name, ii.description
      ORDER BY revenue DESC
    `;

    return { 
      period: { startDate, endDate }, 
      products: products.map(p => ({
        id: p.id,
        label: p.label,
        revenue: Number(p.revenue || 0),
        volume: Number(p.volume || 0),
        count: Number(p.count || 0)
      })) 
    };
  }

  async getCashflow(organizationId: string, filter: ReportFilterDto) {
    const { startDate, endDate, from, to } = await this.getDateRange(organizationId, filter);

    // Monthly income
    const monthlyIncome = await this.prisma.$queryRaw<{ month: string; total: number }[]>`
      SELECT 
        TO_CHAR(payment_date, 'YYYY-MM') as month,
        SUM(amount)::numeric as total
      FROM payments
      WHERE organization_id = ${organizationId}
        AND payment_date >= ${startDate}
        AND payment_date <= ${endDate}
      GROUP BY TO_CHAR(payment_date, 'YYYY-MM')
      ORDER BY month
    `;

    // Monthly expenses
    const monthlyExpenses = await this.prisma.$queryRaw<{ month: string; total: number }[]>`
      SELECT 
        TO_CHAR(expense_date, 'YYYY-MM') as month,
        SUM(amount)::numeric as total
      FROM expenses
      WHERE organization_id = ${organizationId}
        AND expense_date >= ${startDate}
        AND expense_date <= ${endDate}
        AND deleted_at IS NULL
      GROUP BY TO_CHAR(expense_date, 'YYYY-MM')
      ORDER BY month
    `;

    // Combine into monthly cashflow
    const incomeMap = new Map(monthlyIncome.map((i) => [i.month, Number(i.total)]));
    const expenseMap = new Map(monthlyExpenses.map((e) => [e.month, Number(e.total)]));
    
    // Generate all months of the period (its calendar dates, not the UTC instants) to pad the timeline
    const allMonths = new Set<string>();
    for (let month = from.slice(0, 7); month <= to.slice(0, 7); month = addMonths(`${month}-01`, 1).slice(0, 7)) {
      allMonths.add(month);
    }
    
    // Ensure any unexpected months returned by SQL are also included
    for (const m of incomeMap.keys()) allMonths.add(m);
    for (const m of expenseMap.keys()) allMonths.add(m);

    const cashflow = Array.from(allMonths)
      .sort()
      .map((month) => {
        const income = incomeMap.get(month) || 0;
        const expenses = expenseMap.get(month) || 0;
        return {
          month,
          income,
          expenses,
          net: income - expenses,
        };
      });

    return {
      period: { startDate, endDate },
      monthly: cashflow,
      totals: {
        income: cashflow.reduce((sum, m) => sum + m.income, 0),
        expenses: cashflow.reduce((sum, m) => sum + m.expenses, 0),
        net: cashflow.reduce((sum, m) => sum + m.net, 0),
      },
    };
  }
}
