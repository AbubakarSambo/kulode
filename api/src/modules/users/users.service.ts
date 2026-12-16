import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { pinLookupFor } from '../../common/pin-lookup';
import { CreateUserDto, UpdateUserDto, SetPinDto, SetOwnPinDto } from './dto';
import { PaginationDto, paginate, maxUsersFor, Role, PIN_ELIGIBLE_ROLES, FLOOR_STAFF_ROLES, canHoldPin } from '../../common';
import { TokenType, OrgModule, PosMode, Prisma } from '@prisma/client';

const ADMIN_ROLES = [Role.ADMIN, Role.SUPER_ADMIN];

// Which UserRole values are valid for an org, based on its enabled modules. Any org that runs
// the POS module (POS-only or BOTH) uses the WAITER/CASHIER/SUPERVISOR/MANAGER ladder for floor
// operations — STAFF/ACCOUNTANT are reserved for orgs that never touch POS (invoicing-only).
// A BOTH org's back-office/reporting access (Reports, AI Chat) is ADMIN+/SUPER_ADMIN-only as a
// result — there's no ACCOUNTANT-equivalent inside the POS ladder.
const POS_ROLES = [
  Role.WAITER,
  Role.PASS,
  Role.RUNNER,
  Role.KITCHEN,
  Role.STOREKEEPER,
  Role.CASHIER,
  Role.SUPERVISOR,
  Role.MANAGER,
  Role.ADMIN,
  Role.SUPER_ADMIN,
];
const NON_POS_ROLES = [Role.STAFF, Role.ACCOUNTANT, Role.ADMIN, Role.SUPER_ADMIN];

// Dine-in/kitchen-prep roles that don't apply to a retail (scan-and-sell) org.
const RESTAURANT_ONLY_ROLES = [Role.WAITER, Role.PASS, Role.RUNNER, Role.KITCHEN];

function usesPosRoles(enabledModules: OrgModule): boolean {
  return enabledModules === 'POS' || enabledModules === 'BOTH';
}

// The default floor role for a new POS-org user depends on what the org actually sells:
// retail front-of-house staff are cashiers, restaurant front-of-house staff are waiters.
function defaultPosRole(posMode: PosMode): Role {
  return posMode === 'RETAIL' ? Role.CASHIER : Role.WAITER;
}

// Every assigned role must individually be valid for the org's module (and, for POS orgs,
// its posMode) — a user can't mix a POS-only role with a non-POS one, since that combination
// can never make sense for one org, and a retail org can't be assigned dine-in/kitchen roles.
function assertRoleMatchesModule(roles: string[] | undefined, enabledModules: OrgModule, posMode: PosMode) {
  if (!roles || roles.length === 0) return;
  const allowed = usesPosRoles(enabledModules)
    ? posMode === 'RETAIL'
      ? POS_ROLES.filter((role) => !RESTAURANT_ONLY_ROLES.includes(role))
      : POS_ROLES
    : NON_POS_ROLES;
  const invalid = roles.find((role) => !allowed.includes(role as Role));
  if (invalid) {
    throw new ForbiddenException(
      `Role "${invalid}" isn't valid for a ${usesPosRoles(enabledModules) ? 'POS' : 'non-POS'} organization`,
    );
  }
}

// Who may create, edit, remove, or set a PIN for an account — checked against the account's whole
// role set (current and/or requested), not just one value:
//   SUPER_ADMIN → anyone
//   ADMIN       → anyone except ADMIN/SUPER_ADMIN accounts
//   MANAGER     → floor staff only (FLOOR_STAFF_ROLES) — not peers, not admins
function assertCanManageAccount(actingRoles: string[], targetOrRequestedRoles: string[] | undefined) {
  if (actingRoles.includes(Role.SUPER_ADMIN)) return;
  if (targetOrRequestedRoles?.some((r) => ADMIN_ROLES.includes(r as Role))) {
    throw new ForbiddenException('Only a Super Admin can create or manage Admin accounts');
  }
  if (actingRoles.includes(Role.ADMIN)) return;
  if (targetOrRequestedRoles?.some((r) => !FLOOR_STAFF_ROLES.includes(r as Role))) {
    throw new ForbiddenException('Managers can only manage waiters, cashiers, supervisors and kitchen staff');
  }
}

function sameRoleSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((r) => setB.has(r));
}

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private emailService: EmailService,
  ) {}

  async findAll(organizationId: string, pagination: PaginationDto) {
    const { page = 1, limit = 20 } = pagination;
    const skip = (page - 1) * limit;
    const where = this.inOrgWhere(organizationId);

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          roles: true,
          businessRole: true,
          phone: true,
          isActive: true,
          isEmailVerified: true,
          hasPlaceholderEmail: true,
          pinSetAt: true,
          createdAt: true,
          updatedAt: true,
          organizationId: true,
          organizationMemberships: { where: { organizationId }, select: { roles: true } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    // Someone whose account lives in another org (e.g. an owner who opened this org as a second
    // business) shows with their roles HERE, and is flagged so the page doesn't offer edit /
    // deactivate / PIN — those write to the account itself and would affect every org they're in.
    const rows = users.map(({ organizationId: homeOrgId, organizationMemberships, ...u }) =>
      homeOrgId === organizationId
        ? { ...u, isMember: false }
        : { ...u, roles: organizationMemberships[0]?.roles ?? u.roles, isMember: true },
    );

    return paginate(rows, total, page, limit);
  }

  // Accounts that belong to this org, plus accounts from other orgs with a membership here.
  private inOrgWhere(organizationId: string): Prisma.UserWhereInput {
    return { OR: [{ organizationId }, { organizationMemberships: { some: { organizationId } } }] };
  }

  // Deliberately unrestricted by @Roles at the controller — any authenticated POS user needs
  // this to assign a waiter to an order (mirrors the old standalone Waiters directory, which had
  // no role guard either). Returns only what's needed for a picker, never email/PIN/admin fields.
  async findDirectory(organizationId: string, roles: Role[]) {
    return this.prisma.user.findMany({
      where: { organizationId, isActive: true, roles: { hasSome: roles } },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      select: { id: true, firstName: true, lastName: true, phone: true },
    });
  }

  // Order history/stats for a staff member (formerly Waiter.findOne) — same unrestricted read
  // access as findDirectory, for the "Waiters" detail view.
  async findOrderHistory(id: string, organizationId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, organizationId },
      select: { id: true, firstName: true, lastName: true, phone: true, notes: true, isActive: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const [orders, stats] = await Promise.all([
      this.prisma.order.findMany({
        where: { waiterId: id, organizationId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, status: true, total: true, source: true, createdAt: true, closedAt: true },
      }),
      this.prisma.order.aggregate({
        where: { waiterId: id, organizationId, status: 'CLOSED_PAID' },
        _count: true,
        _sum: { total: true },
      }),
    ]);

    return {
      ...user,
      orders,
      stats: {
        totalOrders: stats._count,
        totalRevenue: stats._sum.total ?? 0,
      },
    };
  }

  async findOne(id: string, organizationId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, organizationId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        roles: true,
        businessRole: true,
        phone: true,
        notes: true,
        isActive: true,
        isEmailVerified: true,
        hasPlaceholderEmail: true,
        pinSetAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async create(organizationId: string, dto: CreateUserDto, actingUserRoles: string[]) {
    assertCanManageAccount(actingUserRoles, dto.roles);

    // Get org for invite email, plan check, role validation, and placeholder-email domain
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: {
        name: true,
        slug: true,
        planTier: true,
        subscriptionStatus: true,
        trialEndDate: true,
        isGrandfathered: true,
        enabledModules: true,
        posMode: true,
      },
    });
    if (organization) {
      assertRoleMatchesModule(dto.roles, organization.enabledModules, organization.posMode);
    }

    const resolvedRoles =
      dto.roles && dto.roles.length > 0
        ? dto.roles
        : [organization && usesPosRoles(organization.enabledModules) ? defaultPosRole(organization.posMode) : Role.STAFF];
    // Only a PIN-only (no-email) account if EVERY assigned role is PIN-eligible — a single
    // admin-tier role mixed in means this account must use full email+password login.
    const isPinEligibleRole = resolvedRoles.every((r) => PIN_ELIGIBLE_ROLES.includes(r as Role));

    if (!dto.email && !isPinEligibleRole) {
      throw new ConflictException(`Email is required for role(s) "${resolvedRoles.join(", ")}"`);
    }

    let email: string;
    let hasPlaceholderEmail: boolean;
    if (dto.email) {
      email = dto.email.toLowerCase();
      hasPlaceholderEmail = false;

      const existingUser = await this.prisma.user.findUnique({ where: { email } });
      if (existingUser) {
        throw new ConflictException('Email already in use');
      }
    } else {
      email = await this.generateUniquePlaceholderEmail(organization?.slug ?? organizationId, dto.firstName, dto.lastName);
      hasPlaceholderEmail = true;
    }

    // Enforce user limit unless grandfathered
    if (organization && !organization.isGrandfathered) {
      let effectivePlan = organization.planTier;
      if (
        organization.subscriptionStatus === 'TRIALING' &&
        organization.trialEndDate &&
        new Date() > organization.trialEndDate
      ) {
        effectivePlan = 'FREE';
      }
      if (organization.subscriptionStatus === 'EXPIRED') {
        effectivePlan = 'FREE';
      }

      const maxUsers = maxUsersFor(effectivePlan, organization.subscriptionStatus);
      const activeUserCount = await this.prisma.user.count({
        where: {
          ...this.inOrgWhere(organizationId),
          isActive: true,
          // A platform manager's temporary setup access doesn't use up one of the business's seats.
          NOT: { managedSetups: { some: { organizationId, accessEndedAt: null } } },
        },
      });

      if (activeUserCount >= maxUsers) {
        throw new ForbiddenException({
          statusCode: 403,
          code: 'USER_LIMIT_REACHED',
          message: `Your ${effectivePlan} plan allows up to ${maxUsers} user(s). Please upgrade to add more.`,
          currentPlan: effectivePlan,
          limit: maxUsers,
          current: activeUserCount,
        });
      }
    }

    // Create user without password; only PIN-less (email-based) accounts get an invite token
    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          organizationId,
          email,
          firstName: dto.firstName,
          lastName: dto.lastName,
          roles: resolvedRoles,
          phone: dto.phone,
          notes: dto.notes,
          isEmailVerified: false,
          hasPlaceholderEmail,
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          roles: true,
          isActive: true,
          isEmailVerified: true,
          hasPlaceholderEmail: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      if (hasPlaceholderEmail) {
        return { user, token: null };
      }

      // Create password setup token (72h expiry)
      const token = crypto.randomBytes(32).toString('hex');
      await tx.emailVerificationToken.create({
        data: {
          userId: user.id,
          token,
          type: TokenType.PASSWORD_SETUP,
          expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        },
      });

      return { user, token };
    });

    // Send invite email (throws on failure so admin knows) — skipped for PIN-only accounts,
    // which have no real inbox and are set up via "Set PIN" instead.
    if (result.token) {
      await this.emailService.sendPasswordSetupEmail(
        email,
        dto.firstName,
        result.token,
        organization?.name || 'your organization',
      );
    }

    return result.user;
  }

  private async generateUniquePlaceholderEmail(orgSlug: string, firstName: string, lastName: string): Promise<string> {
    const base = `${firstName}.${lastName}`.toLowerCase().replace(/[^a-z0-9.]+/g, '');
    for (let attempt = 0; attempt < 5; attempt++) {
      const suffix = crypto.randomBytes(3).toString('hex');
      const candidate = `${base}-${suffix}@${orgSlug}.internal`;
      const existing = await this.prisma.user.findUnique({ where: { email: candidate } });
      if (!existing) return candidate;
    }
    throw new ConflictException('Could not generate a unique internal account — please try again');
  }

  async resendInvite(userId: string, organizationId: string, actingUserRoles: string[]) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
      include: { organization: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }
    assertCanManageAccount(actingUserRoles, user.roles);

    if (user.isEmailVerified) {
      throw new ConflictException('User has already been verified');
    }

    if (user.hasPlaceholderEmail) {
      throw new ConflictException('This account has no real email — set a PIN instead');
    }

    // Invalidate old tokens
    await this.prisma.emailVerificationToken.updateMany({
      where: {
        userId: user.id,
        type: TokenType.PASSWORD_SETUP,
        usedAt: null,
      },
      data: { usedAt: new Date() },
    });

    // Create new token
    const token = crypto.randomBytes(32).toString('hex');
    await this.prisma.emailVerificationToken.create({
      data: {
        userId: user.id,
        token,
        type: TokenType.PASSWORD_SETUP,
        expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
      },
    });

    await this.emailService.sendPasswordSetupEmail(
      user.email,
      user.firstName,
      token,
      user.organization.name,
    );

    return { message: `Invitation resent to ${user.email}` };
  }

  async update(id: string, organizationId: string, dto: UpdateUserDto, currentUserId: string, actingUserRoles: string[]) {
    const user = await this.prisma.user.findFirst({
      where: { id, organizationId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Prevent users from modifying their own roles
    if (id === currentUserId && dto.roles && !sameRoleSet(dto.roles, user.roles)) {
      throw new ForbiddenException('Cannot modify your own roles');
    }

    // Only a Super Admin may touch an Admin/Super Admin account or promote someone into one, and a
    // Manager only floor staff
    assertCanManageAccount(actingUserRoles, user.roles);
    assertCanManageAccount(actingUserRoles, dto.roles);

    if (dto.roles) {
      const organization = await this.prisma.organization.findUnique({
        where: { id: organizationId },
        select: { enabledModules: true, posMode: true },
      });
      if (organization) assertRoleMatchesModule(dto.roles, organization.enabledModules, organization.posMode);
    }

    // If email is being updated, check for conflicts
    if (dto.email && dto.email.toLowerCase() !== user.email) {
      const existingUser = await this.prisma.user.findUnique({
        where: { email: dto.email.toLowerCase() },
      });

      if (existingUser) {
        throw new ConflictException('Email already in use');
      }
    }

    const updateData: any = {
      ...(dto.firstName && { firstName: dto.firstName }),
      ...(dto.lastName && { lastName: dto.lastName }),
      ...(dto.email && { email: dto.email.toLowerCase() }),
      ...(dto.roles && { roles: dto.roles }),
      ...(dto.businessRole !== undefined && { businessRole: dto.businessRole }),
      ...(dto.phone !== undefined && { phone: dto.phone }),
      ...(dto.notes !== undefined && { notes: dto.notes }),
      ...(typeof dto.isActive === 'boolean' && { isActive: dto.isActive }),
    };

    if (dto.password) {
      updateData.passwordHash = await bcrypt.hash(dto.password, 12);
    }

    // If the new roles can't hold any PIN (neither all sign-in-eligible nor an approver role),
    // revoke it. A role change that keeps an approver role keeps the PIN, now approval-only if
    // the account is no longer entirely PIN-sign-in-eligible (pinLogin checks every role).
    if (dto.roles && !canHoldPin(dto.roles)) {
      updateData.pinHash = null;
      updateData.pinSetAt = null;
    }

    const updatedUser = await this.prisma.user.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        roles: true,
        businessRole: true,
        phone: true,
        notes: true,
        isActive: true,
        isEmailVerified: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return updatedUser;
  }

  // Sets a sign-in PIN for floor roles, or an approval-only PIN for supervisor/manager/admin
  // accounts (used to authorise a cashier's void/discount — see OrdersService.resolveApprover).
  async setPin(id: string, organizationId: string, dto: SetPinDto, actingUserRoles: string[]) {
    const user = await this.prisma.user.findFirst({ where: { id, organizationId } });
    if (!user) throw new NotFoundException('User not found');
    assertCanManageAccount(actingUserRoles, user.roles);
    if (!canHoldPin(user.roles)) {
      throw new ForbiddenException(`A PIN can't be set for role(s) "${user.roles.join(', ')}"`);
    }

    return this.savePin(id, organizationId, dto.pin);
  }

  /**
   * Lets a signed-in user set their own PIN. Account management keeps one Admin from touching
   * another Admin's account (see assertCanManageAccount), which also left Admins with no way to
   * get an approval PIN without a Super Admin. Re-confirming the password stops an unattended
   * signed-in tab being used to plant a PIN that could later approve voids and discounts.
   */
  async setOwnPin(userId: string, organizationId: string, dto: SetOwnPinDto) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, isActive: true, ...this.inOrgWhere(organizationId) },
      include: { organizationMemberships: { where: { organizationId }, select: { roles: true } } },
    });
    if (!user) throw new NotFoundException('User not found');
    // A member from another org gets a PIN for this org only, judged on the roles they hold here.
    const isMember = user.organizationId !== organizationId;
    const roles = isMember ? (user.organizationMemberships[0]?.roles ?? []) : user.roles;
    if (!canHoldPin(roles)) {
      throw new ForbiddenException(`A PIN can't be set for role(s) "${roles.join(', ')}"`);
    }
    // PIN-only floor staff have no password to re-confirm — their PIN stays with a manager.
    if (!user.passwordHash) {
      throw new ForbiddenException('Ask a manager to set your PIN from the Users page');
    }
    // 403 rather than 401 — the client treats 401 as an expired session and signs the user out.
    if (!(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new ForbiddenException('Incorrect password');
    }

    return this.savePin(userId, organizationId, dto.pin, isMember);
  }

  private async savePin(id: string, organizationId: string, pin: string, isMember = false) {
    // Uniqueness is enforced here (not a DB constraint, since the PIN is stored hashed) so two
    // staff in the same org can never end up with the same code and get mistaken for each other.
    // Covers both home staff and members, since either kind of PIN can approve at this org's till.
    const [homeStaff, members] = await Promise.all([
      this.prisma.user.findMany({
        where: { organizationId, isActive: true, pinHash: { not: null }, id: { not: id } },
        select: { pinHash: true },
      }),
      this.prisma.userOrganization.findMany({
        where: {
          organizationId,
          pinHash: { not: null },
          userId: { not: id },
          user: { isActive: true, organizationId: { not: organizationId } },
        },
        select: { pinHash: true },
      }),
    ]);
    for (const other of [...homeStaff, ...members]) {
      if (other.pinHash && (await bcrypt.compare(pin, other.pinHash))) {
        throw new ConflictException('That PIN is already in use by another staff member — pick a different one');
      }
    }

    const data = { pinHash: await bcrypt.hash(pin, 10), pinSetAt: new Date() };
    if (isMember) {
      await this.prisma.userOrganization.update({
        where: { userId_organizationId: { userId: id, organizationId } },
        data,
      });
    } else {
      await this.prisma.user.update({ where: { id }, data: { ...data, pinLookup: pinLookupFor(organizationId, pin) } });
    }

    return { message: 'PIN set' };
  }

  async clearPin(id: string, organizationId: string, actingUserRoles: string[]) {
    const user = await this.prisma.user.findFirst({ where: { id, organizationId } });
    if (!user) throw new NotFoundException('User not found');
    assertCanManageAccount(actingUserRoles, user.roles);

    await this.prisma.user.update({ where: { id }, data: { pinHash: null, pinSetAt: null } });
    return { message: 'PIN removed' };
  }

  async remove(id: string, organizationId: string, currentUserId: string, actingUserRoles: string[]) {
    if (id === currentUserId) {
      throw new ForbiddenException('Cannot delete your own account');
    }

    const user = await this.prisma.user.findFirst({
      where: { id, organizationId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    assertCanManageAccount(actingUserRoles, user.roles);

    // Soft delete by deactivating
    await this.prisma.user.update({
      where: { id },
      data: { isActive: false },
    });

    return { message: 'User deactivated successfully' };
  }
}
