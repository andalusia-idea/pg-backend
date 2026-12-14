import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { SbiAuthService } from './sbi.auth.service';
import { SbiCallbackService } from './sbi.callback.service';
import { SbiManualController } from './sbi.manual.controller';
import { SbiOtherService } from './sbi.other.service';
import { SbiService } from './sbi.service';

@Module({
  imports: [HttpModule],
  controllers: [SbiManualController],
  providers: [SbiAuthService, SbiService, SbiOtherService, SbiCallbackService],
  exports: [SbiAuthService, SbiService, SbiOtherService, SbiCallbackService],
})
export class SbiModule {}
