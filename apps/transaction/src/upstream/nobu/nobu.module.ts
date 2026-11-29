import { Module } from '@nestjs/common';
import {
  NobuQrisManualController,
  NobuQrisAuthService,
  NobuQrisService,
} from './qris';
import { NobuSignatureService } from './helper';

@Module({
  controllers: [NobuQrisManualController],
  providers: [NobuQrisAuthService, NobuSignatureService, NobuQrisService],
  exports: [NobuQrisAuthService, NobuSignatureService, NobuQrisService],
})
export class NobuModule {}
