import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  DASHBOARD_ROLES,
  TRANSACTION_OPERATOR_ROLES,
  WITHDRAW_REQUESTER_ROLES,
} from '../../auth/auth.constant';
import { CheckPolicies, CurrentAuthInfo, Roles } from '../../auth/decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { CallerScopeService } from '../../auth/scope';
import { Page, Pagination } from '../../shared/pagination';
import type { Pageable } from '../../shared/pagination';
import { ResponseDto, ResponseStatus } from '../../shared/response.dto';
import { FilterTransactionDto } from '../transaction-shared';
import { CreateWithdrawalDto } from './dto/create-withdrawal.dto';
import {
  ApproveWithdrawalDto,
  StatusWithdrawalDto,
} from './dto/status-withdrawal.dto';
import { WithdrawTransactionDto } from './dto/withdraw-transaction.dto';
import { WithdrawService } from './withdraw.service';

@ApiTags('Transactions')
@ApiBearerAuth()
@Controller('transactions/withdraw')
export class WithdrawController {
  constructor(
    private readonly withdrawService: WithdrawService,
    private readonly callerScope: CallerScopeService,
  ) {}

  /** A MERCHANT only ever gets its own rows; an AGENT its merchants' and its own. */
  @Get()
  @Roles(...DASHBOARD_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Withdrawals (defaults to last 7 days)' })
  @ApiOkResponse({ type: WithdrawTransactionDto, isArray: true })
  async findAll(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Pagination() pageable: Pageable,
    @Query() filter: FilterTransactionDto,
  ): Promise<Page<WithdrawTransactionDto>> {
    const holderIds = await this.callerScope.withdrawHolderIdsForList(
      authInfo,
      filter.merchantId,
    );
    return this.withdrawService.findAll(pageable, filter, holderIds);
  }

  /**
   * A merchant or an agent withdraws from its own available balance. Writes a
   * PENDING withdrawal and reserves the amount plus fees; an admin then pays
   * it out and approves it, or rejects it.
   */
  @Post()
  @Roles(...WITHDRAW_REQUESTER_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Withdraw from the caller available balance' })
  @ApiBody({ type: CreateWithdrawalDto })
  @ApiCreatedResponse({ type: WithdrawTransactionDto })
  async create(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Body() dto: CreateWithdrawalDto,
  ): Promise<ResponseDto<WithdrawTransactionDto>> {
    const data = await this.withdrawService.create(authInfo, dto);
    return new ResponseDto({ status: ResponseStatus.CREATED, data });
  }

  /**
   * Approve a PENDING withdrawal. `MANUAL` records that the admin paid it and
   * settles the reservation; `API` is refused until provider payouts are
   * built (B7).
   */
  @Post('approve')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Approve a pending withdrawal (MANUAL only)' })
  @ApiBody({ type: ApproveWithdrawalDto })
  async approve(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Body() dto: ApproveWithdrawalDto,
  ): Promise<ResponseDto<null>> {
    await this.withdrawService.approve(authInfo, dto);
    return new ResponseDto({ status: ResponseStatus.UPDATED });
  }

  /** Reject a PENDING withdrawal and return its reservation. */
  @Post('reject')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Reject a pending withdrawal' })
  @ApiBody({ type: StatusWithdrawalDto })
  async reject(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Body() dto: StatusWithdrawalDto,
  ): Promise<ResponseDto<null>> {
    await this.withdrawService.reject(authInfo, dto);
    return new ResponseDto({ status: ResponseStatus.UPDATED });
  }
}
