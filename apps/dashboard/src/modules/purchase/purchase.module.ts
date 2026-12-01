import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { MerchantNotificationService } from '../transaction-shared';
import { PurchaseController } from './purchase.controller';
import { PurchaseService } from './purchase.service';

@Module({
  // HttpModule for notify-merchant, which POSTs to the merchant's webhook URL.
  imports: [HttpModule],
  controllers: [PurchaseController],
  providers: [PurchaseService, MerchantNotificationService],
  exports: [PurchaseService],
})
export class PurchaseModule {}
