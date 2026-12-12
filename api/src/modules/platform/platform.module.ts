import { Module } from '@nestjs/common';
import { PlatformService } from './platform.service';
import { PlatformController } from './platform.controller';
import { VersionController } from './version.controller';
import { OrgGoLiveService } from './org-go-live.service';
import { WarRoomService } from './war-room.service';
import { AdminActivityService } from './admin-activity.service';
import { OrgSetupService } from './org-setup.service';
import { OrgSetupController, SetupAccessController, PlatformManagersController } from './org-setup.controller';
import { AuthModule } from '../auth/auth.module';
import { SubscriptionModule } from '../subscription/subscription.module';

@Module({
  imports: [SubscriptionModule, AuthModule],
  controllers: [PlatformController, VersionController, OrgSetupController, SetupAccessController, PlatformManagersController],
  providers: [PlatformService, OrgGoLiveService, OrgSetupService, WarRoomService, AdminActivityService],
  exports: [PlatformService],
})
export class PlatformModule {}
