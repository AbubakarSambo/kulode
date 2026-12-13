import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { OrgSetup, Prisma, TokenType } from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { AuthService } from '../auth/auth.service';
import { OrgGoLiveService } from './org-go-live.service';
import { CreateOrgSetupDto, SetupOwnerDto } from './dto/org-setup.dto';

/** How long a manager keeps access after the owner is invited. */
export const SETUP_ACCESS_DAYS_AFTER_INVITE = 14;
const TRIAL_DAYS = 30;
const INVITE_TOKEN_MS = 72 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SetupActor {
  id: string;
  email: string;
  isPlatformAdmin: boolean;
}

const setupInclude = {
  organization: { select: { id: true, name: true, posMode: true } },
  owner: { select: { firstName: true, lastName: true, email: true, passwordHash: true, googleId: true } },
  manager: { select: { id: true, firstName: true, lastName: true, email: true } },
} satisfies Prisma.OrgSetupInclude;

type SetupRow = Prisma.OrgSetupGetPayload<{ include: typeof setupInclude }>;

/**
 * A platform manager (our own staff) creates a business for its owner, sets it up, then invites
 * the owner. The manager works through a temporary ADMIN membership, so they can't touch the
 * owner's Super Admin account, and SetupAccessGuard closes money settings to it.
 */
@Injectable()
export class OrgSetupService {
  private readonly logger = new Logger(OrgSetupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly emailService: EmailService,
    private readonly goLiveService: OrgGoLiveService,
  ) {}

  // ---- Platform admin: who is a manager ----

  listManagers() {
    return this.prisma.user.findMany({
      where: { isPlatformManager: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        isActive: true,
        _count: { select: { managedSetups: { where: { accessEndedAt: null } } } },
      },
    });
  }

  async addManager(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user) throw new NotFoundException('No account with that email. They need a Tarione login first.');
    if (!user.isActive || user.hasPlaceholderEmail) {
      throw new BadRequestException('That account is deactivated or has no real email address');
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { isPlatformManager: true } });
    return { id: user.id, email: user.email };
  }

  /** Withdraws the role and any setup access it gave. Their login and other businesses are untouched. */
  async removeManager(userId: string, actor: SetupActor) {
    const result = await this.prisma.user.updateMany({
      where: { id: userId, isPlatformManager: true },
      data: { isPlatformManager: false },
    });
    if (result.count === 0) throw new NotFoundException('Platform manager not found');
    const open = await this.prisma.orgSetup.findMany({ where: { managerId: userId, accessEndedAt: null } });
    for (const setup of open) await this.endAccess(setup, actor.email);
    return { removed: true, accessEnded: open.length };
  }

  // ---- Manager: create, correct, invite ----

  /** A manager sees the setups they still have access to; a platform admin sees all of them. */
  async list(actor: SetupActor) {
    const rows = await this.prisma.orgSetup.findMany({
      where: actor.isPlatformAdmin ? {} : { managerId: actor.id, accessEndedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: setupInclude,
    });
    return rows.map((row) => this.view(row, actor));
  }

  async create(actor: SetupActor, dto: CreateOrgSetupDto) {
    const email = dto.ownerEmail.trim().toLowerCase();
    await this.assertUsableOwner(email, actor.id);
    const name = dto.organizationName.trim();
    const slug = await this.authService.generateUniqueSlug(name);

    const setupId = await this.prisma.$transaction(async (tx) => {
      const organization = await this.authService.createOrganizationWithDefaults(tx, {
        name,
        slug,
        email,
        posMode: dto.posMode,
      });
      // An existing account only gets its membership when invited, so it can't start trading in a
      // business that still holds test orders due to be cleared.
      const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
      const ownerId = existing?.id ?? (await this.createOwner(tx, organization.id, email, dto)).id;
      await tx.userOrganization.create({
        data: { userId: actor.id, organizationId: organization.id, roles: ['ADMIN'], isDefault: false },
      });
      const setup = await tx.orgSetup.create({
        data: { organizationId: organization.id, managerId: actor.id, ownerId, ownerCreated: !existing },
      });
      return setup.id;
    });

    this.logger.log(`${actor.email} created a business for an owner (setup ${setupId})`);
    return this.viewById(setupId, actor);
  }

  /** Corrects who the owner is. Only possible before the invite goes out. */
  async updateOwner(actor: SetupActor, setupId: string, dto: SetupOwnerDto) {
    const setup = await this.findManageable(actor, setupId);
    if (setup.invitedAt) throw new ConflictException('The owner has already been invited');
    const email = dto.ownerEmail.trim().toLowerCase();
    await this.assertUsableOwner(email, setup.managerId);

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
      const names = { firstName: dto.ownerFirstName.trim(), lastName: dto.ownerLastName.trim() };

      if (existing && existing.id === setup.ownerId) {
        // Same account: only an account made by this setup may be renamed.
        if (setup.ownerCreated) await tx.user.update({ where: { id: existing.id }, data: names });
        return;
      }
      if (!existing && setup.ownerCreated) {
        await tx.user.update({ where: { id: setup.ownerId }, data: { email, ...names } });
      } else {
        const ownerId = existing?.id ?? (await this.createOwner(tx, setup.organizationId, email, dto)).id;
        await tx.orgSetup.update({ where: { id: setup.id }, data: { ownerId, ownerCreated: !existing } });
        // Drop the account this setup made for the wrong person; it never signed in.
        if (setup.ownerCreated) await tx.user.delete({ where: { id: setup.ownerId } });
      }
      await tx.organization.update({ where: { id: setup.organizationId }, data: { email } });
    });

    return this.viewById(setup.id, actor);
  }

  /**
   * Hands the business over: clears the test activity (once), starts the owner's trial, gives the
   * owner their access and emails them. The manager's access then runs out after 14 days.
   */
  async invite(actor: SetupActor, setupId: string) {
    const setup = await this.findManageable(actor, setupId);
    if (setup.invitedAt) throw new ConflictException('The owner has already been invited. Use resend instead.');

    const org = await this.prisma.organization.findUniqueOrThrow({
      where: { id: setup.organizationId },
      select: { name: true, wentLiveAt: true },
    });
    if (!org.wentLiveAt) {
      await this.goLiveService.goLive(setup.organizationId, { confirmName: org.name }, actor);
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.orgSetup.updateMany({
        where: { id: setup.id, invitedAt: null },
        data: { invitedAt: now, accessExpiresAt: new Date(now.getTime() + SETUP_ACCESS_DAYS_AFTER_INVITE * DAY_MS) },
      });
      if (claimed.count === 0) throw new ConflictException('The owner has already been invited');
      // The trial starts at handover. Left alone if a plan was already paid for.
      await tx.organization.updateMany({
        where: { id: setup.organizationId, subscriptionStatus: { in: ['TRIALING', 'EXPIRED'] } },
        data: {
          planTier: 'PRO',
          subscriptionStatus: 'TRIALING',
          trialStartDate: now,
          trialEndDate: new Date(now.getTime() + TRIAL_DAYS * DAY_MS),
        },
      });
      if (!setup.ownerCreated) {
        await tx.userOrganization.upsert({
          where: { userId_organizationId: { userId: setup.ownerId, organizationId: setup.organizationId } },
          create: { userId: setup.ownerId, organizationId: setup.organizationId, roles: ['SUPER_ADMIN'] },
          update: { roles: ['SUPER_ADMIN'] },
        });
      }
    });

    const emailSent = await this.sendInvite(setup.ownerId, org.name);
    return { ...(await this.viewById(setup.id, actor)), emailSent };
  }

  async resendInvite(actor: SetupActor, setupId: string) {
    const setup = await this.findManageable(actor, setupId);
    if (!setup.invitedAt) throw new ConflictException('The owner has not been invited yet');
    const org = await this.prisma.organization.findUniqueOrThrow({
      where: { id: setup.organizationId },
      select: { name: true },
    });
    const emailSent = await this.sendInvite(setup.ownerId, org.name);
    return { ...(await this.viewById(setup.id, actor)), emailSent };
  }

  // ---- Owner: see and remove the access ----

  async currentAccess(organizationId: string) {
    const setup = await this.prisma.orgSetup.findFirst({
      where: { organizationId, accessEndedAt: null, invitedAt: { not: null }, accessExpiresAt: { gt: new Date() } },
      include: setupInclude,
    });
    if (!setup) return null;
    return {
      managerName: `${setup.manager.firstName} ${setup.manager.lastName}`,
      managerEmail: setup.manager.email,
      expiresAt: setup.accessExpiresAt,
    };
  }

  async removeAccess(organizationId: string, actor: { id: string; email: string }) {
    const setup = await this.prisma.orgSetup.findFirst({ where: { organizationId, accessEndedAt: null } });
    if (!setup) throw new NotFoundException('No setup access to remove');
    if (setup.managerId === actor.id) throw new ForbiddenException('Only the owner can do this');
    await this.endAccess(setup, actor.email);
    return { removed: true };
  }

  @Cron('*/10 * * * *')
  async endExpiredAccess(now = new Date()): Promise<number> {
    const expired = await this.prisma.orgSetup.findMany({
      where: { accessEndedAt: null, accessExpiresAt: { lte: now } },
    });
    for (const setup of expired) await this.endAccess(setup, 'expired');
    return expired.length;
  }

  // ---- Internals ----

  private async endAccess(setup: OrgSetup, endedBy: string) {
    await this.prisma.$transaction([
      this.prisma.orgSetup.update({ where: { id: setup.id }, data: { accessEndedAt: new Date(), accessEndedBy: endedBy } }),
      this.prisma.userOrganization.deleteMany({
        where: { userId: setup.managerId, organizationId: setup.organizationId },
      }),
    ]);
    this.logger.log(`Setup access ended for setup ${setup.id} by ${endedBy}`);
  }

  private async findManageable(actor: SetupActor, setupId: string): Promise<OrgSetup> {
    const setup = await this.prisma.orgSetup.findUnique({ where: { id: setupId } });
    const mine =
      !!setup &&
      setup.managerId === actor.id &&
      !setup.accessEndedAt &&
      (!setup.accessExpiresAt || setup.accessExpiresAt > new Date());
    if (!setup || !(actor.isPlatformAdmin || mine)) throw new NotFoundException('Setup not found');
    return setup;
  }

  private async assertUsableOwner(email: string, managerId: string) {
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (!existing) return;
    if (existing.id === managerId) throw new BadRequestException("The owner can't be the manager setting it up");
    if (!existing.isActive) throw new BadRequestException('That email belongs to a deactivated account');
  }

  private createOwner(tx: Prisma.TransactionClient, organizationId: string, email: string, dto: SetupOwnerDto) {
    return tx.user.create({
      data: {
        organizationId,
        email,
        firstName: dto.ownerFirstName.trim(),
        lastName: dto.ownerLastName.trim(),
        roles: ['SUPER_ADMIN'],
        isEmailVerified: false,
      },
    });
  }

  /** Returns false if the email couldn't be sent, so the manager can resend it. */
  private async sendInvite(ownerId: string, orgName: string): Promise<boolean> {
    const owner = await this.prisma.user.findUniqueOrThrow({ where: { id: ownerId } });
    try {
      if (owner.passwordHash || owner.googleId) {
        await this.emailService.sendBusinessReadyEmail(owner.email, owner.firstName, orgName);
      } else {
        await this.prisma.emailVerificationToken.updateMany({
          where: { userId: owner.id, type: TokenType.PASSWORD_SETUP, usedAt: null },
          data: { usedAt: new Date() },
        });
        const token = crypto.randomBytes(32).toString('hex');
        await this.prisma.emailVerificationToken.create({
          data: { userId: owner.id, token, type: TokenType.PASSWORD_SETUP, expiresAt: new Date(Date.now() + INVITE_TOKEN_MS) },
        });
        await this.emailService.sendPasswordSetupEmail(owner.email, owner.firstName, token, orgName);
      }
      return true;
    } catch (error) {
      this.logger.error(`Could not email the owner invite for ${orgName}: ${(error as Error).message}`);
      return false;
    }
  }

  private async viewById(id: string, actor: SetupActor) {
    const row = await this.prisma.orgSetup.findUniqueOrThrow({ where: { id }, include: setupInclude });
    return this.view(row, actor);
  }

  private view(row: SetupRow, actor: SetupActor) {
    const accessActive = !row.accessEndedAt && (!row.accessExpiresAt || row.accessExpiresAt > new Date());
    return {
      id: row.id,
      organizationId: row.organizationId,
      organizationName: row.organization.name,
      posMode: row.organization.posMode,
      owner: { firstName: row.owner.firstName, lastName: row.owner.lastName, email: row.owner.email },
      ownerHasSignedIn: !!(row.owner.passwordHash || row.owner.googleId),
      manager: { name: `${row.manager.firstName} ${row.manager.lastName}`, email: row.manager.email },
      createdAt: row.createdAt,
      invitedAt: row.invitedAt,
      accessExpiresAt: row.accessExpiresAt,
      accessActive,
      // Whether the caller can open the business (only its manager holds a membership).
      canOpen: accessActive && row.managerId === actor.id,
    };
  }
}
