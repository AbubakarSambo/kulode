import { Module } from '@nestjs/common';
import { CustomersService } from './customers.service';
import { CustomersController } from './customers.controller';
import { PhoneCaptureService } from './phone-capture.service';
import { CustomerOptOutService } from './customer-opt-out.service';
import { WhatsappModule } from '../whatsapp/whatsapp.module';

@Module({
  imports: [WhatsappModule],
  controllers: [CustomersController],
  providers: [CustomersService, PhoneCaptureService, CustomerOptOutService],
  exports: [CustomersService, PhoneCaptureService],
})
export class CustomersModule {}
