import { Controller, Logger } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

@ApiTags('Upstream - Nobu Qris (manual test)')
@Controller('upstream/nobu')
export class NobuQrisManualController {
  private readonly logger = new Logger(NobuQrisManualController.name);

  constructor() {}
}
