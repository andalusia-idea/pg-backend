import { Module } from '@nestjs/common';
import { TransactionFeeService } from '../transaction-shared';
import { WithdrawController } from './withdraw.controller';
import { WithdrawService } from './withdraw.service';

@Module({
  controllers: [WithdrawController],
  providers: [WithdrawService, TransactionFeeService],
  exports: [WithdrawService],
})
export class WithdrawModule {}
