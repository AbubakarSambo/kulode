import { Module } from '@nestjs/common';
import { MoniepointService } from './moniepoint.service';
import { MoniepointController } from './moniepoint.controller';
import { MissedNotificationsService } from './missed-notifications.service';
import { InventoryModule } from '../inventory/inventory.module';
import { WalletModule } from '../wallet/wallet.module';

@Module({
  imports: [InventoryModule, WalletModule],
  controllers: [MoniepointController],
  providers: [MoniepointService, MissedNotificationsService],
  exports: [MoniepointService],
})
export class MoniepointModule {}
