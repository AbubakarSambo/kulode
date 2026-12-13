import { OwnerOnly } from '../../common/decorators/owner-only.decorator';
import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Delete,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { SubscriptionService } from './subscription.service';
import { DirectDebitChargeDto, SubscribeDto } from './dto';
import { CurrentUser, Roles, Role } from '../../common';

@ApiTags('Subscription')
@ApiBearerAuth()
@Controller('subscription')
export class SubscriptionController {
  constructor(private readonly subscriptionService: SubscriptionService) {}

  @Get('current')
  @ApiOperation({ summary: 'Get current plan and usage' })
  @ApiResponse({ status: 200, description: 'Current plan details' })
  async getCurrentPlan(@CurrentUser('organizationId') organizationId: string) {
    return this.subscriptionService.getCurrentPlan(organizationId);
  }

  @Post('subscribe')
  @OwnerOnly()
  // Supervisors and managers are often the ones on site when a trial ends, so they can start a
  // payment. Cancelling and the auto-renew toggle stay admin-only.
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPERVISOR)
  @ApiOperation({ summary: 'Subscribe to a plan' })
  @ApiResponse({ status: 201, description: 'Paystack payment URL' })
  async subscribe(
    @Body() dto: SubscribeDto,
    @CurrentUser('organizationId') organizationId: string,
    @CurrentUser('email') email: string,
  ) {
    return this.subscriptionService.subscribe(
      organizationId,
      dto.planTier,
      dto.billingPeriod,
      email,
      dto.paymentMethod ?? 'CARD',
    );
  }

  @Get('direct-debit/banks')
  @ApiOperation({ summary: 'Banks that can be linked for bank-account renewals' })
  async getDirectDebitBanks() {
    return this.subscriptionService.getDirectDebitBanks();
  }

  // Linking a bank account lets us debit it on every renewal, so unlike starting an upgrade it
  // stays with the account admins.
  @Post('direct-debit/setup')
  @OwnerOnly()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Start linking a bank account for renewals (no payment is taken)' })
  @ApiResponse({ status: 201, description: 'Paystack page where the bank account is linked' })
  async setupDirectDebit(
    @CurrentUser('organizationId') organizationId: string,
    @CurrentUser('email') email: string,
  ) {
    return this.subscriptionService.setupDirectDebit(organizationId, email);
  }

  @Post('direct-debit/charge')
  @OwnerOnly()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Pay for a plan from a bank account and create the renewal mandate' })
  @ApiResponse({ status: 201, description: 'Next step: transfer details, a bank approval link, or done' })
  async chargeDirectDebit(
    @Body() dto: DirectDebitChargeDto,
    @CurrentUser('organizationId') organizationId: string,
    @CurrentUser('email') email: string,
  ) {
    return this.subscriptionService.chargeDirectDebit(organizationId, email, dto);
  }

  @Delete('direct-debit')
  @OwnerOnly()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Remove the linked bank account; renewals go back to the card' })
  async removeDirectDebit(@CurrentUser('organizationId') organizationId: string) {
    return this.subscriptionService.removeDirectDebit(organizationId);
  }

  @Patch('auto-renew')
  @OwnerOnly()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Toggle subscription auto-renewal' })
  @ApiResponse({ status: 200, description: 'Auto-renew status updated' })
  async toggleAutoRenew(
    @Body('enabled') enabled: boolean,
    @CurrentUser('organizationId') organizationId: string,
  ) {
    return this.subscriptionService.toggleAutoRenew(organizationId, enabled);
  }

  @Post('cancel')
  @OwnerOnly()
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Cancel subscription' })
  @ApiResponse({ status: 200, description: 'Subscription cancelled' })
  async cancel(@CurrentUser('organizationId') organizationId: string) {
    return this.subscriptionService.cancelSubscription(organizationId);
  }

  @Post('verify-payment')
  @OwnerOnly()
  @ApiOperation({ summary: 'Verify and activate a subscription payment' })
  @ApiResponse({ status: 200, description: 'Subscription activated' })
  async verifyPayment(
    @Body('reference') reference: string,
    @CurrentUser('organizationId') organizationId: string,
  ) {
    return this.subscriptionService.verifyAndActivatePayment(organizationId, reference);
  }

  @Get('payment-history')
  @ApiOperation({ summary: 'Get subscription payment history' })
  @ApiResponse({ status: 200, description: 'Payment records' })
  async getPaymentHistory(@CurrentUser('organizationId') organizationId: string) {
    return this.subscriptionService.getPaymentHistory(organizationId);
  }
}
