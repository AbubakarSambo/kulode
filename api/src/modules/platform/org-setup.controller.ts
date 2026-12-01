import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PlatformManagerGuard } from '../../common/guards/platform-manager.guard';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { CurrentUser, CurrentUserData } from '../../common/decorators/current-user.decorator';
import { Role, Roles } from '../../common/decorators/roles.decorator';
import { OrgSetupService } from './org-setup.service';
import { AddPlatformManagerDto, CreateOrgSetupDto, SetupOwnerDto } from './dto/org-setup.dto';

const actorOf = (user: CurrentUserData) => ({ id: user.id, email: user.email, isPlatformAdmin: user.isPlatformAdmin });

@ApiTags('Business setups')
@ApiBearerAuth()
@Controller('org-setups')
@UseGuards(PlatformManagerGuard)
export class OrgSetupController {
  constructor(private readonly setups: OrgSetupService) {}

  @Get()
  @ApiOperation({ summary: 'Businesses being set up (own for a manager, all for a platform admin)' })
  list(@CurrentUser() user: CurrentUserData) {
    return this.setups.list(actorOf(user));
  }

  @Post()
  @ApiOperation({ summary: 'Create a business for an owner; nothing is emailed yet' })
  create(@CurrentUser() user: CurrentUserData, @Body() dto: CreateOrgSetupDto) {
    return this.setups.create(actorOf(user), dto);
  }

  @Patch(':id/owner')
  @ApiOperation({ summary: 'Correct the owner before they are invited' })
  updateOwner(@CurrentUser() user: CurrentUserData, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetupOwnerDto) {
    return this.setups.updateOwner(actorOf(user), id, dto);
  }

  @Post(':id/invite')
  @ApiOperation({ summary: 'Clear test activity, start the trial and invite the owner' })
  invite(@CurrentUser() user: CurrentUserData, @Param('id', ParseUUIDPipe) id: string) {
    return this.setups.invite(actorOf(user), id);
  }

  @Post(':id/resend-invite')
  resendInvite(@CurrentUser() user: CurrentUserData, @Param('id', ParseUUIDPipe) id: string) {
    return this.setups.resendInvite(actorOf(user), id);
  }
}

@ApiTags('Business setups')
@ApiBearerAuth()
@Controller('setup-access')
export class SetupAccessController {
  constructor(private readonly setups: OrgSetupService) {}

  @Get()
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: "The platform manager who still has access to the caller's business, if any" })
  async current(@CurrentUser('organizationId') organizationId: string) {
    return { access: await this.setups.currentAccess(organizationId) };
  }

  @Delete()
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: "Remove the platform manager's access" })
  remove(@CurrentUser() user: CurrentUserData) {
    return this.setups.removeAccess(user.organizationId, user);
  }
}

@ApiTags('Platform')
@ApiBearerAuth()
@Controller('platform/managers')
@UseGuards(PlatformAdminGuard)
export class PlatformManagersController {
  constructor(private readonly setups: OrgSetupService) {}

  @Get()
  list() {
    return this.setups.listManagers();
  }

  @Post()
  add(@Body() dto: AddPlatformManagerDto) {
    return this.setups.addManager(dto.email);
  }

  @Delete(':userId')
  remove(@Param('userId', ParseUUIDPipe) userId: string, @CurrentUser() user: CurrentUserData) {
    return this.setups.removeManager(userId, actorOf(user));
  }
}
