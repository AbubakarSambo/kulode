import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { emailDomain, SignupContext } from './signup-context';
import { RegisterDto, LoginDto, AuthResponseDto, VerifyEmailDto, SetPasswordDto, ResendVerificationDto, ForgotPasswordDto, ResetPasswordDto, MagicLinkRegisterDto, PinLoginDto, CreateOrganizationDto } from './dto';
import { TokenType, PosMode, Prisma } from '@prisma/client';
import { hasPermission, PIN_ELIGIBLE_ROLES, Role } from '../../common';
import { recordSignIn } from '../../common/user-activity';
import { pinLookupFor, pinLookupPrefix } from '../../common/pin-lookup';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private configService: ConfigService,
    private emailService: EmailService,
  ) {}

  private describe(email: string, ctx: SignupContext): string {
    return `emailDomain=${emailDomain(email)} ip=${ctx.ip ?? '-'} origin=${ctx.origin ?? '-'} ua="${ctx.userAgent ?? '-'}"`;
  }

  async register(dto: RegisterDto, ctx: SignupContext = {}): Promise<{ message: string; email: string }> {
    if (dto._hp) {
      this.logger.warn(`Signup blocked by honeypot method=password ${this.describe(dto.email, ctx)}`);
      return {
        message: 'Registration successful. Please check your email to verify your account.',
        email: dto.email.toLowerCase(),
      };
    }

    // Check if email already exists
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
    });

    if (existingUser) {
      throw new ConflictException(
        'You already have an account with this email. Sign in, then use "New organization" in the menu under your name to add another business.',
      );
    }

    // Generate organization slug
    const slug = this.generateSlug(dto.organizationName);

    // Check if slug exists
    const existingOrg = await this.prisma.organization.findUnique({
      where: { slug },
    });

    if (existingOrg) {
      throw new ConflictException('Organization name already taken');
    }

    // Hash password
    const passwordHash = await bcrypt.hash(dto.password, 12);

    // Create organization, user, and verification token in a transaction
    const result = await this.prisma.$transaction(async (tx) => {
      const organization = await this.createOrganizationWithDefaults(tx, {
        name: dto.organizationName,
        slug,
        email: dto.email.toLowerCase(),
        posMode: dto.posMode,
      });

      // Create super admin user
      const user = await tx.user.create({
        data: {
          organizationId: organization.id,
          email: dto.email.toLowerCase(),
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          roles: ['SUPER_ADMIN'],
          isEmailVerified: false,
        },
      });

      // Create verification token
      const token = crypto.randomBytes(32).toString('hex');
      await tx.emailVerificationToken.create({
        data: {
          userId: user.id,
          token,
          type: TokenType.EMAIL_VERIFICATION,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
        },
      });

      return { user, token };
    });

    // Send verification email
    await this.emailService.sendVerificationEmail(
      dto.email.toLowerCase(),
      dto.firstName,
      result.token,
      dto.posMode,
    );

    this.logger.log(
      `Signup created method=password orgId=${result.user.organizationId} userId=${result.user.id} ${this.describe(dto.email, ctx)}`,
    );

    return {
      message: 'Registration successful. Please check your email to verify your account.',
      email: dto.email.toLowerCase(),
    };
  }

  async registerMagicLink(dto: MagicLinkRegisterDto, ctx: SignupContext = {}): Promise<{ message: string; email: string }> {
    if (dto._hp) {
      this.logger.warn(`Signup blocked by honeypot method=magic_link ${this.describe(dto.email, ctx)}`);
      return {
        message: 'Account created. Please check your email to activate your account.',
        email: dto.email.toLowerCase(),
      };
    }

    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
    });

    if (existingUser) {
      throw new ConflictException(
        'You already have an account with this email. Sign in, then use "New organization" in the menu under your name to add another business.',
      );
    }

    const slug = this.generateSlug(dto.organizationName);

    const existingOrg = await this.prisma.organization.findUnique({
      where: { slug },
    });

    if (existingOrg) {
      throw new ConflictException('Organization name already taken');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const organization = await this.createOrganizationWithDefaults(tx, {
        name: dto.organizationName,
        slug,
        email: dto.email.toLowerCase(),
        posMode: dto.posMode,
      });

      const user = await tx.user.create({
        data: {
          organizationId: organization.id,
          email: dto.email.toLowerCase(),
          passwordHash: null,
          firstName: dto.firstName,
          lastName: dto.lastName,
          roles: ['SUPER_ADMIN'],
          isEmailVerified: false,
        },
      });

      const token = crypto.randomBytes(32).toString('hex');
      await tx.emailVerificationToken.create({
        data: {
          userId: user.id,
          token,
          type: TokenType.EMAIL_VERIFICATION,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });

      return { user, token };
    });

    await this.emailService.sendMagicLinkEmail(
      dto.email.toLowerCase(),
      dto.firstName,
      result.token,
    );

    this.logger.log(
      `Signup created method=magic_link orgId=${result.user.organizationId} userId=${result.user.id} ${this.describe(dto.email, ctx)}`,
    );

    return {
      message: 'Account created. Please check your email to activate your account.',
      email: dto.email.toLowerCase(),
    };
  }

  async login(dto: LoginDto): Promise<any> {
    try {
      const user = await this.prisma.user.findUnique({
        where: { email: dto.email.toLowerCase() },
        include: { organization: true },
      });

      if (!user) {
        throw new UnauthorizedException('Invalid email or password');
      }

      if (!user.isActive) {
        throw new UnauthorizedException('Account is deactivated');
      }

      if (!user.isEmailVerified) {
        throw new UnauthorizedException('Please verify your email before logging in');
      }

      if (!user.passwordHash) {
        if (user.googleId) {
          // Google-only user trying password login — send them a link to add a password
          const token = crypto.randomBytes(32).toString('hex');
          await this.prisma.emailVerificationToken.create({
            data: {
              userId: user.id,
              token,
              type: TokenType.PASSWORD_SETUP,
              expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
            },
          });
          this.emailService.sendAddPasswordEmail(user.email, user.firstName, token).catch((err) => {
            this.logger.error(`Failed to send add-password email to ${user.email}: ${err.message}`);
          });
          throw new UnauthorizedException('Your account uses Google Sign-In. We\'ve emailed you a link to set a password.');
        }
        throw new UnauthorizedException('Please check your email for an activation link to set your password');
      }

      const isPasswordValid = await bcrypt.compare(dto.password, user.passwordHash);

      if (!isPasswordValid) {
        throw new UnauthorizedException('Invalid email or password');
      }

      const accessToken = this.generateToken(user);
      await recordSignIn(this.prisma, user.id);

      return this.buildAuthResponse(user, accessToken);
    } catch (error) {
      this.logger.error(`Error in login for email ${dto.email}:`, error.stack || error);
      throw error;
    }
  }

  async verifyEmail(dto: VerifyEmailDto): Promise<any> {
    const tokenRecord = await this.prisma.emailVerificationToken.findUnique({
      where: { token: dto.token },
      include: { user: { include: { organization: true } } },
    });

    if (!tokenRecord) {
      throw new BadRequestException('Invalid verification token');
    }

    if (tokenRecord.usedAt) {
      // Idempotent: if the user is already verified (e.g. Strict Mode double-fire, double-click),
      // return success rather than an error so the UX flow completes normally.
      if (tokenRecord.user.isEmailVerified) {
        const u = tokenRecord.user;
        const org = u.organization;
        const accessToken = this.generateToken(u);
        return {
          accessToken,
          needsPasswordSetup: false,
          setupToken: undefined,
          user: {
            id: u.id,
            email: u.email,
            firstName: u.firstName,
            lastName: u.lastName,
            roles: u.roles,
            businessRole: u.businessRole,
            organizationId: u.organizationId,
            organizationName: org.name,
            isPlatformAdmin: u.isPlatformAdmin,
            isPlatformManager: u.isPlatformManager,
            plan: {
              planTier: org.planTier,
              subscriptionStatus: org.subscriptionStatus,
              trialEndDate: org.trialEndDate,
              isGrandfathered: org.isGrandfathered,
            },
            organization: {
              id: org.id,
              name: org.name,
              slug: org.slug,
              isPaystackVerified: org.isPaystackVerified,
              businessType: org.businessType,
              enabledModules: org.enabledModules,
              posMode: org.posMode,
              organizationSize: org.organizationSize,
              vatEnabled: org.vatEnabled,
              taxRate: Number(org.taxRate),
              entertainmentTaxEnabled: org.entertainmentTaxEnabled,
              entertainmentTaxRate: Number(org.entertainmentTaxRate),
              serviceChargeEnabled: org.serviceChargeEnabled,
              serviceChargeRate: Number(org.serviceChargeRate),
            },
          },
        };
      }
      throw new BadRequestException('This token has already been used');
    }

    if (tokenRecord.expiresAt < new Date()) {
      throw new BadRequestException('This verification link has expired. Please request a new one.');
    }

    if (tokenRecord.type !== TokenType.EMAIL_VERIFICATION) {
      throw new BadRequestException('Invalid token type');
    }

    // Mark user as verified and token as used; generate password setup token if no password
    const { user, setupToken } = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: tokenRecord.userId },
        data: { isEmailVerified: true },
      });

      await tx.emailVerificationToken.update({
        where: { id: tokenRecord.id },
        data: { usedAt: new Date() },
      });

      let setupToken: string | undefined;
      if (!tokenRecord.user.passwordHash) {
        setupToken = crypto.randomBytes(32).toString('hex');
        await tx.emailVerificationToken.create({
          data: {
            userId: tokenRecord.userId,
            token: setupToken,
            type: TokenType.PASSWORD_SETUP,
            expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
          },
        });
      }

      return { user: tokenRecord.user, setupToken };
    });

    const accessToken = this.generateToken(user);
    await recordSignIn(this.prisma, user.id);

    return {
      accessToken,
      needsPasswordSetup: !!setupToken,
      setupToken,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        roles: user.roles,
        businessRole: user.businessRole,
        organizationId: user.organizationId,
        organizationName: user.organization.name,
        isPlatformAdmin: user.isPlatformAdmin,
        isPlatformManager: user.isPlatformManager,
        plan: {
          planTier: user.organization.planTier,
          subscriptionStatus: user.organization.subscriptionStatus,
          trialEndDate: user.organization.trialEndDate,
          isGrandfathered: user.organization.isGrandfathered,
        },
        organization: {
          id: user.organization.id,
          name: user.organization.name,
          slug: user.organization.slug,
          isPaystackVerified: user.organization.isPaystackVerified,
          businessType: user.organization.businessType,
          enabledModules: user.organization.enabledModules,
          posMode: user.organization.posMode,
          organizationSize: user.organization.organizationSize,
          vatEnabled: user.organization.vatEnabled,
          taxRate: Number(user.organization.taxRate),
          entertainmentTaxEnabled: user.organization.entertainmentTaxEnabled,
          entertainmentTaxRate: Number(user.organization.entertainmentTaxRate),
          serviceChargeEnabled: user.organization.serviceChargeEnabled,
          serviceChargeRate: Number(user.organization.serviceChargeRate),
        },
      },
    };
  }

  async setPassword(dto: SetPasswordDto): Promise<any> {
    const tokenRecord = await this.prisma.emailVerificationToken.findUnique({
      where: { token: dto.token },
      include: { user: { include: { organization: true } } },
    });

    if (!tokenRecord) {
      throw new BadRequestException('Invalid token');
    }

    if (tokenRecord.usedAt) {
      throw new BadRequestException('This token has already been used');
    }

    if (tokenRecord.expiresAt < new Date()) {
      throw new BadRequestException('This invitation link has expired. Please ask your admin to resend the invite.');
    }

    if (tokenRecord.type !== TokenType.PASSWORD_SETUP) {
      throw new BadRequestException('Invalid token type');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);

    const user = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: tokenRecord.userId },
        data: { passwordHash, isEmailVerified: true },
      });

      await tx.emailVerificationToken.update({
        where: { id: tokenRecord.id },
        data: { usedAt: new Date() },
      });

      return tokenRecord.user;
    });

    const accessToken = this.generateToken(user);
    await recordSignIn(this.prisma, user.id);

    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        roles: user.roles,
        businessRole: user.businessRole,
        organizationId: user.organizationId,
        organizationName: user.organization.name,
        isPlatformAdmin: user.isPlatformAdmin,
        isPlatformManager: user.isPlatformManager,
        plan: {
          planTier: user.organization.planTier,
          subscriptionStatus: user.organization.subscriptionStatus,
          trialEndDate: user.organization.trialEndDate,
          isGrandfathered: user.organization.isGrandfathered,
        },
        organization: {
          id: user.organization.id,
          name: user.organization.name,
          slug: user.organization.slug,
          isPaystackVerified: user.organization.isPaystackVerified,
          businessType: user.organization.businessType,
          enabledModules: user.organization.enabledModules,
          posMode: user.organization.posMode,
          organizationSize: user.organization.organizationSize,
          vatEnabled: user.organization.vatEnabled,
          taxRate: Number(user.organization.taxRate),
          entertainmentTaxEnabled: user.organization.entertainmentTaxEnabled,
          entertainmentTaxRate: Number(user.organization.entertainmentTaxRate),
          serviceChargeEnabled: user.organization.serviceChargeEnabled,
          serviceChargeRate: Number(user.organization.serviceChargeRate),
        },
      },
    };
  }

  async resendVerification(dto: ResendVerificationDto): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
      include: { organization: { select: { posMode: true } } },
    });

    // Always return same message to prevent email enumeration
    const message = 'If an account with that email exists, a verification email has been sent.';

    if (!user || user.isEmailVerified) {
      return { message };
    }

    // Per-email cooldown: don't send if a token was issued in the last 10 minutes
    const recentToken = await this.prisma.emailVerificationToken.findFirst({
      where: {
        userId: user.id,
        type: TokenType.EMAIL_VERIFICATION,
        usedAt: null,
        createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
      },
    });

    if (recentToken) {
      return { message };
    }

    // Invalidate old tokens
    await this.prisma.emailVerificationToken.updateMany({
      where: {
        userId: user.id,
        type: TokenType.EMAIL_VERIFICATION,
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
        type: TokenType.EMAIL_VERIFICATION,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    // Send email (fire-and-forget). The .catch matters: an unhandled rejection here (e.g. Resend
    // down) would crash the whole API process, not just fail this one request.
    this.emailService
      .sendVerificationEmail(user.email, user.firstName, token, user.organization.posMode)
      .catch((err) => this.logger.error(`Failed to resend verification email to ${user.email}: ${err.message}`));

    return { message };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ message: string }> {
    const message = 'If an account with that email exists, a password reset link has been sent.';

    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
    });

    if (!user) {
      return { message };
    }

    // Invalidate existing PASSWORD_RESET tokens
    await this.prisma.emailVerificationToken.updateMany({
      where: {
        userId: user.id,
        type: TokenType.PASSWORD_RESET,
        usedAt: null,
      },
      data: { usedAt: new Date() },
    });

    // Create new token (1 hour expiry)
    const token = crypto.randomBytes(32).toString('hex');
    await this.prisma.emailVerificationToken.create({
      data: {
        userId: user.id,
        token,
        type: TokenType.PASSWORD_RESET,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    // Send email (fire-and-forget, log errors)
    this.emailService.sendPasswordResetEmail(user.email, user.firstName, token).catch((err) => {
      this.logger.error(`Failed to send password reset email to ${user.email}: ${err.message}`);
    });

    return { message };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<AuthResponseDto> {
    const tokenRecord = await this.prisma.emailVerificationToken.findUnique({
      where: { token: dto.token },
      include: { user: { include: { organization: true } } },
    });

    if (!tokenRecord) {
      throw new BadRequestException('Invalid or expired reset link');
    }

    if (tokenRecord.usedAt) {
      throw new BadRequestException('This reset link has already been used');
    }

    if (tokenRecord.expiresAt < new Date()) {
      throw new BadRequestException('This reset link has expired. Please request a new one.');
    }

    if (tokenRecord.type !== TokenType.PASSWORD_RESET) {
      throw new BadRequestException('Invalid token type');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);

    const user = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: tokenRecord.userId },
        // The reset link only reaches the account's inbox, so using it verifies the email too. Without
        // this, an invited user who resets instead of using the invite can't sign in again.
        data: { passwordHash, isEmailVerified: true },
      });

      await tx.emailVerificationToken.update({
        where: { id: tokenRecord.id },
        data: { usedAt: new Date() },
      });

      return tokenRecord.user;
    });

    const accessToken = this.generateToken(user);
    await recordSignIn(this.prisma, user.id);

    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        roles: user.roles,
        organizationId: user.organizationId,
        organizationName: user.organization.name,
        isPlatformAdmin: user.isPlatformAdmin,
        isPlatformManager: user.isPlatformManager,
      },
    };
  }

  async findOrCreateGoogleUser(
    googleUser: {
      googleId: string;
      email: string;
      firstName: string;
      lastName: string;
    },
    // Only used on the "new user, new org" branch below — ignored when merging into an existing
    // account, same as enabledModules already is. Comes from the `state` round-trip on the
    // Google OAuth redirect (see GoogleAuthGuard), since a `?type=` query param can't otherwise
    // survive the trip through Google and back.
    posMode?: PosMode,
  ): Promise<{ token: string; isNewUser: boolean }> {
    const email = googleUser.email.toLowerCase();
    let isNewUser = false;

    // Look up by googleId first
    let user = await this.prisma.user.findFirst({
      where: { googleId: googleUser.googleId },
      include: { organization: true },
    });

    if (!user) {
      // Look up by email (merge case: existing account registered with email/password or magic link)
      const existingByEmail = await this.prisma.user.findUnique({
        where: { email },
        include: { organization: true },
      });

      if (existingByEmail) {
        // Merge: link googleId to existing account and mark email verified
        user = await this.prisma.user.update({
          where: { id: existingByEmail.id },
          data: { googleId: googleUser.googleId, isEmailVerified: true },
          include: { organization: true },
        });
      } else {
        isNewUser = true;
        // New user: create org and account
        const orgName = `${googleUser.firstName}'s Business`;
        const slug = await this.generateUniqueSlug(orgName);

        user = await this.prisma.$transaction(async (tx) => {
          const organization = await this.createOrganizationWithDefaults(tx, {
            name: orgName,
            slug,
            email,
            posMode,
              });

          const newUser = await tx.user.create({
            data: {
              organizationId: organization.id,
              email,
              googleId: googleUser.googleId,
              firstName: googleUser.firstName,
              lastName: googleUser.lastName,
              roles: ['SUPER_ADMIN'],
              isEmailVerified: true,
            },
          });

          return { ...newUser, organization };
        });
      }
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Account is deactivated');
    }

    await recordSignIn(this.prisma, user.id);
    return { token: this.generateToken(user), isNewUser };
  }

  async validateToken(token: string, type: string): Promise<{ valid: boolean; email?: string; firstName?: string }> {
    let tokenType: TokenType;
    if (type === 'PASSWORD_SETUP') {
      tokenType = TokenType.PASSWORD_SETUP;
    } else if (type === 'PASSWORD_RESET') {
      tokenType = TokenType.PASSWORD_RESET;
    } else {
      tokenType = TokenType.EMAIL_VERIFICATION;
    }

    const tokenRecord = await this.prisma.emailVerificationToken.findUnique({
      where: { token },
      include: { user: true },
    });

    if (!tokenRecord || tokenRecord.usedAt || tokenRecord.expiresAt < new Date() || tokenRecord.type !== tokenType) {
      return { valid: false };
    }

    return {
      valid: true,
      email: tokenRecord.user.email,
      firstName: tokenRecord.user.firstName,
    };
  }

  async getLatestToken(email: string): Promise<{ token?: string }> {
    const nodeEnv = this.configService.get<string>('app.nodeEnv') || process.env.NODE_ENV;
    if (nodeEnv !== 'development') {
      throw new NotFoundException();
    }
    const tokenRecord = await this.prisma.emailVerificationToken.findFirst({
      where: {
        user: {
          email: email.toLowerCase(),
        },
        type: TokenType.EMAIL_VERIFICATION,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
    return { token: tokenRecord?.token };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { organization: true },
    });

    if (!user) {
      throw new BadRequestException('User not found');
    }

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      roles: user.roles,
      businessRole: user.businessRole,
      organizationId: user.organizationId,
      organizationName: user.organization.name,
      isPlatformAdmin: user.isPlatformAdmin,
      isPlatformManager: user.isPlatformManager,
      plan: {
        planTier: user.organization.planTier,
        subscriptionStatus: user.organization.subscriptionStatus,
        trialEndDate: user.organization.trialEndDate,
        isGrandfathered: user.organization.isGrandfathered,
      },
      organization: {
        id: user.organization.id,
        name: user.organization.name,
        slug: user.organization.slug,
        isPaystackVerified: user.organization.isPaystackVerified,
        businessType: user.organization.businessType,
        enabledModules: user.organization.enabledModules,
        posMode: user.organization.posMode,
        organizationSize: user.organization.organizationSize,
        vatEnabled: user.organization.vatEnabled,
        taxRate: Number(user.organization.taxRate),
        entertainmentTaxEnabled: user.organization.entertainmentTaxEnabled,
        entertainmentTaxRate: Number(user.organization.entertainmentTaxRate),
        serviceChargeEnabled: user.organization.serviceChargeEnabled,
        serviceChargeRate: Number(user.organization.serviceChargeRate),
      },
    };
  }

  private static readonly IMPERSONATION_TTL_SECONDS = 60 * 60;

  // Mints a read-only "View as Super Admin" token for a platform admin. No UserOrganization row
  // is created — the admin never shows up in the org's Users list or staff pickers — and the
  // token is tied to an ImpersonationSession row that JwtStrategy re-checks, so it can be ended
  // early and every session leaves an audit record.
  async startImpersonation(
    platformAdminId: string,
    organizationId: string,
    meta: { reason?: string; ipAddress?: string; userAgent?: string },
  ): Promise<any> {
    const admin = await this.prisma.user.findUnique({ where: { id: platformAdminId } });
    if (!admin || !admin.isActive || !admin.isPlatformAdmin) {
      throw new UnauthorizedException('Platform admin access required');
    }

    const target = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!target) {
      throw new NotFoundException('Organization not found');
    }

    const expiresAt = new Date(Date.now() + AuthService.IMPERSONATION_TTL_SECONDS * 1000);
    const session = await this.prisma.impersonationSession.create({
      data: {
        platformAdminId,
        organizationId,
        reason: meta.reason,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent?.slice(0, 500),
        expiresAt,
      },
    });

    this.logger.log(`Platform admin ${admin.email} started read-only "View as" session ${session.id} for org ${target.id} (${target.name})`);

    const roles = ['SUPER_ADMIN'];
    const accessToken = this.jwtService.sign(
      { sub: admin.id, email: admin.email, organizationId: target.id, roles, imp: session.id },
      { expiresIn: AuthService.IMPERSONATION_TTL_SECONDS },
    );
    const response = this.buildAuthResponse(
      { ...admin, organizationId: target.id, roles, businessRole: null, isPlatformAdmin: false, isPlatformManager: false, organization: target },
      accessToken,
    );
    return {
      ...response,
      user: {
        ...response.user,
        impersonation: { sessionId: session.id, expiresAt: expiresAt.toISOString(), readOnly: true },
      },
    };
  }

  async endImpersonation(sessionId: string) {
    await this.prisma.impersonationSession.updateMany({
      where: { id: sessionId, endedAt: null },
      data: { endedAt: new Date() },
    });
    return { ended: true };
  }

  private generateToken(
    user: { id: string; email: string; organizationId: string; roles: string[] },
    expiresInSeconds?: number,
  ) {
    const payload = {
      sub: user.id,
      email: user.email,
      organizationId: user.organizationId,
      roles: user.roles,
    };

    return expiresInSeconds ? this.jwtService.sign(payload, { expiresIn: expiresInSeconds }) : this.jwtService.sign(payload);
  }

  private buildAuthResponse(user: any, accessToken: string) {
    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        roles: user.roles,
        businessRole: user.businessRole,
        organizationId: user.organizationId,
        organizationName: user.organization.name,
        isPlatformAdmin: user.isPlatformAdmin,
        isPlatformManager: user.isPlatformManager,
        plan: {
          planTier: user.organization.planTier,
          subscriptionStatus: user.organization.subscriptionStatus,
          trialEndDate: user.organization.trialEndDate,
          isGrandfathered: user.organization.isGrandfathered,
        },
        organization: {
          id: user.organization.id,
          name: user.organization.name,
          slug: user.organization.slug,
          isPaystackVerified: user.organization.isPaystackVerified,
          businessType: user.organization.businessType,
          enabledModules: user.organization.enabledModules,
          posMode: user.organization.posMode,
          organizationSize: user.organization.organizationSize,
          vatEnabled: user.organization.vatEnabled,
          taxRate: Number(user.organization.taxRate),
          entertainmentTaxEnabled: user.organization.entertainmentTaxEnabled,
          entertainmentTaxRate: Number(user.organization.entertainmentTaxRate),
          serviceChargeEnabled: user.organization.serviceChargeEnabled,
          serviceChargeRate: Number(user.organization.serviceChargeRate),
        },
      },
    };
  }

  // In-memory per-org PIN lockout — resets on deploy, which is acceptable for an MVP quick-login
  // path; the existing IP-based @Throttle on the controller route is the primary brute-force guard.
  private readonly pinFailures = new Map<string, { count: number; lockedUntil?: number }>();
  private static readonly PIN_MAX_ATTEMPTS = 5;
  private static readonly PIN_LOCKOUT_MS = 5 * 60 * 1000;

  async pinLogin(dto: PinLoginDto): Promise<any> {
    const state = this.pinFailures.get(dto.organizationId);
    if (state?.lockedUntil && state.lockedUntil > Date.now()) {
      throw new UnauthorizedException('Too many attempts — try again in a few minutes');
    }

    const lookup = pinLookupFor(dto.organizationId, dto.pin);
    const candidates = await this.prisma.user.findMany({
      where: {
        organizationId: dto.organizationId,
        isActive: true,
        pinHash: { not: null },
        roles: { hasSome: PIN_ELIGIBLE_ROLES },
        // The owner of this PIN, plus anyone whose lookup is missing or was made with an old key.
        OR: [{ pinLookup: lookup }, { pinLookup: null }, { NOT: { pinLookup: { startsWith: pinLookupPrefix() } } }],
      },
      include: { organization: true },
    });

    // `hasSome` above is just a DB-level prefilter — a user with ANY non-PIN-eligible role (e.g.
    // Manager + Waiter) must never be allowed to authenticate via PIN, so require every assigned
    // role to be PIN-eligible before treating them as a candidate.
    const eligible = candidates.filter((c) => c.roles.every((r) => PIN_ELIGIBLE_ROLES.includes(r as Role)));

    // bcrypt is deliberately CPU-expensive, so try the lookup's owner alone first, and only then the
    // PINs that have no current lookup yet (concurrently: bcrypt runs on libuv's thread pool).
    const firstMatch = async (users: typeof eligible) => {
      const results = await Promise.all(
        users.map(async (candidate) => ({
          candidate,
          isMatch: candidate.pinHash ? await bcrypt.compare(dto.pin, candidate.pinHash) : false,
        })),
      );
      return results.find((r) => r.isMatch)?.candidate;
    };
    const matched =
      (await firstMatch(eligible.filter((c) => c.pinLookup === lookup))) ??
      (await firstMatch(eligible.filter((c) => c.pinLookup !== lookup)));

    if (!matched) {
      const failures = (state?.count ?? 0) + 1;
      this.pinFailures.set(dto.organizationId, {
        count: failures,
        lockedUntil:
          failures >= AuthService.PIN_MAX_ATTEMPTS ? Date.now() + AuthService.PIN_LOCKOUT_MS : undefined,
      });
      throw new UnauthorizedException('Invalid PIN');
    }

    this.pinFailures.delete(dto.organizationId);

    if (matched.pinLookup !== lookup) {
      // Only speeds up the next sign-in, so a failed write mustn't block this one.
      await this.prisma.user.update({ where: { id: matched.id }, data: { pinLookup: lookup } }).catch(() => {});
    }

    // Shorter-lived than the default password-login token since this is a shared terminal.
    const accessToken = this.generateToken(matched, 16 * 60 * 60);
    return this.buildAuthResponse(matched, accessToken);
  }

  // Lists the orgs this user can switch into: their default org (from User.organizationId,
  // always present) plus any additional UserOrganization memberships. A chain admin invited into
  // other restaurants will have rows beyond the default; most users will only ever see the one.
  async getMyOrganizations(userId: string) {
    const organizationFields = { id: true, name: true, slug: true, enabledModules: true } as const;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { organizationId: true, roles: true, organization: { select: organizationFields } },
    });
    if (!user) return [];

    const memberships = await this.prisma.userOrganization.findMany({
      where: { userId, organizationId: { not: user.organizationId } },
      select: {
        organizationId: true,
        roles: true,
        organization: { select: organizationFields },
      },
      orderBy: { createdAt: 'asc' },
    });

    // Businesses this user is only in to set them up for someone else (platform managers).
    const setups = await this.prisma.orgSetup.findMany({
      where: { managerId: userId, accessEndedAt: null },
      select: { organizationId: true },
    });
    const setupOrgIds = new Set(setups.map((s) => s.organizationId));

    // Whether the org belongs in the "All businesses" view: it has a sales dashboard, the user's
    // role there can open it, and it's one of their own rather than one they're setting up.
    const hasSalesDashboard = (organizationId: string, roles: string[], enabledModules: string) =>
      enabledModules !== 'INVOICING' && hasPermission(roles, 'POS_DASHBOARD_VIEW') && !setupOrgIds.has(organizationId);

    // The default org always comes from the User row itself, not a membership row: users created
    // after the 2026-10-09 backfill never got one, and the User row's roles are the ones the JWT
    // and the Users page actually use for that org.
    return [
      {
        organizationId: user.organizationId,
        organizationName: user.organization.name,
        organizationSlug: user.organization.slug,
        roles: user.roles,
        isDefault: true,
        hasSalesDashboard: hasSalesDashboard(user.organizationId, user.roles, user.organization.enabledModules),
      },
      ...memberships.map((m) => ({
        organizationId: m.organizationId,
        organizationName: m.organization.name,
        organizationSlug: m.organization.slug,
        roles: m.roles,
        isDefault: false,
        hasSalesDashboard: hasSalesDashboard(m.organizationId, m.roles, m.organization.enabledModules),
      })),
    ];
  }

  // Re-signs the caller's token with a different active organization. Membership is re-verified
  // here (not just trusted from the client) — this is the only place that's allowed to change
  // which org a token grants access to, everything downstream (JwtStrategy, every org-scoped
  // query) just trusts whatever org this mints into the token.
  async switchOrganization(userId: string, organizationId: string): Promise<any> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { organization: true },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User not found or inactive');
    }

    // Switching back to the default org uses the User row (see getMyOrganizations) — many users
    // have no membership row for it.
    if (organizationId === user.organizationId) {
      return this.buildAuthResponse(user, this.generateToken(user));
    }

    const membership = await this.prisma.userOrganization.findUnique({
      where: { userId_organizationId: { userId, organizationId } },
    });

    if (!membership) {
      throw new UnauthorizedException('You do not have access to this organization');
    }

    const expiredSetup = await this.prisma.orgSetup.findFirst({
      where: { organizationId, managerId: userId, accessEndedAt: null, accessExpiresAt: { lte: new Date() } },
      select: { id: true },
    });
    // 403 rather than 401, which the client treats as a signed-out session.
    if (expiredSetup) {
      throw new ForbiddenException('Your setup access to this business has ended');
    }

    const target = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
    const accessToken = this.generateToken({ ...user, organizationId, roles: membership.roles });
    return this.buildAuthResponse({ ...user, organizationId, roles: membership.roles, organization: target }, accessToken);
  }

  /**
   * A signed-in user opens another business under the same login (e.g. a second branch). They
   * become its Super Admin through a membership row, and get a token already switched into it.
   * It gets the same 30-day Pro trial as a sign-up.
   */
  async createAdditionalOrganization(
    actor: { id: string; impersonationSessionId?: string },
    dto: CreateOrganizationDto,
  ): Promise<any> {
    if (actor.impersonationSessionId) {
      throw new ForbiddenException("You can't create an organization while viewing as another org");
    }

    const user = await this.prisma.user.findUnique({ where: { id: actor.id } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('User not found or inactive');
    }
    if (user.hasPlaceholderEmail || !user.isEmailVerified) {
      throw new ForbiddenException('Verify your email address before creating another organization');
    }

    const slug = await this.generateUniqueSlug(dto.organizationName);
    const organization = await this.prisma.$transaction(async (tx) => {
      const org = await this.createOrganizationWithDefaults(tx, {
        name: dto.organizationName.trim(),
        slug,
        email: user.email,
        posMode: dto.posMode,
      });
      await tx.userOrganization.create({
        data: { userId: user.id, organizationId: org.id, roles: ['SUPER_ADMIN'], isDefault: false },
      });
      return org;
    });

    this.logger.log(`User ${user.id} created additional organization ${organization.id} (${organization.name})`);
    return this.switchOrganization(user.id, organization.id);
  }

  // Everything a brand-new organization needs, starting with a 30-day Pro trial.
  async createOrganizationWithDefaults(
    tx: Prisma.TransactionClient,
    opts: { name: string; slug: string; email: string; posMode?: PosMode },
  ) {
    const now = new Date();
    const trialEnd = new Date(now);
    trialEnd.setDate(trialEnd.getDate() + 30);

    const organization = await tx.organization.create({
      data: {
        name: opts.name,
        slug: opts.slug,
        email: opts.email,
        platformFeePercent: this.configService.get<number>('app.platformFeePercent') ?? 5,
        planTier: 'PRO',
        subscriptionStatus: 'TRIALING',
        trialStartDate: now,
        trialEndDate: trialEnd,
        enabledModules: 'POS',
        posMode: opts.posMode ?? 'RESTAURANT',
      },
    });

    await tx.expenseCategory.createMany({
      data: ['Supplies', 'Salary', 'Transport', 'Utilities', 'Equipment', 'Marketing', 'Other'].map((name) => ({
        organizationId: organization.id,
        name,
      })),
    });

    return organization;
  }

  async generateUniqueSlug(name: string): Promise<string> {
    const baseSlug = this.generateSlug(name);
    let slug = baseSlug;
    let counter = 2;
    while (await this.prisma.organization.findUnique({ where: { slug } })) {
      slug = `${baseSlug}-${counter++}`;
    }
    return slug;
  }

  private generateSlug(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
  }

  async verifyPassword(userId: string, password?: string): Promise<{ valid: boolean; isSSO: boolean }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new BadRequestException('User not found');
    }

    if (!user.passwordHash) {
      return { valid: false, isSSO: true };
    }

    if (!password) {
      return { valid: false, isSSO: false };
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    return { valid, isSSO: false };
  }
}
