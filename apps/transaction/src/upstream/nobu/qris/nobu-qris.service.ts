import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class NobuQrisService {
  private readonly logger = new Logger(NobuQrisService.name);

  constructor() {}
}
