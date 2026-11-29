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
  TOPUP_REQUESTER_ROLES,
  TRANSACTION_OPERATOR_ROLES,
} from '../../auth/auth.constant';
import { CheckPolicies, CurrentAuthInfo, Roles } from '../../auth/decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { CallerScopeService } from '../../auth/scope';
import { Page, Pagination } from '../../shared/pagination';
import type { Pageable } from '../../shared/pagination';
import { ResponseDto, ResponseStatus } from '../../shared/response.dto';
import { FilterTransactionDto } from '../transaction-shared';
import { CreateTopupDto } from './dto/create-topup.dto';
import { StatusTopupDto } from './dto/status-topup.dto';
import { TopupTransactionDto } from './dto/topup-transaction.dto';
import { TopupService } from './topup.service';

@ApiTags('Transactions')
@ApiBearerAuth()
@Controller('transactions/topup')
export class TopupController {
  constructor(
    private readonly topupService: TopupService,
    private readonly callerScope: CallerScopeService,
  ) {}

  /** A MERCHANT only ever gets its own rows, an AGENT its merchants'. */
  @Get()
  @Roles(...DASHBOARD_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Top-up transactions (defaults to last 7 days)' })
  @ApiOkResponse({ type: TopupTransactionDto, isArray: true })
  async findAll(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Pagination() pageable: Pageable,
    @Query() filter: FilterTransactionDto,
  ): Promise<Page<TopupTransactionDto>> {
    const merchantIds = await this.callerScope.merchantIdsForList(
      authInfo,
      filter.merchantId,
    );
    return this.topupService.findAll(pageable, filter, merchantIds);
  }

  /**
   * A merchant asks for its own balance to be topped up. Writes a PENDING
   * top-up and its fee rows; no money moves until an admin approves it.
   */
  @Post()
  @Roles(...TOPUP_REQUESTER_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Request a top-up of the caller merchant balance' })
  @ApiBody({ type: CreateTopupDto })
  @ApiCreatedResponse({ type: TopupTransactionDto })
  async create(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Body() dto: CreateTopupDto,
  ): Promise<ResponseDto<TopupTransactionDto>> {
    const data = await this.topupService.create(authInfo, dto);
    return new ResponseDto({ status: ResponseStatus.CREATED, data });
  }

  /** Approve a PENDING top-up and credit the merchant's available balance. */
  @Post('approve')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Approve a pending top-up' })
  @ApiBody({ type: StatusTopupDto })
  async approve(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Body() dto: StatusTopupDto,
  ): Promise<ResponseDto<null>> {
    await this.topupService.approve(authInfo, dto);
    return new ResponseDto({ status: ResponseStatus.UPDATED });
  }

  /** Reject a PENDING top-up. No money moves. */
  @Post('reject')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Reject a pending top-up' })
  @ApiBody({ type: StatusTopupDto })
  async reject(@Body() dto: StatusTopupDto): Promise<ResponseDto<null>> {
    await this.topupService.reject(dto);
    return new ResponseDto({ status: ResponseStatus.UPDATED });
  }
}
