import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DeliveryAreaDto } from './delivery-areas.dto';

/** "Delivery - Gwarinpa" or "Delivery fee to Wuse 2" becomes the area's name. */
export function areaNameFromDish(name: string): string {
  const stripped = name.replace(/^\s*delivery\b(\s*(fee|charge)\b)?(\s+to\b)?[\s\-–—:()]*/i, '').replace(/\)\s*$/, '').trim();
  return stripped || name.trim();
}

@Injectable()
export class DeliveryAreasService {
  constructor(private readonly prisma: PrismaService) {}

  async list(organizationId: string) {
    const areas = await this.prisma.deliveryArea.findMany({ where: { organizationId }, orderBy: { name: 'asc' } });
    return areas.map((a) => ({ id: a.id, name: a.name, price: Number(a.price) }));
  }

  create(organizationId: string, dto: DeliveryAreaDto) {
    return this.unlessTaken(() => this.prisma.deliveryArea.create({ data: { organizationId, name: this.clean(dto.name), price: dto.price } }));
  }

  async update(organizationId: string, id: string, dto: DeliveryAreaDto) {
    const done = await this.unlessTaken(() =>
      this.prisma.deliveryArea.updateMany({ where: { id, organizationId }, data: { name: this.clean(dto.name), price: dto.price } }),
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
   * Turns "delivery" dishes into areas. The dishes are marked unavailable, not deleted, so past
   * orders and reports are untouched.
   */
  async importFromMenu(organizationId: string, menuItemIds: string[]) {
    return this.prisma.$transaction(async (tx) => {
      const dishes = await tx.menuItem.findMany({
        where: { organizationId, id: { in: menuItemIds } },
        select: { id: true, name: true, price: true },
      });
      const { count } = await tx.deliveryArea.createMany({
        data: dishes.map((d) => ({ organizationId, name: areaNameFromDish(d.name), price: d.price })),
        // An area already set up by hand wins.
        skipDuplicates: true,
      });
      await tx.menuItem.updateMany({ where: { organizationId, id: { in: dishes.map((d) => d.id) } }, data: { isAvailable: false } });
      return { added: count, hidden: dishes.length };
    });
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
