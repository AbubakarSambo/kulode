import { Module } from '@nestjs/common';
import { WhatsappService } from './whatsapp.service';
import { WhatsappController } from './whatsapp.controller';
import { WhatsappRepliesController } from './whatsapp-replies.controller';
import { WhatsappRepliesService } from './whatsapp-replies.service';

@Module({
  controllers: [WhatsappController, WhatsappRepliesController],
  providers: [WhatsappService, WhatsappRepliesService],
  exports: [WhatsappService],
})
export class WhatsappModule {}
