import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SupportHandoverService } from './support-handover.service';

@Injectable()
export class SupportHandoverCron {
  constructor(private handover: SupportHandoverService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async sendDue(): Promise<void> {
    await this.handover.sendDue();
  }
}
