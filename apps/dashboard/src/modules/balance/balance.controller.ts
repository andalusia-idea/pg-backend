import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  AGENT_READ_ROLES,
  BALANCE_AGGREGATE_ROLES,
  DASHBOARD_ROLES,
} from '../../auth/auth.constant';
import { CheckPolicies, CurrentAuthInfo, Roles } from '../../auth/decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { CallerScopeService } from '../../auth/scope';
import { BalanceService } from './balance.service';
import {
  BalanceAgentDto,
  BalanceDto,
  BalanceMerchantDto,
} from './dto/balance.dto';

/**
 * Legacy declared this `@Controller('Balance')` with a capital B and relied on
 * Express's case-insensitive routing to match the frontend's lowercase calls.
 * Lowercase here so the route and the caller agree literally.
 */
@ApiTags('Balance')
@ApiBearerAuth()
@Controller('balance')
export class BalanceController {
  constructor(
    private readonly balanceService: BalanceService,
    private readonly callerScope: CallerScopeService,
  ) {}

  // Static segments must precede `:id` routes so Express does not treat
  // "aggregate" as an id.

  /** The house's own money - its profit - so admins only. */
  @Get('aggregate/internal')
  @Roles(...BALANCE_AGGREGATE_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Internal (house) balance' })
  @ApiOkResponse({ type: BalanceDto })
  aggregateInternal(): Promise<BalanceDto> {
    return this.balanceService.aggregateBalanceInternal();
  }

  @Get('aggregate/merchant')
  @Roles(...BALANCE_AGGREGATE_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Total balance across all merchants' })
  @ApiOkResponse({ type: BalanceDto })
  aggregateMerchant(): Promise<BalanceDto> {
    return this.balanceService.aggregateBalanceMerchant();
  }

  @Get('aggregate/agent')
  @Roles(...BALANCE_AGGREGATE_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Total balance across all agents' })
  @ApiOkResponse({ type: BalanceDto })
  aggregateAgent(): Promise<BalanceDto> {
    return this.balanceService.aggregateBalanceAgent();
  }

  /** A MERCHANT may read its own, an AGENT the merchants it holds a share in. */
  @Get('merchant/:merchantId')
  @Roles(...DASHBOARD_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Balance for one merchant' })
  @ApiOkResponse({ type: BalanceMerchantDto })
  async merchantBalance(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Param('merchantId', ParseIntPipe) merchantId: number,
  ): Promise<BalanceMerchantDto> {
    await this.callerScope.assertCanReadMerchant(authInfo, merchantId);
    return this.balanceService.checkBalanceMerchant(merchantId);
  }

  /** An AGENT may only read its own. */
  @Get('agent/:agentId')
  @Roles(...AGENT_READ_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Balance for one agent' })
  @ApiOkResponse({ type: BalanceAgentDto })
  agentBalance(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Param('agentId', ParseIntPipe) agentId: number,
  ): Promise<BalanceAgentDto> {
    this.callerScope.assertCanReadAgent(authInfo, agentId);
    return this.balanceService.checkBalanceAgent(agentId);
  }
}
