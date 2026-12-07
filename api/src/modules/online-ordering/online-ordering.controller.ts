import { Body, Controller, Get, Header, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Public, Role, Roles } from '../../common';
import { CheckoutDto, UpdateOnlineOrderingSettingsDto } from './online-ordering.dto';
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
