import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { Can, CurrentUser, CurrentUserData } from '../../common';
import { WrappedSendService } from './wrapped.send.service';
import { WrappedAnalyticsService } from './wrapped.analytics.service';
import { WrappedService } from './wrapped.service';

class YearQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2020)
  @Max(2100)
  year?: number;
}

class UpdateWrappedSettingsDto {
  @IsBoolean()
  enabled!: boolean;
}

class SendTestDto extends YearQueryDto {
  @IsString()
  @MaxLength(25)
  @Matches(/^[\d\s+\-().]+$/, { message: 'Enter a phone number' })
  phone!: string;
}

class RevokeDto extends YearQueryDto {
  @IsOptional()
  @IsBoolean()
  revoked?: boolean;
}

// Owner side of "Year in review". The links contain customers' phone numbers and decide what the
// public sees, so it is admin-only, the same people who run the loyalty programme.
@ApiTags('Year in review')
@ApiBearerAuth()
@Controller('wrapped')
export class WrappedController {
  constructor(
    private readonly wrapped: WrappedService,
    private readonly send: WrappedSendService,
    private readonly analytics: WrappedAnalyticsService,
  ) {}

  @Get('settings')
  @ApiOperation({ summary: 'Whether Year in review is on, and how many diners have a link' })
  @Can('LOYALTY_CONFIGURE')
  settings(@CurrentUser('organizationId') organizationId: string, @Query() query: YearQueryDto) {
    return this.wrapped.getSettings(organizationId, query.year);
  }

  @Put('settings')
  @ApiOperation({ summary: 'Switch Year in review on or off for this restaurant' })
  @Can('LOYALTY_CONFIGURE')
  updateSettings(@CurrentUser('organizationId') organizationId: string, @Body() dto: UpdateWrappedSettingsDto) {
    return this.wrapped.setEnabled(organizationId, dto.enabled);
  }

  @Post('generate')
  @ApiOperation({ summary: 'Build (or rebuild) the year in review for every regular' })
  @Can('LOYALTY_CONFIGURE')
  generate(@CurrentUser('organizationId') organizationId: string, @Body() dto: YearQueryDto) {
    return this.wrapped.generate(organizationId, dto.year);
  }

  @Get('links')
  @ApiOperation({ summary: 'Each diner\'s name, phone and link, most visits first' })
  @Can('LOYALTY_CONFIGURE')
  links(@CurrentUser('organizationId') organizationId: string, @Query() query: YearQueryDto) {
    return this.wrapped.listLinks(organizationId, query.year);
  }

  @Post('customers/:customerId/revoke')
  @ApiOperation({ summary: 'Switch one diner\'s link off (or back on with revoked: false)' })
  @Can('LOYALTY_CONFIGURE')
  revoke(
    @CurrentUser('organizationId') organizationId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() dto: RevokeDto,
  ) {
    return this.wrapped.revoke(organizationId, customerId, dto.year, dto.revoked ?? true);
  }

  @Get('send/preview')
  @ApiOperation({ summary: 'How many diners "Send to all" would reach now, and why the rest would not get one' })
  @Can('LOYALTY_CONFIGURE')
  sendPreview(@CurrentUser('organizationId') organizationId: string, @Query() query: YearQueryDto) {
    return this.send.preview(organizationId, query.year);
  }

  @Post('send/all')
  @ApiOperation({ summary: 'Queue the link on WhatsApp to every diner who is ready (number on file and agreed to messages)' })
  @Can('LOYALTY_CONFIGURE')
  @Throttle({ global: { limit: 5, ttl: 60000 } })
  sendAll(@CurrentUser('organizationId') organizationId: string, @Body() dto: YearQueryDto) {
    return this.send.queueAll(organizationId, dto.year);
  }

  @Post('customers/:customerId/send')
  @ApiOperation({ summary: 'Send one diner their link on WhatsApp now (also to send again)' })
  @Can('LOYALTY_CONFIGURE')
  @Throttle({ global: { limit: 20, ttl: 60000 } })
  sendOne(
    @CurrentUser('organizationId') organizationId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() dto: YearQueryDto,
  ) {
    return this.send.sendOne(organizationId, customerId, dto.year);
  }

  @Post('customers/:customerId/send-test')
  @ApiOperation({ summary: 'Send a diner\'s link to your own number to see what they would get' })
  @Can('LOYALTY_CONFIGURE')
  @Throttle({ global: { limit: 10, ttl: 60000 } })
  sendTest(
    @CurrentUser() user: CurrentUserData,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() dto: SendTestDto,
  ) {
    return this.send.sendTest(user.organizationId, user.id, customerId, dto.phone, dto.year);
  }

  @Get('analytics')
  @ApiOperation({ summary: 'How the restaurant\'s regulars are using their review: opened, finished, shared, where they leave' })
  @Can('LOYALTY_CONFIGURE')
  funnel(@CurrentUser('organizationId') organizationId: string, @Query() query: YearQueryDto) {
    return this.analytics.funnel(organizationId, query.year);
  }
}
