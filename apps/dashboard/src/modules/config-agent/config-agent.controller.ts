import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AGENT_READ_ROLES } from '../../auth/auth.constant';
import { CheckPolicies, CurrentAuthInfo, Roles } from '../../auth/decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { CallerScopeService } from '../../auth/scope';
import { MerchantDto } from '../merchant-detail/dto/merchant.dto';
import { ConfigAgentService } from './config-agent.service';

@ApiTags('Agent')
@ApiBearerAuth()
@Controller('agent')
export class ConfigAgentController {
  constructor(
    private readonly configAgentService: ConfigAgentService,
    private readonly callerScope: CallerScopeService,
  ) {}

  /** An AGENT may only ask for its own merchants. */
  @Get(':agentId/merchants')
  @Roles(...AGENT_READ_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Merchants this agent holds a share in' })
  @ApiOkResponse({ type: MerchantDto, isArray: true })
  findMerchantsByAgentId(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Param('agentId', ParseIntPipe) agentId: number,
  ): Promise<MerchantDto[]> {
    this.callerScope.assertCanReadAgent(authInfo, agentId);
    return this.configAgentService.findMerchantsByAgentId(agentId);
  }
}
