import { Module } from '@nestjs/common';
import { MotionPayModule } from './motionpay';
import { JatelindoModule } from './jatelindo';
import { SbiModule } from './sbi';
import { NobuModule } from './nobu/nobu.module';

@Module({
  imports: [MotionPayModule, JatelindoModule, SbiModule, NobuModule],
  exports: [MotionPayModule, JatelindoModule, SbiModule, NobuModule],
})
export class UpstreamModule {}
