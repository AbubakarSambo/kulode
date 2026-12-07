import { Module } from '@nestjs/common';
import { PaystackModule } from '../paystack/paystack.module';
import { PrintersModule } from '../printers';
import { OnlineOrderingController, OnlineOrderingPublicController } from './online-ordering.controller';
import { OnlineOrderingCron } from './online-ordering.cron';
import { OnlineOrderingService } from './online-ordering.service';

@Module({
  imports: [PaystackModule, PrintersModule],
  controllers: [OnlineOrderingPublicController, OnlineOrderingController],
  providers: [OnlineOrderingService, OnlineOrderingCron],
})
export class OnlineOrderingModule {}
