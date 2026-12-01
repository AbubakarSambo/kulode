import { Controller, ForbiddenException, Get, Query } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { GroupDashboardService } from './group-dashboard.service';
import { ReportFilterDto } from '../reports/dto';
import { CurrentUser, CurrentUserData } from '../../common';

@ApiTags('Group Dashboard')
@ApiBearerAuth()
@Controller('group-dashboard')
export class GroupDashboardController {
  constructor(private readonly groupDashboardService: GroupDashboardService) {}

  // No role decorator on purpose: the role that counts is the one held in each business, which the
  // service checks, not the one in whichever business the session is currently switched into.
  @Get('summary')
  @ApiOperation({ summary: "Sales summary across all of the signed-in user's businesses" })
  async getSummary(@CurrentUser() user: CurrentUserData, @Query() filter: ReportFilterDto) {
    // A "View as" session is pinned to one org; the user id on it is not that org's owner.
    if (user.impersonationSessionId) {
      throw new ForbiddenException('All businesses is not available while viewing as another business');
    }
    return this.groupDashboardService.getSummary(user.id, filter);
  }
}
