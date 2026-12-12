import { Injectable } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { liveOrgWhere } from '../../common/platform-data';

const ADMIN_ROLES: UserRole[] = [UserRole.SUPER_ADMIN, UserRole.ADMIN];

@Injectable()
export class AdminActivityService {
  constructor(private prisma: PrismaService) {}

  /** Each live organization with its admins and super admins, most recently active first. */
  async getAdminActivity(now: Date = new Date()) {
    // Our own staff are left out: platform admins, and managers who are in a business to set it up.
    const admin = { isActive: true, isPlatformAdmin: false, isPlatformManager: false };
    const person = {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      hasPlaceholderEmail: true,
      lastLoginAt: true,
    } as const;

    const organizations = await this.prisma.organization.findMany({
      where: liveOrgWhere(now),
      select: {
        id: true,
        name: true,
        // People whose own business this is.
        users: {
          where: { ...admin, roles: { hasSome: ADMIN_ROLES } },
          select: { ...person, roles: true, lastSeenAt: true },
        },
        // People from another business who also run this one.
        userMemberships: {
          where: { roles: { hasSome: ADMIN_ROLES }, user: admin },
          select: { roles: true, lastSeenAt: true, user: { select: { ...person, organizationId: true } } },
        },
      },
    });

    const latest = (dates: Array<Date | null>) =>
      dates.reduce<Date | null>((max, d) => (d && (!max || d > max) ? d : max), null);
    const newestFirst = (a: Date | null, b: Date | null) => (b?.getTime() ?? 0) - (a?.getTime() ?? 0);

    return {
      organizations: organizations
        .map((org) => {
          const members = org.userMemberships
            // A membership row for their own business repeats the entry above.
            .filter((m) => m.user.organizationId !== org.id)
            .map((m) => ({ ...m.user, roles: m.roles, lastSeenAt: m.lastSeenAt }));
          const admins = [...org.users, ...members]
            .map((u) => ({
              id: u.id,
              name: `${u.firstName} ${u.lastName}`.trim(),
              email: u.hasPlaceholderEmail ? null : u.email,
              role: u.roles.includes(UserRole.SUPER_ADMIN) ? UserRole.SUPER_ADMIN : UserRole.ADMIN,
              lastSeenAt: u.lastSeenAt,
              lastLoginAt: u.lastLoginAt,
            }))
            .sort((a, b) => newestFirst(a.lastSeenAt, b.lastSeenAt) || a.name.localeCompare(b.name));
          return { id: org.id, name: org.name, lastSeenAt: latest(admins.map((a) => a.lastSeenAt)), admins };
        })
        .sort((a, b) => newestFirst(a.lastSeenAt, b.lastSeenAt) || a.name.localeCompare(b.name)),
    };
  }
}
