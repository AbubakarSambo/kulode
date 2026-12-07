import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { OnlineOrderingService } from './online-ordering.service';

@Injectable()
export class OnlineOrderingCron {
  private readonly logger = new Logger(OnlineOrderingCron.name);
  private running = false;

  constructor(private readonly service: OnlineOrderingService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const { recovered } = await this.service.sweep();
      if (recovered > 0) this.logger.warn(`Recovered ${recovered} online order payment(s) the webhook had not delivered`);
    } catch (error) {
      this.logger.error(`Online order sweep failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
