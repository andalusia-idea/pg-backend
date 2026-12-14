import { Controller, Get } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { BASE_FEE_READ_ROLES } from '../../auth/auth.constant';
import { CheckPolicies, Roles } from '../../auth/decorator';
import { ConfigFeeService } from './config-fee.service';
import { BaseFeeDto } from './dto/base-fee.dto';

@ApiTags('Fee')
@ApiBearerAuth()
@Controller('fee')
export class ConfigFeeController {
  constructor(private readonly configFeeService: ConfigFeeService) {}

  /** See `BASE_FEE_READ_ROLES` for why MERCHANT is still on this list. */
  @Get('config')
  @Roles(...BASE_FEE_READ_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'All provider fee configurations' })
  @ApiOkResponse({ type: BaseFeeDto, isArray: true })
  findAllConfig(): Promise<BaseFeeDto[]> {
    return this.configFeeService.findAllConfig();
  }
}
