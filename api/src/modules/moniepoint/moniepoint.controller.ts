import { OwnerOnly } from '../../common/decorators/owner-only.decorator';
import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  Headers,
  Req,
  RawBodyRequest,
  Logger,
} from '@nestjs/common';
import { Request } from 'express';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { MoniepointService } from './moniepoint.service';
import {
  SetupMoniepointDto,
  IntrospectMoniepointDto,
  SetWebhookSecretDto,
  AssignUnreconciledTransferDto,
  IgnoreUnreconciledTransferDto,
  ResolveToWalletUnreconciledTransferDto,
  SuggestUnreconciledTransfersQueryDto,
} from './dto';
import { CurrentUser, CurrentUserData, Public, Roles, Role, Can } from '../../common';

import { MissedNotificationsService } from './missed-notifications.service';
import { MissedNotificationsQueryDto } from './dto/missed-notifications.dto';

@ApiTags('Moniepoint POS')
@Controller()
export class MoniepointController {
  private readonly logger = new Logger(MoniepointController.name);

  constructor(
    private readonly moniepointService: MoniepointService,
    private readonly missedNotificationsService: MissedNotificationsService,
  ) {}

  @Post('organizations/setup-moniepoint')
  @OwnerOnly()
  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: "Store this restaurant's own Moniepoint POS business account credentials (clientId/clientSecret)" })
  @ApiResponse({ status: 201, description: 'Credentials saved' })
  async setup(
    @Body() dto: SetupMoniepointDto,
    @CurrentUser('organizationId') organizationId: string,
  ) {
    return this.moniepointService.setupCredentials(organizationId, dto);
  }

  @Post('organizations/moniepoint-introspect')
  @OwnerOnly()
  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'List the Moniepoint businesses an API key can access (GET /v1/introspect). Stores nothing.' })
  @ApiResponse({ status: 201, description: 'Businesses linked to the key' })
  async introspect(@Body() dto: IntrospectMoniepointDto) {
    return this.moniepointService.introspectBusinesses(dto.clientSecret);
  }

  @Get('organizations/moniepoint-missed-notifications')
  @OwnerOnly()
  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: "Compare Moniepoint's webhook log with what was recorded. Changes nothing." })
  async missedNotifications(
    @Query() query: MissedNotificationsQueryDto,
    @CurrentUser('organizationId') organizationId: string,
  ) {
    return this.missedNotificationsService.check(organizationId, query.from, query.to);
  }

  @Get('organizations/moniepoint-status')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get Moniepoint POS setup status' })
  @ApiResponse({ status: 200, description: 'Moniepoint POS status' })
  async getStatus(@CurrentUser('organizationId') organizationId: string) {
    return this.moniepointService.getStatus(organizationId);
  }

  @Delete('organizations/moniepoint')
  @OwnerOnly()
  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Remove stored Moniepoint POS credentials' })
  @ApiResponse({ status: 200, description: 'Credentials removed' })
  async disconnect(@CurrentUser('organizationId') organizationId: string) {
    return this.moniepointService.disconnect(organizationId);
  }

  @Get('moniepoint-unreconciled-transfers')
  @ApiBearerAuth()
  @ApiOperation({ summary: "List bank transfers into the merchant's account that couldn't be auto-matched to an order" })
  @Can('UNRECONCILED_TRANSFERS')
  async listUnreconciledTransfers(
    @CurrentUser('organizationId') organizationId: string,
    @Query('status') status?: 'PENDING_REVIEW' | 'RESOLVED' | 'IGNORED',
  ) {
    return this.moniepointService.listUnreconciledTransfers(organizationId, status);
  }

  @Get('moniepoint-unreconciled-transfers/suggestions')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Unmatched Moniepoint payments from the last 12 hours that could be for this order (Close & Pay)' })
  @Can('UNRECONCILED_TRANSFERS')
  async suggestUnreconciledTransfers(
    @CurrentUser('organizationId') organizationId: string,
    @Query() query: SuggestUnreconciledTransfersQueryDto,
  ) {
    return this.moniepointService.suggestUnreconciledTransfersForOrder(organizationId, query.orderId, query.amount);
  }

  @Post('moniepoint-unreconciled-transfers/:id/assign')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Manually apply an unreconciled transfer to a specific order' })
  @Can('UNRECONCILED_TRANSFERS')
  async assignUnreconciledTransfer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignUnreconciledTransferDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.moniepointService.assignUnreconciledTransfer(user.organizationId, id, dto.orderId, user.id);
  }

  @Post('moniepoint-unreconciled-transfers/:id/resolve-wallet')
  @ApiBearerAuth()
  @ApiOperation({ summary: "Mark an unreconciled transfer as a wallet top-up and credit the chosen customer's wallet" })
  @Can('UNRECONCILED_TRANSFERS')
  async resolveUnreconciledTransferToWallet(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveToWalletUnreconciledTransferDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.moniepointService.resolveUnreconciledTransferToWallet(user.organizationId, id, dto.customerId, user.id, dto.notes);
  }

  @Post('moniepoint-unreconciled-transfers/:id/ignore')
  @ApiBearerAuth()
  @ApiOperation({ summary: "Mark an unreconciled transfer as not belonging to any order" })
  @Can('UNRECONCILED_TRANSFERS')
  async ignoreUnreconciledTransfer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: IgnoreUnreconciledTransferDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.moniepointService.ignoreUnreconciledTransfer(user.organizationId, id, user.id, dto.notes);
  }

  @Post('organizations/moniepoint-subscribe-webhook')
  @OwnerOnly()
  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Register this org\'s webhook URL with Moniepoint (POST /v1/webhook-subscriptions) — run once after setup' })
  @ApiResponse({ status: 201, description: 'Webhook subscription created' })
  async subscribeWebhook(@CurrentUser('organizationId') organizationId: string) {
    return this.moniepointService.subscribeToWebhook(organizationId);
  }

  @Post('organizations/moniepoint-webhook-secret')
  @OwnerOnly()
  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Store the webhook secret copied from the Moniepoint dashboard after creating the subscription' })
  @ApiResponse({ status: 201, description: 'Webhook secret saved' })
  async setWebhookSecret(
    @Body() dto: SetWebhookSecretDto,
    @CurrentUser('organizationId') organizationId: string,
  ) {
    return this.moniepointService.setWebhookSecret(organizationId, dto.webhookSecret);
  }

  // TODO(security): the signature check runs and logs computed-vs-received (see
  // MoniepointService.processIncomingWebhook), but does NOT reject on mismatch — the exact
  // signed-string format is an educated guess pending confirmation against a real delivery.
  // Once confirmed/corrected, this must start rejecting mismatches with 400. Right now this
  // endpoint does not actually enforce anything — see the SECURITY GAP note on
  // MoniepointService.verifyWebhookSignature.
  @Post('webhooks/moniepoint')
  @Public()
  @ApiOperation({ summary: 'Moniepoint POS transaction webhook (signature logged, not yet enforced — see TODO)' })
  @ApiResponse({ status: 200, description: 'Webhook processed' })
  async handleWebhook(
    @Headers('moniepoint-webhook-id') webhookId: string,
    @Headers('moniepoint-webhook-timestamp') timestamp: string,
    @Headers('moniepoint-webhook-signature') signature: string,
    @Req() req: RawBodyRequest<Request>,
  ) {
    const rawBody = req.rawBody?.toString() || JSON.stringify(req.body);
    this.logger.log(`Received Moniepoint webhook: id=${webhookId ?? 'unknown'}`);
    return this.moniepointService.processIncomingWebhook(rawBody, webhookId, timestamp, signature);
  }
}
