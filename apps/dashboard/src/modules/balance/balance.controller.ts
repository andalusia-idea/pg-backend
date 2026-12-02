import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  AGENT_READ_ROLES,
  BALANCE_ADJUSTMENT_ROLES,
  BALANCE_AGGREGATE_ROLES,
  DASHBOARD_ROLES,
} from '../../auth/auth.constant';
import { CheckPolicies, CurrentAuthInfo, Roles } from '../../auth/decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { CallerScopeService } from '../../auth/scope';
import { Page, Pagination } from '../../shared/pagination';
import type { Pageable } from '../../shared/pagination';
import { ResponseDto, ResponseStatus } from '../../shared/response.dto';
import { BalanceAdjustmentService } from './balance-adjustment.service';
import { BalanceService } from './balance.service';
import {
  BalanceAdjustmentDto,
  BalanceAdjustmentResultDto,
  CreateBalanceAdjustmentDto,
  FilterBalanceAdjustmentDto,
} from './dto/balance-adjustment.dto';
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
    private readonly adjustments: BalanceAdjustmentService,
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

  /**
   * Correct one holder's balance by hand (B12). Each leg moves one bucket one
   * way, and every leg commits together or none does. A reason is mandatory.
   *
   * 422 when a debit would take a bucket below zero, 409 when the same
   * adjustment was saved for this holder in the last minute, 404 for an
   * unknown merchant or agent.
   */
  @Post('adjustment')
  @Roles(...BALANCE_ADJUSTMENT_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Correct a holder balance by hand' })
  @ApiBody({ type: CreateBalanceAdjustmentDto })
  @ApiCreatedResponse({ type: BalanceAdjustmentResultDto })
  async createAdjustment(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Body() dto: CreateBalanceAdjustmentDto,
  ): Promise<ResponseDto<BalanceAdjustmentResultDto>> {
    const data = await this.adjustments.create(authInfo, dto);
    return new ResponseDto({ status: ResponseStatus.CREATED, data });
  }

  /** Every manual adjustment, newest first, for one holder or for all. */
  @Get('adjustment')
  @Roles(...BALANCE_ADJUSTMENT_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Manual balance adjustment history' })
  @ApiOkResponse({ type: BalanceAdjustmentDto, isArray: true })
  findAdjustments(
    @Pagination() pageable: Pageable,
    @Query() filter: FilterBalanceAdjustmentDto,
  ): Promise<Page<BalanceAdjustmentDto>> {
    return this.adjustments.findAll(pageable, filter);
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
