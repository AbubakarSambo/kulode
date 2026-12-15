import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { WrappedAnalyticsService } from './wrapped.analytics.service';

class SummaryQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2020)
  @Max(2100)
  year?: number;
}

@ApiTags('Year in review')
@ApiBearerAuth()
@UseGuards(PlatformAdminGuard)
@Controller('platform/wrapped')
export class WrappedPlatformController {
  constructor(private readonly analytics: WrappedAnalyticsService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Year in review usage across every restaurant that has it on' })
  summary(@Query() query: SummaryQueryDto) {
    return this.analytics.platformSummary(query.year);
  }

  @Get('replies')
  @ApiOperation({ summary: 'Messages diners sent back after their Year in review' })
  replies() {
    return this.analytics.platformReplies();
  }
}
