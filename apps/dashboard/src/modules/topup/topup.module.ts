import { Module } from '@nestjs/common';
import { TransactionFeeService } from '../transaction-shared';
import { TopupController } from './topup.controller';
import { TopupService } from './topup.service';

@Module({
  controllers: [TopupController],
  providers: [TopupService, TransactionFeeService],
  exports: [TopupService],
})
export class TopupModule {}
