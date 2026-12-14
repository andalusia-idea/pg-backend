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
} from '../../auth/auth.constant';
import { CheckPolicies, CurrentAuthInfo, Roles } from '../../auth/decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { CallerScopeService } from '../../auth/scope';
import { Page, Pagination } from '../../shared/pagination';
import type { Pageable } from '../../shared/pagination';
import { ResponseDto, ResponseStatus } from '../../shared/response.dto';
import {
  FilterTransactionDto,
  refreshStatusNotBuilt,
} from '../transaction-shared';
import { DisbursementCallbackActionDto } from './dto/disbursement-callback-action.dto';
import { DisbursementService } from './disbursement.service';
import { DisbursementTransactionDto } from './dto/disbursement-transaction.dto';
import {
  ResolveDisbursementDto,
  ResendDisbursementCallbackResultDto,
  ResolveDisbursementResultDto,
  StuckDisbursementQueryDto,
} from './dto/resolve-disbursement.dto';

@ApiTags('Transactions')
@ApiBearerAuth()
@Controller('transactions/disbursement')
export class DisbursementController {
  constructor(
    private readonly disbursementService: DisbursementService,
    private readonly callerScope: CallerScopeService,
  ) {}

  /** A MERCHANT only ever gets its own rows, an AGENT its merchants'. */
  @Get()
  @Roles(...DASHBOARD_ROLES)
  @CheckPolicies()
  @ApiOperation({
    summary: 'Disbursement transactions (defaults to last 7 days)',
  })
  @ApiOkResponse({ type: DisbursementTransactionDto, isArray: true })
  async findAll(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Pagination() pageable: Pageable,
    @Query() filter: FilterTransactionDto,
  ): Promise<Page<DisbursementTransactionDto>> {
    const merchantIds = await this.callerScope.merchantIdsForList(
      authInfo,
      filter.merchantId,
    );
    return this.disbursementService.findAll(pageable, filter, merchantIds);
  }

  /**
   * Re-applies the provider's last logged callback to a payout still PENDING
   * (B9): the status, the reservation consumed or given back, an audit row,
   * then the merchant's notification. 409 unless PENDING; 422 when no
   * callback was logged, it can't be read, or it isn't final.
   */
  @Post('resend-callback')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({
    summary: "Re-apply the provider's last callback to a PENDING payout",
  })
  @ApiBody({ type: DisbursementCallbackActionDto })
  @ApiOkResponse({ type: ResponseDto })
  async resendCallback(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Body() dto: DisbursementCallbackActionDto,
  ): Promise<ResponseDto<ResendDisbursementCallbackResultDto>> {
    const result = await this.disbursementService.resendCallback(authInfo, dto);
    const { status } = result.callback;
    const applied = `Disbursement ${dto.disbursementId} set to ${status} from the provider's callback.`;
    return new ResponseDto({
      status: ResponseStatus.UPDATED,
      message: result.merchantNotification.delivered
        ? `${applied} The merchant was notified.`
        : `${applied} The merchant was not notified: ${result.merchantNotification.detail}`,
      data: result,
    });
  }

  /**
   * Not built yet: a 422 `NOT_IMPLEMENTED` (B9). For a payout this is B10's
   * provider status inquiry; see `refreshStatusNotBuilt`.
   */
  @Post('refresh-status')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({
    summary:
      "Ask the provider for this disbursement's status (not built yet: 422)",
  })
  @ApiBody({ type: DisbursementCallbackActionDto })
  refreshStatus(@Body() dto: DisbursementCallbackActionDto): never {
    void dto;
    throw refreshStatusNotBuilt();
  }

  /**
   * Re-sends a settled payout's notification to the merchant's webhook URL
   * (B9). 409 while the payout is PENDING, 422 when the merchant has no payout
   * URL, 502 when its endpoint refuses or does not answer.
   */
  @Post('notify-merchant')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({
    summary: "Re-send this disbursement's payout notification to the merchant",
  })
  @ApiBody({ type: DisbursementCallbackActionDto })
  @ApiOkResponse({ type: ResponseDto })
  async notifyMerchant(
    @Body() dto: DisbursementCallbackActionDto,
  ): Promise<ResponseDto<null>> {
    await this.disbursementService.notifyMerchant(dto);
    return new ResponseDto({
      status: ResponseStatus.SUCCESS,
      message: 'Merchant notified',
    });
  }

  /**
   * Payouts PENDING for longer than `olderThanHours` (default 24), oldest
   * first, with no date window (B10). The ones to check with the provider
   * and resolve.
   */
  @Get('stuck')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Disbursements PENDING longer than N hours' })
  @ApiOkResponse({ type: DisbursementTransactionDto, isArray: true })
  findStuck(
    @Pagination() pageable: Pageable,
    @Query() query: StuckDisbursementQueryDto,
  ): Promise<Page<DisbursementTransactionDto>> {
    return this.disbursementService.findStuck(pageable, query);
  }

  /**
   * Resolve a PENDING payout by hand, as SUCCESS or FAILED, with a mandatory
   * reason (B10). Moves the reservation as a provider callback would, then
   * notifies the merchant. 409 when the payout is no longer PENDING or holds
   * no reservation, 404 when it does not exist.
   */
  @Post('resolve')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({
    summary: 'Resolve a PENDING disbursement as SUCCESS or FAILED',
  })
  @ApiBody({ type: ResolveDisbursementDto })
  @ApiCreatedResponse({ type: ResolveDisbursementResultDto })
  async resolve(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Body() dto: ResolveDisbursementDto,
  ): Promise<ResponseDto<ResolveDisbursementResultDto>> {
    const data = await this.disbursementService.resolve(authInfo, dto);
    const resolved = `Disbursement ${dto.disbursementId} resolved as ${dto.status}.`;
    const notified = data.merchantNotification.delivered
      ? ' The merchant was notified.'
      : ` The merchant was not notified: ${data.merchantNotification.detail}`;

    return new ResponseDto({
      status: ResponseStatus.UPDATED,
      message: resolved + notified,
      data,
    });
  }
}
