import { Controller, Post, Get, Body, Query, HttpCode, HttpStatus, UseGuards, Req, Res } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { signupContext } from './signup-context';
import { RegisterDto, LoginDto, AuthResponseDto, VerifyEmailDto, SetPasswordDto, ResendVerificationDto, ForgotPasswordDto, ResetPasswordDto, MagicLinkRegisterDto, PinLoginDto, SwitchOrganizationDto, CreateOrganizationDto } from './dto';
import { GoogleAuthGuard } from './guards/google-auth.guard';
import { Public, CurrentUser, CurrentUserData } from '../../common';
import { PosMode } from '@prisma/client';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  @Public()
  @Post('register')
  @Throttle({ global: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Register a new organization and super admin' })
  @ApiResponse({ status: 201, description: 'Registration successful' })
  @ApiResponse({ status: 409, description: 'Email or organization already exists' })
  async register(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.authService.register(dto, signupContext(req));
  }

  @Public()
  @Post('register-magic-link')
  @Throttle({ global: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Register without a password — sends a magic activation link' })
  @ApiResponse({ status: 201, description: 'Magic link sent' })
  @ApiResponse({ status: 409, description: 'Email or organization already exists' })
  async registerMagicLink(@Body() dto: MagicLinkRegisterDto, @Req() req: Request) {
    return this.authService.registerMagicLink(dto, signupContext(req));
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login with email and password' })
  @ApiResponse({ status: 200, description: 'Login successful', type: AuthResponseDto })
  @ApiResponse({ status: 401, description: 'Invalid credentials' })
  async login(@Body() dto: LoginDto): Promise<AuthResponseDto> {
    return this.authService.login(dto);
  }

  @Public()
  @Post('pin-login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ global: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Quick login for POS floor staff via 4-digit PIN' })
  @ApiResponse({ status: 200, description: 'Login successful', type: AuthResponseDto })
  @ApiResponse({ status: 401, description: 'Invalid PIN or too many attempts' })
  async pinLogin(@Body() dto: PinLoginDto): Promise<AuthResponseDto> {
    return this.authService.pinLogin(dto);
  }

  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify email with token' })
  @ApiResponse({ status: 200, description: 'Email verified', type: AuthResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid or expired token' })
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<AuthResponseDto> {
    return this.authService.verifyEmail(dto);
  }

  @Public()
  @Post('set-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Set password for invited user' })
  @ApiResponse({ status: 200, description: 'Password set successfully', type: AuthResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid or expired token' })
  async setPassword(@Body() dto: SetPasswordDto): Promise<AuthResponseDto> {
    return this.authService.setPassword(dto);
  }

  @Public()
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @Throttle({ global: { limit: 3, ttl: 60000 } })
  @ApiOperation({ summary: 'Resend verification email' })
  @ApiResponse({ status: 200, description: 'Verification email sent if account exists' })
  async resendVerification(@Body() dto: ResendVerificationDto) {
    return this.authService.resendVerification(dto);
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ global: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Request a password reset email' })
  @ApiResponse({ status: 200, description: 'Reset email sent if account exists' })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset password using token' })
  @ApiResponse({ status: 200, description: 'Password reset successful', type: AuthResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid or expired token' })
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<AuthResponseDto> {
    return this.authService.resetPassword(dto);
  }

  @Public()
  @Get('validate-token')
  @ApiOperation({ summary: 'Validate a verification/setup token' })
  @ApiResponse({ status: 200, description: 'Token validation result' })
  async validateToken(
    @Query('token') token: string,
    @Query('type') type: string,
  ) {
    return this.authService.validateToken(token, type);
  }

  @Public()
  @Get('dev/latest-token')
  @ApiOperation({ summary: 'Get the latest verification token for an email (Dev-only)' })
  @ApiResponse({ status: 200, description: 'The verification token' })
  async getLatestToken(@Query('email') email: string) {
    return this.authService.getLatestToken(email);
  }

  @Public()
  @Get('google')
  @UseGuards(GoogleAuthGuard)
  @ApiOperation({ summary: 'Initiate Google OAuth login' })
  async googleAuth() {
    // Passport redirects to Google — no body needed. GoogleAuthGuard encodes ?type= as the
    // OAuth `state` param so it survives the round trip to Google and back (see its own comment).
  }

  @Public()
  @Get('google/callback')
  @UseGuards(AuthGuard('google'))
  @ApiOperation({ summary: 'Google OAuth callback' })
  async googleCallback(@Req() req: any, @Res() res: any) {
    const frontendUrl = this.configService.get<string>('google.frontendUrl');
    try {
      // Echoed back verbatim by Google from the `state` we sent in GoogleAuthGuard — only read
      // on the "new org" branch inside findOrCreateGoogleUser, so it's harmless/ignored for an
      // existing user signing back in via a link that happens to carry a stale/different `type`.
      const posMode: PosMode = req.query?.state === 'RETAIL' ? 'RETAIL' : 'RESTAURANT';
      const { token, isNewUser } = await this.authService.findOrCreateGoogleUser(req.user, posMode);
      return res.redirect(`${frontendUrl}/auth/google/callback?token=${token}&new=${isNewUser}`);
    } catch {
      return res.redirect(`${frontendUrl}/login?error=google_auth_failed`);
    }
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current user profile' })
  @ApiResponse({ status: 200, description: 'User profile retrieved' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getProfile(@CurrentUser() user: CurrentUserData) {
    return this.authService.getProfile(user.id);
  }

  @Get('my-organizations')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List organizations the current user can switch into' })
  @ApiResponse({ status: 200, description: 'List of organization memberships' })
  async getMyOrganizations(@CurrentUser() user: CurrentUserData) {
    return this.authService.getMyOrganizations(user.id);
  }

  @Post('switch-org')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Switch the active organization for the current session' })
  @ApiResponse({ status: 200, description: 'Switched successfully', type: AuthResponseDto })
  @ApiResponse({ status: 401, description: 'Not a member of the requested organization' })
  async switchOrganization(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: SwitchOrganizationDto,
  ): Promise<AuthResponseDto> {
    return this.authService.switchOrganization(user.id, dto.organizationId);
  }

  @Post('organizations')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create another organization under your own login and switch into it' })
  @ApiResponse({ status: 201, description: 'Created and switched — same shape as switch-org', type: AuthResponseDto })
  @ApiResponse({ status: 403, description: 'Email not verified, or a "View as" session' })
  async createOrganization(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: CreateOrganizationDto,
  ): Promise<AuthResponseDto> {
    return this.authService.createAdditionalOrganization(user, dto);
  }

  @Post('verify-password')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Verify user password for security validation' })
  @ApiResponse({ status: 200, description: 'Verification result' })
  async verifyPassword(
    @CurrentUser() user: CurrentUserData,
    @Body('password') password?: string,
  ) {
    return this.authService.verifyPassword(user.id, password);
  }
}
