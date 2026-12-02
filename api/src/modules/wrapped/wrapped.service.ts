import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma';
import { buildWrapped, ItemRow, OrderRow, WrappedData } from './wrapped.compute';

// Orders closed before this hour (restaurant's local time) belong to the previous trading day, so
// a Friday night that runs past midnight still counts as a Friday.
const TRADING_DAY_STARTS_AT_HOUR = 5;
const UPSERT_CHUNK = 25;

/**
 * Items sold below this price (naira) never appear on a diner's cards: takeout packs, cups, water and
 * small add-ons are not "what you ate". The price is only used here, to filter; it is never stored in
 * a review or sent to the page. Only applied to naira businesses, since the figure means nothing in
 * another currency.
 */
export const MIN_ITEM_PRICE_NGN = 1500;

export function currentYear(): number {
  return new Date().getFullYear();
}

function assertYear(year: number) {
  if (!Number.isInteger(year) || year < 2020 || year > currentYear()) {
    throw new BadRequestException('Pick a year between 2020 and this year');
  }
}

/**
 * Each regular's "year in review" — a frozen snapshot per customer, shown at a public link the
 * restaurant has to switch on first. Restaurants only, and never any money (see wrapped.compute).
 */
@Injectable()
export class WrappedService {
  private readonly logger = new Logger(WrappedService.name);

  constructor(private readonly prisma: PrismaService) {}

  async getSettings(organizationId: string, year: number = currentYear()) {
    assertYear(year);
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { wrappedEnabled: true, posMode: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    const [links, latest] = await Promise.all([
      this.prisma.customerWrapped.count({ where: { organizationId, year, revokedAt: null } }),
      this.prisma.customerWrapped.aggregate({ where: { organizationId, year }, _max: { generatedAt: true } }),
    ]);
    return {
      enabled: org.wrappedEnabled,
      available: org.posMode === 'RESTAURANT',
      year,
      links,
      lastGeneratedAt: latest._max.generatedAt,
    };
  }

  async setEnabled(organizationId: string, enabled: boolean) {
    await this.assertRestaurant(organizationId);
    await this.prisma.organization.update({ where: { id: organizationId }, data: { wrappedEnabled: enabled } });
    return this.getSettings(organizationId);
  }

  /** Rebuilds the snapshots for the year. Existing links keep their token; revoked ones stay revoked. */
  async generate(organizationId: string, year: number = currentYear()) {
    assertYear(year);
    const org = await this.assertRestaurant(organizationId);
    if (!org.wrappedEnabled) throw new BadRequestException('Switch on Year in review first');

    const orders = await this.queryOrders(organizationId, year, org.timezone);
    const customerIds = [...new Set(orders.map((o) => o.customerId))];
    const customers = await this.prisma.customer.findMany({
      where: { organizationId, id: { in: customerIds }, isActive: true },
      select: { id: true, name: true },
    });
    const names = new Map(customers.filter((c) => c.name.trim()).map((c) => [c.id, c.name]));
    const items = await this.queryItems(organizationId, year, org.timezone, org.currency === 'NGN' ? MIN_ITEM_PRICE_NGN : 0);

    const built = buildWrapped(year, orders, items, names);
    const entries = [...built.entries()];

    for (let i = 0; i < entries.length; i += UPSERT_CHUNK) {
      await Promise.all(
        entries.slice(i, i + UPSERT_CHUNK).map(([customerId, data]) =>
          this.prisma.customerWrapped.upsert({
            where: { organizationId_customerId_year: { organizationId, customerId, year } },
            create: {
              organizationId,
              customerId,
              year,
              token: randomBytes(24).toString('base64url'),
              data: data as unknown as Prisma.InputJsonValue,
            },
            update: { data: data as unknown as Prisma.InputJsonValue, generatedAt: new Date() },
          }),
        ),
      );
    }

    this.logger.log(`Year in review ${year}: ${entries.length} diners for ${organizationId}`);
    return { year, generated: entries.length, customersWithOrders: customerIds.length };
  }

  /** The owner's list of links to hand out. Contains phone numbers, so admin-only at the route. */
  async listLinks(organizationId: string, year: number = currentYear()) {
    assertYear(year);
    const rows = await this.prisma.customerWrapped.findMany({
      where: { organizationId, year },
      include: { customer: { select: { name: true, phone: true, messageConsentAt: true } } },
    });
    return rows
      .map((r) => ({
        customerId: r.customerId,
        name: r.customer.name,
        phone: r.customer.phone,
        visits: (r.data as unknown as WrappedData).visits,
        token: r.token,
        revoked: r.revokedAt !== null,
        hasConsent: r.customer.messageConsentAt !== null,
        sendStatus: r.sendStatus,
        sentAt: r.sentAt,
        sendError: r.sendError,
        openedAt: r.firstOpenedAt,
        finished: r.finishedAt !== null,
        shared: r.sharedAt !== null,
      }))
      .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));
  }

  async revoke(organizationId: string, customerId: string, year: number = currentYear(), revoked = true) {
    assertYear(year);
    const result = await this.prisma.customerWrapped.updateMany({
      where: { organizationId, customerId, year },
      data: { revokedAt: revoked ? new Date() : null },
    });
    if (result.count === 0) throw new NotFoundException('No review for that customer');
    return { customerId, year, revoked };
  }

  /**
   * What the public page shows. One lookup by the unguessable token; anything missing, revoked, or
   * belonging to a restaurant that has switched the feature off is the same plain 404, so a token
   * can't be used to probe which restaurants exist.
   */
  async getPublic(token: string) {
    const row = await this.prisma.customerWrapped.findUnique({
      where: { token },
      include: { organization: { select: { name: true, logo: true, wrappedEnabled: true } } },
    });
    if (!row || row.revokedAt || !row.organization.wrappedEnabled) throw new NotFoundException('Not found');
    return {
      restaurant: { name: row.organization.name, logo: row.organization.logo },
      ...(row.data as unknown as WrappedData),
    };
  }

  private async assertRestaurant(organizationId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { posMode: true, wrappedEnabled: true, timezone: true, currency: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    if (org.posMode !== 'RESTAURANT') throw new BadRequestException('Year in review is for restaurants');
    return org;
  }

  // Closed orders in the year (restaurant's local calendar year), one row each: who, which trading
  // day, which clock hour. Counts only — nothing monetary is selected.
  private async queryOrders(organizationId: string, year: number, timezone: string): Promise<OrderRow[]> {
    const rows = await this.prisma.$queryRaw<{ customer_id: string; day: string; hour: number }[]>`
      SELECT o.customer_id,
             to_char(((o.closed_at AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}) - make_interval(hours => ${TRADING_DAY_STARTS_AT_HOUR}::int), 'YYYY-MM-DD') AS day,
             EXTRACT(HOUR FROM ((o.closed_at AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}))::int AS hour
      FROM orders o
      WHERE o.organization_id = ${organizationId}
        AND o.customer_id IS NOT NULL
        AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
        AND o.closed_at >= ((make_timestamp(${year}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC')
        AND o.closed_at <  ((make_timestamp(${year + 1}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC')
    `;
    return rows.map((r) => ({ customerId: r.customer_id, day: r.day, hour: Number(r.hour) }));
  }

  // What each customer ordered (above the price floor), summed by item name, with whether the item sits in a food or drink
  // category. Quantities only — the amount column is never read.
  private async queryItems(organizationId: string, year: number, timezone: string, minUnitPrice: number): Promise<ItemRow[]> {
    const rows = await this.prisma.$queryRaw<
      { customer_id: string; name: string; quantity: number; is_food: boolean; is_drink: boolean }[]
    >`
      SELECT o.customer_id,
             oi.item_name AS name,
             SUM(oi.quantity)::float AS quantity,
             BOOL_OR(EXISTS (
               SELECT 1 FROM menu_item_categories mic JOIN menu_categories mc ON mc.id = mic.category_id
               WHERE mic.menu_item_id = oi.menu_item_id AND mc.kind = 'FOOD')) AS is_food,
             BOOL_OR(EXISTS (
               SELECT 1 FROM menu_item_categories mic JOIN menu_categories mc ON mc.id = mic.category_id
               WHERE mic.menu_item_id = oi.menu_item_id AND mc.kind = 'DRINK')) AS is_drink
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.organization_id = ${organizationId}
        AND o.customer_id IS NOT NULL
        AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
        AND o.closed_at >= ((make_timestamp(${year}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC')
        AND o.closed_at <  ((make_timestamp(${year + 1}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC')
        AND oi.quantity > 0
        AND oi.unit_price >= ${minUnitPrice}
      GROUP BY o.customer_id, oi.item_name
    `;
    return rows.map((r) => ({
      customerId: r.customer_id,
      name: r.name,
      quantity: Number(r.quantity),
      isFood: r.is_food,
      isDrink: r.is_drink,
    }));
  }
}
