import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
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
   * Not built yet: a 422 `NOT_IMPLEMENTED` (B9). For a payout this is B10's
   * provider status inquiry; see `refreshStatusNotBuilt`.
   *
   * `resend-callback` used to sit beside it and was removed (B9), for the
   * reason given on the purchase controller.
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
}
