import { Controller, Get, Patch, Post, Delete, Param, Query, Body, UseGuards, NotFoundException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { PlatformService } from './platform.service';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { UpdatePlatformOrgDto } from './dto/update-platform-org.dto';
import { GrantOrgAccessDto } from './dto/grant-org-access.dto';
import { UpdateMembershipRolesDto } from './dto/update-membership-roles.dto';
import { ExtendTrialDto } from './dto/extend-trial.dto';
import { RecordSubscriptionPaymentDto } from './dto/record-subscription-payment.dto';
import { SubscriptionService } from '../subscription/subscription.service';
import { GoLiveDto } from './dto/go-live.dto';
import { OrgGoLiveService } from './org-go-live.service';
import { WarRoomService } from './war-room.service';
import { AdminActivityService } from './admin-activity.service';
import { CurrentUser, CurrentUserData } from '../../common/decorators/current-user.decorator';
import { PlanTier, SubscriptionStatus } from '@prisma/client';

@ApiTags('Platform')
@ApiBearerAuth()
@Controller('platform')
@UseGuards(PlatformAdminGuard)
export class PlatformController {
  constructor(
    private readonly platformService: PlatformService,
    private readonly orgGoLiveService: OrgGoLiveService,
    private readonly subscriptionService: SubscriptionService,
    private readonly warRoomService: WarRoomService,
    private readonly adminActivityService: AdminActivityService,
  ) {}

  @Get('war-room')
  @ApiOperation({ summary: 'What is happening across the platform right now, and what needs action' })
  @ApiResponse({ status: 200, description: 'Live totals, a ranked list of problems, and one row per venue' })
  @ApiResponse({ status: 403, description: 'Not a platform admin' })
  async getWarRoom() {
    return this.warRoomService.getWarRoom();
  }

  @Get('admin-activity')
  @ApiOperation({ summary: "When each organization's admins and super admins last signed in and were last active" })
  @ApiResponse({ status: 200, description: 'Organizations with their admins, most recently active first' })
  @ApiResponse({ status: 403, description: 'Not a platform admin' })
  async getAdminActivity() {
    return this.adminActivityService.getAdminActivity();
  }

  @Get('dashboard')
  @ApiOperation({ summary: 'Get platform admin dashboard data' })
  @ApiResponse({ status: 200, description: 'Platform dashboard data' })
  @ApiResponse({ status: 403, description: 'Not a platform admin' })
  async getDashboard(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.platformService.getDashboard(startDate, endDate);
  }

  @Get('pos-dashboard')
  @ApiOperation({ summary: 'Get platform admin dashboard data for POS-enabled organizations' })
  @ApiResponse({ status: 200, description: 'Platform POS dashboard data' })
  @ApiResponse({ status: 403, description: 'Not a platform admin' })
  async getPosDashboard(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.platformService.getPosDashboard(startDate, endDate);
  }

  @Get('daily-orders')
  @ApiOperation({ summary: 'New orders per POS organization per day (Africa/Lagos)' })
  @ApiResponse({ status: 200, description: 'Daily order counts, oldest day first; the last day is today' })
  @ApiResponse({ status: 403, description: 'Not a platform admin' })
  async getDailyOrders(@Query('days') days?: string) {
    return this.platformService.getDailyOrders(days);
  }

  @Get('organizations')
  @ApiOperation({ summary: 'Get paginated organizations with search and filters' })
  @ApiResponse({ status: 200, description: 'Paginated organizations list' })
  async getOrganizations(
    @Query('search') search?: string,
    @Query('planTier') planTier?: PlanTier,
    @Query('subscriptionStatus') subscriptionStatus?: SubscriptionStatus,
    @Query('isGrandfathered') isGrandfathered?: string,
    @Query('sort') sort?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.platformService.getOrganizations({
      search,
      planTier,
      subscriptionStatus,
      isGrandfathered,
      sort,
      page,
      limit,
    });
  }

  @Get('organizations/:id')
  @ApiOperation({ summary: 'Get organization details' })
  @ApiResponse({ status: 200, description: 'Organization details' })
  @ApiResponse({ status: 404, description: 'Organization not found' })
  async getOrganizationDetails(@Param('id') id: string) {
    const details = await this.platformService.getOrganizationDetails(id);
    if (!details) {
      throw new NotFoundException('Organization not found');
    }
    return details;
  }

  @Patch('organizations/:id')
  @ApiOperation({ summary: 'Update organization subscription and billing config' })
  @ApiResponse({ status: 200, description: 'Organization updated' })
  async updateOrganization(
    @Param('id') id: string,
    @Body() dto: UpdatePlatformOrgDto,
  ) {
    return this.platformService.updateOrganization(id, dto);
  }

  @Patch('organizations/:id/trial')
  @ApiOperation({ summary: 'Extend (or shorten) an organization\'s Pro trial by a custom number of days' })
  @ApiResponse({ status: 200, description: 'Trial end date updated' })
  @ApiResponse({ status: 404, description: 'Organization not found' })
  async extendTrial(
    @Param('id') id: string,
    @Body() dto: ExtendTrialDto,
  ) {
    return this.platformService.extendTrial(id, dto.days);
  }

  @Post('organizations/:id/subscription-payment')
  @ApiOperation({
    summary: 'Record a subscription payment made outside the app (bank transfer, cash) as if the org paid in-app',
  })
  @ApiResponse({ status: 201, description: 'Plan activated or extended; payment stored in the payment history' })
  @ApiResponse({ status: 404, description: 'Organization not found' })
  @ApiResponse({ status: 409, description: 'A payment with this reference was already recorded' })
  async recordSubscriptionPayment(
    @Param('id') id: string,
    @Body() dto: RecordSubscriptionPaymentDto,
    @CurrentUser() admin: CurrentUserData,
  ) {
    return this.subscriptionService.recordManualPayment(id, dto, admin.email);
  }

  @Get('organizations/:id/go-live/preview')
  @ApiOperation({ summary: 'Count the pre-launch test activity that Go live would delete' })
  @ApiResponse({ status: 404, description: 'Organization not found' })
  async previewGoLive(@Param('id') id: string) {
    return this.orgGoLiveService.preview(id);
  }

  @Post('organizations/:id/go-live')
  @ApiOperation({ summary: "Delete an org's pre-launch test activity, keeping its setup. Runs once per org." })
  @ApiResponse({ status: 400, description: 'Confirmation name does not match' })
  @ApiResponse({ status: 409, description: 'Organization already went live' })
  async goLive(
    @Param('id') id: string,
    @Body() dto: GoLiveDto,
    @CurrentUser() admin: CurrentUserData,
  ) {
    return this.orgGoLiveService.goLive(id, dto, { id: admin.id, email: admin.email });
  }

  @Get('vendor-payouts/pending')
  @ApiOperation({ summary: 'List vendor subaccounts across all organizations awaiting manual Paystack review' })
  @ApiResponse({ status: 200, description: 'Pending/failed vendor subaccounts' })
  async getPendingVendorPayouts() {
    return this.platformService.getPendingVendorPayouts();
  }

  @Patch('vendor-payouts/:vendorId/activate')
  @ApiOperation({ summary: 'Mark a vendor subaccount ACTIVE after manually verifying it in the Paystack Dashboard' })
  @ApiResponse({ status: 200, description: 'Vendor payout status updated' })
  async activateVendorPayout(@Param('vendorId') vendorId: string) {
    return this.platformService.activateVendorPayout(vendorId);
  }

  @Get('users/by-email')
  @ApiOperation({ summary: 'Look up a user by exact email across all organizations' })
  @ApiResponse({ status: 200, description: 'User and their current organization memberships' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async findUserByEmail(@Query('email') email: string) {
    return this.platformService.findUserByEmail(email);
  }

  @Post('users/:userId/organizations')
  @ApiOperation({ summary: 'Grant a user access to another organization (creates/updates their membership)' })
  @ApiResponse({ status: 200, description: 'Membership created or updated' })
  @ApiResponse({ status: 404, description: 'User or organization not found' })
  async grantOrganizationAccess(
    @Param('userId') userId: string,
    @Body() dto: GrantOrgAccessDto,
  ) {
    return this.platformService.grantOrganizationAccess(userId, dto.organizationId, dto.roles);
  }

  @Patch('users/:userId/organizations/:organizationId')
  @ApiOperation({ summary: "Replace the roles a user holds in one of their organizations (primary org included)" })
  @ApiResponse({ status: 200, description: 'Roles updated' })
  @ApiResponse({ status: 404, description: 'User, organization, or membership not found' })
  async updateMembershipRoles(
    @Param('userId') userId: string,
    @Param('organizationId') organizationId: string,
    @Body() dto: UpdateMembershipRolesDto,
  ) {
    return this.platformService.updateMembershipRoles(userId, organizationId, dto.roles);
  }

  @Delete('users/:userId/organizations/:organizationId')
  @ApiOperation({ summary: "Remove a user's access to an organization that isn't their primary one" })
  @ApiResponse({ status: 200, description: 'Membership removed' })
  @ApiResponse({ status: 400, description: "That is the user's primary organization" })
  @ApiResponse({ status: 404, description: 'User, organization, or membership not found' })
  async removeOrganizationAccess(@Param('userId') userId: string, @Param('organizationId') organizationId: string) {
    return this.platformService.removeOrganizationAccess(userId, organizationId);
  }
}
