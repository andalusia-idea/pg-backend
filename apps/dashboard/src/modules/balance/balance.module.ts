import { Module } from '@nestjs/common';
import { BalanceAdjustmentService } from './balance-adjustment.service';
import { BalanceController } from './balance.controller';
import { BalanceService } from './balance.service';

@Module({
  controllers: [BalanceController],
  providers: [BalanceService, BalanceAdjustmentService],
  exports: [BalanceService],
})
export class BalanceModule {}
