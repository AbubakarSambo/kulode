import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, CurrentUserData, Public, Role, Roles } from '../../common';
import { Can } from '../../common/decorators/roles.decorator';
import { OnlineOrderDeskService } from './online-order-desk.service';
import { CheckoutDto, DeclineOnlineOrderDto, UpdateOnlineOrderingSettingsDto } from './online-ordering.dto';
import { OnlineOrderingService } from './online-ordering.service';

// No login: guests. Prices and availability are decided server-side and every route is rate-limited.
@ApiTags('Online ordering')
@Public()
@Controller('public/online-ordering')
export class OnlineOrderingPublicController {
  constructor(private readonly service: OnlineOrderingService) {}

  @Get('orders/:reference')
  @Throttle({ global: { limit: 30, ttl: 60000 } })
  @Header('Cache-Control', 'no-store')
  status(@Param('reference') reference: string) {
    return this.service.getStatus(reference);
  }

  @Get(':slug/menu')
  @Throttle({ global: { limit: 60, ttl: 60000 } })
  @Header('Cache-Control', 'no-store')
  menu(@Param('slug') slug: string) {
    return this.service.getMenu(slug);
  }

  @Post(':slug/checkout')
  @Throttle({ global: { limit: 10, ttl: 60000 } })
  checkout(@Param('slug') slug: string, @Body() dto: CheckoutDto) {
    return this.service.checkout(slug, dto);
  }
}

@ApiTags('Online ordering')
@ApiBearerAuth()
@Roles(Role.SUPER_ADMIN, Role.ADMIN)
@Controller('online-ordering')
export class OnlineOrderingController {
  constructor(private readonly service: OnlineOrderingService) {}

  @Get('settings')
  getSettings(@CurrentUser('organizationId') organizationId: string) {
    return this.service.getSettings(organizationId);
  }

  @Put('settings')
  updateSettings(
    @CurrentUser('organizationId') organizationId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateOnlineOrderingSettingsDto,
  ) {
    return this.service.updateSettings(organizationId, userId, dto);
  }
}

@ApiTags('Online ordering')
@ApiBearerAuth()
@Controller('online-ordering/orders')
export class OnlineOrderDeskController {
  constructor(private readonly desk: OnlineOrderDeskService) {}

  @Get()
  @Can('ONLINE_ORDERS_HANDLE')
  list(@CurrentUser('organizationId') organizationId: string) {
    return this.desk.list(organizationId);
  }

  @Get('summary')
  @Can('ONLINE_ORDERS_HANDLE')
  summary(@CurrentUser('organizationId') organizationId: string) {
    return this.desk.summary(organizationId);
  }

  @Post(':id/accept')
  @Can('ONLINE_ORDERS_HANDLE')
  accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: CurrentUserData) {
    return this.desk.accept(user.organizationId, id, user.id);
  }

  @Post(':id/ready')
  @Can('ONLINE_ORDERS_HANDLE')
  ready(@Param('id', ParseUUIDPipe) id: string, @CurrentUser('organizationId') organizationId: string) {
    return this.desk.markReady(organizationId, id);
  }

  // Open to whoever handles online orders; the orders service holds back accepted ones.
  @Post(':id/decline')
  @Can('ONLINE_ORDERS_HANDLE')
  decline(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DeclineOnlineOrderDto, @CurrentUser() user: CurrentUserData) {
    return this.desk.decline(user.organizationId, id, user, dto.reason);
  }

  @Post(':id/refunded')
  @Can('ONLINE_ORDERS_REFUND')
  refunded(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: CurrentUserData) {
    return this.desk.markRefunded(user.organizationId, id, user.id);
  }
}
