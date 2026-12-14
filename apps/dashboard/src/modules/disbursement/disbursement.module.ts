import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { MerchantNotificationService } from '../transaction-shared';
import { DisbursementController } from './disbursement.controller';
import { DisbursementService } from './disbursement.service';

@Module({
  // HttpModule for notify-merchant, which POSTs to the merchant's webhook URL.
  imports: [HttpModule],
  controllers: [DisbursementController],
  providers: [DisbursementService, MerchantNotificationService],
  exports: [DisbursementService],
})
export class DisbursementModule {}
