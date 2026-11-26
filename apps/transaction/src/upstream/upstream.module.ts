import { Module } from '@nestjs/common';
import { MotionPayModule } from './motionpay';
import { JatelindoModule } from './jatelindo';
import { SbiModule } from './sbi';

@Module({
  imports: [MotionPayModule, JatelindoModule, SbiModule],
  exports: [MotionPayModule, JatelindoModule, SbiModule],
})
export class UpstreamModule {}
