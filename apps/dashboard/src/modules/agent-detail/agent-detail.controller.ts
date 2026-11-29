import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  AGENT_ADMIN_ROLES,
  AGENT_READ_ROLES,
  DASHBOARD_ROLES,
} from '../../auth/auth.constant';
import { CheckPolicies, CurrentAuthInfo, Roles } from '../../auth/decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { CallerScopeService } from '../../auth/scope';
import { ResponseDto, ResponseStatus } from '../../shared/response.dto';
import { AgentDetailService } from './agent-detail.service';
import { AgentDto, AgentNameDto } from './dto/agent.dto';
import { UpdateAgentDetailDto } from './dto/update-agent-detail.dto';

@ApiTags('Agent Detail')
@ApiBearerAuth()
@Controller('agent-detail')
export class AgentDetailController {
  constructor(
    private readonly agentDetailService: AgentDetailService,
    private readonly callerScope: CallerScopeService,
  ) {}

  @Get()
  @Roles(...AGENT_ADMIN_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'List agents' })
  @ApiOkResponse({ type: AgentDto, isArray: true })
  findAll(): Promise<AgentDto[]> {
    return this.agentDetailService.findAll();
  }

  /**
   * Route order matters: this must precede `:userId`, otherwise Express matches
   * "dropdown" as a userId and ParseIntPipe rejects it.
   *
   * Legacy marked this @PublicApi(), leaking the agent list to anyone who could
   * reach the host. Removed - the merchant equivalent was never public.
   *
   * Open to every role because the merchant detail and merchant config pages
   * name a merchant's shareholders from it. A MERCHANT or AGENT only gets the
   * agents it can see (`CallerScopeService.agentIdsForDropdown`).
   */
  @Get('dropdown')
  @Roles(...DASHBOARD_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Agent id + name pairs for dropdowns' })
  @ApiOkResponse({ type: AgentNameDto, isArray: true })
  async findAllNames(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
  ): Promise<AgentNameDto[]> {
    const agentIds = await this.callerScope.agentIdsForDropdown(authInfo);
    return this.agentDetailService.findAllNames(agentIds);
  }

  @Get(':userId')
  @Roles(...AGENT_READ_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Agent by userId' })
  @ApiOkResponse({ type: AgentDto })
  findOne(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Param('userId', ParseIntPipe) userId: number,
  ): Promise<AgentDto> {
    this.callerScope.assertCanReadAgent(authInfo, userId);
    return this.agentDetailService.findOneThrow(userId);
  }

  @Patch('update/:userId')
  @Roles(...AGENT_ADMIN_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Update agent by userId' })
  @ApiBody({ type: UpdateAgentDetailDto })
  async update(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: UpdateAgentDetailDto,
  ): Promise<ResponseDto<null>> {
    await this.agentDetailService.update(userId, dto);
    return new ResponseDto({ status: ResponseStatus.UPDATED });
  }
}
