import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MIN_ITEM_PRICE_NGN } from '../wrapped/wrapped.service';
import { buildOwnerReview, CustomerRow, DayRow, HourRow, ItemRow, OwnerReview, StaffRow } from './year-review.compute';

// A trading day runs until 5am, so a late-night order belongs to the evening it started.
const TRADING_DAY_STARTS_AT_HOUR = 5;

/** January and February show the year just ended, because that is what an owner opens the page to see. */
export function defaultYear(now = new Date()): number {
  return now.getMonth() <= 1 ? now.getFullYear() - 1 : now.getFullYear();
}

@Injectable()
export class YearReviewService {
  constructor(private readonly prisma: PrismaService) {}

  async get(organizationId: string, year: number = defaultYear()) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { name: true, logo: true, timezone: true, currency: true, posMode: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    if (org.posMode !== 'RESTAURANT') throw new BadRequestException('Year in review is for restaurants');
    const floor = org.currency === 'NGN' ? MIN_ITEM_PRICE_NGN : 0;
    const tz = org.timezone;

    const [days, previousDays, hours, items, previousItems, customers, staff, first] = await Promise.all([
      this.queryDays(organizationId, year, tz),
      this.queryDays(organizationId, year - 1, tz),
      this.queryHours(organizationId, year, tz),
      this.queryItems(organizationId, year, tz, floor),
      this.queryItems(organizationId, year - 1, tz, floor),
      this.queryCustomers(organizationId, year, tz),
      this.queryStaff(organizationId, year, tz),
      this.queryFirstOrderDay(organizationId, tz),
    ]);

    const review: OwnerReview | null = buildOwnerReview({
      year, days, previousDays, hours, items, previousItems, customers, staff, firstOrderDay: first,
    });
    return {
      year,
      restaurant: { name: org.name, logo: org.logo },
      currency: org.currency,
      review,
    };
  }

  private async queryDays(organizationId: string, year: number, tz: string): Promise<DayRow[]> {
    const rows = await this.prisma.$queryRaw<{ day: string; orders: number; sales: number }[]>`
      SELECT to_char(((o.closed_at AT TIME ZONE 'UTC') AT TIME ZONE ${tz}) - make_interval(hours => ${TRADING_DAY_STARTS_AT_HOUR}::int), 'YYYY-MM-DD') AS day,
             COUNT(*)::int AS orders, COALESCE(SUM(o.total), 0)::float AS sales
      FROM orders o
      WHERE o.organization_id = ${organizationId}
        AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
        AND o.closed_at >= ((make_timestamp(${year}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')
        AND o.closed_at <  ((make_timestamp(${year + 1}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')
      GROUP BY 1`;
    return rows.map((r) => ({ day: r.day, orders: Number(r.orders), sales: Number(r.sales) }));
  }

  private async queryHours(organizationId: string, year: number, tz: string): Promise<HourRow[]> {
    const rows = await this.prisma.$queryRaw<{ hour: number; orders: number }[]>`
      SELECT EXTRACT(HOUR FROM ((o.closed_at AT TIME ZONE 'UTC') AT TIME ZONE ${tz}))::int AS hour, COUNT(*)::int AS orders
      FROM orders o
      WHERE o.organization_id = ${organizationId}
        AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
        AND o.closed_at >= ((make_timestamp(${year}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')
        AND o.closed_at <  ((make_timestamp(${year + 1}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')
      GROUP BY 1`;
    return rows.map((r) => ({ hour: Number(r.hour), orders: Number(r.orders) }));
  }

  // What was ordered, by item name, with whether it sits in a food or drink category. Items under the
  // price floor (takeout packs, cups, water) are left out so they never top the list.
  private async queryItems(organizationId: string, year: number, tz: string, minUnitPrice: number): Promise<ItemRow[]> {
    const rows = await this.prisma.$queryRaw<{ name: string; quantity: number; is_food: boolean; is_drink: boolean }[]>`
      SELECT oi.item_name AS name, SUM(oi.quantity)::float AS quantity,
             BOOL_OR(EXISTS (
               SELECT 1 FROM menu_item_categories mic JOIN menu_categories mc ON mc.id = mic.category_id
               WHERE mic.menu_item_id = oi.menu_item_id AND mc.kind = 'FOOD')) AS is_food,
             BOOL_OR(EXISTS (
               SELECT 1 FROM menu_item_categories mic JOIN menu_categories mc ON mc.id = mic.category_id
               WHERE mic.menu_item_id = oi.menu_item_id AND mc.kind = 'DRINK')) AS is_drink
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.organization_id = ${organizationId}
        AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
        AND o.closed_at >= ((make_timestamp(${year}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')
        AND o.closed_at <  ((make_timestamp(${year + 1}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')
        AND oi.quantity > 0
        AND oi.unit_price >= ${minUnitPrice}
      GROUP BY oi.item_name`;
    return rows.map((r) => ({ name: r.name, quantity: Number(r.quantity), isFood: r.is_food, isDrink: r.is_drink }));
  }

  // Each named customer's separate days this year, and the day of their very first order.
  private async queryCustomers(organizationId: string, year: number, tz: string): Promise<CustomerRow[]> {
    const rows = await this.prisma.$queryRaw<{ name: string; visits: number; first_ever: string }[]>`
      WITH y AS (
        SELECT o.customer_id,
               COUNT(DISTINCT to_char(((o.closed_at AT TIME ZONE 'UTC') AT TIME ZONE ${tz}) - make_interval(hours => ${TRADING_DAY_STARTS_AT_HOUR}::int), 'YYYY-MM-DD'))::int AS visits
        FROM orders o
        WHERE o.organization_id = ${organizationId}
          AND o.customer_id IS NOT NULL
          AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
          AND o.closed_at >= ((make_timestamp(${year}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')
          AND o.closed_at <  ((make_timestamp(${year + 1}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')
        GROUP BY o.customer_id)
      SELECT c.name, y.visits,
             to_char((((SELECT MIN(o2.closed_at) FROM orders o2
                        WHERE o2.customer_id = y.customer_id AND o2.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')) AT TIME ZONE 'UTC') AT TIME ZONE ${tz}), 'YYYY-MM-DD') AS first_ever
      FROM y JOIN customers c ON c.id = y.customer_id`;
    // A customer saved only as a phone number has no name to show.
    return rows.filter((r) => /\p{L}/u.test(r.name)).map((r) => ({ name: r.name, visits: Number(r.visits), firstEverDay: r.first_ever }));
  }

  // Orders taken per team member: the waiter on the order, or whoever created it when none is set.
  private async queryStaff(organizationId: string, year: number, tz: string): Promise<StaffRow[]> {
    const rows = await this.prisma.$queryRaw<{ name: string; orders: number }[]>`
      SELECT (u.first_name || ' ' || u.last_name) AS name, COUNT(*)::int AS orders
      FROM orders o
      JOIN users u ON u.id = COALESCE(o.waiter_id, o.created_by)
      WHERE o.organization_id = ${organizationId}
        AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
        AND o.closed_at >= ((make_timestamp(${year}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')
        AND o.closed_at <  ((make_timestamp(${year + 1}::int, 1, 1, 0, 0, 0) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC')
      GROUP BY u.id, u.first_name, u.last_name`;
    return rows.map((r) => ({ name: r.name, orders: Number(r.orders) }));
  }

  private async queryFirstOrderDay(organizationId: string, tz: string): Promise<string | null> {
    const rows = await this.prisma.$queryRaw<{ day: string | null }[]>`
      SELECT to_char((MIN(o.closed_at) AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day
      FROM orders o WHERE o.organization_id = ${organizationId} AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')`;
    return rows[0]?.day ?? null;
  }
}
