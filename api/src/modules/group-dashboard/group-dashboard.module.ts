import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { OrdersModule } from '../orders';
import { GroupDashboardController } from './group-dashboard.controller';
import { GroupDashboardService } from './group-dashboard.service';

@Module({
  imports: [AuthModule, OrdersModule],
  controllers: [GroupDashboardController],
  providers: [GroupDashboardService],
})
export class GroupDashboardModule {}
