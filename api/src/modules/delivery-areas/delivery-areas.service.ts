import { BadRequestException, ConflictException, Injectable, Optional, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AnalyticsService } from '../analytics/analytics.service';
import { PrismaService } from '../prisma/prisma.service';
import { DeliveryAreaDto, ImportDeliveryItemDto } from './delivery-areas.dto';

@Injectable()
export class DeliveryAreasService {
  constructor(private readonly prisma: PrismaService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  async list(organizationId: string) {
    const areas = await this.prisma.deliveryArea.findMany({ where: { organizationId }, orderBy: { name: 'asc' } });
    return areas.map((a) => ({ id: a.id, name: a.name, price: Number(a.price) }));
  }

  async create(organizationId: string, dto: DeliveryAreaDto) {
    const name = this.clean(dto.name);
    await this.assertNameFree(organizationId, name);
    const area = await this.unlessTaken(() => this.prisma.deliveryArea.create({ data: { organizationId, name, price: dto.price } }));
    this.analytics?.capture(organizationId, 'delivery_area_added', { price: dto.price });
    return area;
  }

  async update(organizationId: string, id: string, dto: DeliveryAreaDto) {
    const name = this.clean(dto.name);
    await this.assertNameFree(organizationId, name, id);
    const done = await this.unlessTaken(() =>
      this.prisma.deliveryArea.updateMany({ where: { id, organizationId }, data: { name, price: dto.price } }),
    );
    if (done.count === 0) throw new NotFoundException('Delivery area not found');
    return { success: true };
  }

  async remove(organizationId: string, id: string) {
    const done = await this.prisma.deliveryArea.deleteMany({ where: { id, organizationId } });
    if (done.count === 0) throw new NotFoundException('Delivery area not found');
    return { success: true };
  }

  /**
   * Turns "delivery" dishes into areas, under the names and prices the manager confirmed. The dishes
   * are marked unavailable, not deleted, so past orders and reports are untouched.
   */
  async importFromMenu(organizationId: string, items: ImportDeliveryItemDto[]) {
    // "Jabi" and "jabi" are one area, and it can only have one price.
    const wanted = new Map<string, { name: string; price: number }>();
    for (const item of items) {
      const name = this.clean(item.name);
      const same = wanted.get(name.toLowerCase());
      if (same && same.price !== item.price) throw new BadRequestException(`Choose one price for ${name}`);
      wanted.set(name.toLowerCase(), same ?? { name, price: item.price });
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.deliveryArea.findMany({ where: { organizationId }, select: { name: true } });
      // An area already set up wins.
      for (const area of existing) wanted.delete(area.name.toLowerCase());
      const { count } = await tx.deliveryArea.createMany({
        data: [...wanted.values()].map((a) => ({ organizationId, ...a })),
        skipDuplicates: true,
      });
      const hidden = await tx.menuItem.updateMany({
        where: { organizationId, id: { in: items.map((i) => i.menuItemId) } },
        data: { isAvailable: false },
      });
      return { added: count, hidden: hidden.count };
    });
    this.analytics?.capture(organizationId, 'delivery_areas_imported', result);
    return result;
  }

  private async assertNameFree(organizationId: string, name: string, exceptId?: string) {
    const taken = await this.prisma.deliveryArea.findFirst({
      where: { organizationId, name: { equals: name, mode: 'insensitive' }, ...(exceptId && { id: { not: exceptId } }) },
      select: { id: true },
    });
    if (taken) throw new ConflictException('You already have an area with that name');
  }

  private clean(name: string) {
    const clean = name.replace(/\s+/g, ' ').trim();
    if (!clean) throw new BadRequestException('Enter the name of the area');
    return clean;
  }

  private async unlessTaken<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('You already have an area with that name');
      }
      throw error;
    }
  }
}
