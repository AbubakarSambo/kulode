import { Module } from '@nestjs/common';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { WrappedAnalyticsService } from './wrapped.analytics.service';
import { WrappedPlatformController } from './wrapped-platform.controller';
import { WrappedController } from './wrapped.controller';
import { WrappedPublicController } from './wrapped-public.controller';
import { WrappedSender } from './wrapped.sender';
import { WrappedSendService } from './wrapped.send.service';
import { WrappedService } from './wrapped.service';

@Module({
  imports: [WhatsappModule],
  controllers: [WrappedController, WrappedPublicController, WrappedPlatformController],
  providers: [WrappedService, WrappedSendService, WrappedSender, WrappedAnalyticsService],
  exports: [WrappedService],
})
export class WrappedModule {}
