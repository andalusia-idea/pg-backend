import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { DASHBOARD_ROLES } from '../../auth/auth.constant';
import { CheckPolicies, Roles } from '../../auth/decorator';
import { ConfigCommonService } from './config-common.service';
import { CommonDto } from './dto/common.dto';
import { FilterCommonDto } from './dto/filter-common.dto';

@ApiTags('Common')
@ApiBearerAuth()
@Controller('common')
export class ConfigCommonController {
  constructor(private readonly configCommonService: ConfigCommonService) {}

  /** Reference lists every dashboard screen uses; no per-caller data. */
  @Get('div')
  @Roles(...DASHBOARD_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Dropdown options for a given div' })
  @ApiOkResponse({ type: CommonDto, isArray: true })
  findManyByDiv(@Query() filter: FilterCommonDto): Promise<CommonDto[]> {
    return this.configCommonService.findManyByDiv(filter);
  }
}
