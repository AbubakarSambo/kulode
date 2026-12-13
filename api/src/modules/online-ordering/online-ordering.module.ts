import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { PaystackModule } from '../paystack/paystack.module';
import { PrintersModule } from '../printers';
import { WhatsappModule } from '../whatsapp';
import { OnlineOrderDeskService } from './online-order-desk.service';
import { OnlineOrderDeskController, OnlineOrderingController, OnlineOrderingPublicController } from './online-ordering.controller';
import { OnlineOrderingCron } from './online-ordering.cron';
import { OnlineOrderingService } from './online-ordering.service';

@Module({
  imports: [OrdersModule, PaystackModule, PrintersModule, WhatsappModule],
  controllers: [OnlineOrderingPublicController, OnlineOrderingController, OnlineOrderDeskController],
  providers: [OnlineOrderingService, OnlineOrderDeskService, OnlineOrderingCron],
})
export class OnlineOrderingModule {}
