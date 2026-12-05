import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { Can, CurrentUser, CurrentUserData } from '../../common';
import { YearReviewService } from './year-review.service';

class YearQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2020)
  @Max(2100)
  year?: number;
}

// The owner's own year in review. It includes sales and the team's order counts, so it is for admins only.
@ApiTags('Year in review')
@ApiBearerAuth()
@Controller('year-in-review')
export class YearReviewController {
  constructor(private readonly service: YearReviewService) {}

  @Get()
  @ApiOperation({ summary: "The restaurant's own year in review (sales, best month, top dishes, customers, team)" })
  @Can('YEAR_IN_REVIEW_VIEW')
  get(@CurrentUser() user: CurrentUserData, @Query() query: YearQueryDto) {
    return this.service.get(user.organizationId, query.year);
  }
}
