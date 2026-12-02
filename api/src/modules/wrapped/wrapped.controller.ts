import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { Can, CurrentUser } from '../../common';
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
  constructor(private readonly wrapped: WrappedService) {}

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
}
