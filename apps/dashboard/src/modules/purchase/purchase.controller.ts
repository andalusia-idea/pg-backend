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
import { PurchaseCallbackActionDto } from './dto/purchase-callback-action.dto';
import { PurchaseTransactionDto } from './dto/purchase-transaction.dto';
import { PurchaseService } from './purchase.service';

@ApiTags('Transactions')
@ApiBearerAuth()
@Controller('transactions/purchase')
export class PurchaseController {
  constructor(
    private readonly purchaseService: PurchaseService,
    private readonly callerScope: CallerScopeService,
  ) {}

  /** A MERCHANT only ever gets its own rows, an AGENT its merchants'. */
  @Get()
  @Roles(...DASHBOARD_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Purchase transactions (defaults to last 7 days)' })
  @ApiOkResponse({ type: PurchaseTransactionDto, isArray: true })
  async findAll(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Pagination() pageable: Pageable,
    @Query() filter: FilterTransactionDto,
  ): Promise<Page<PurchaseTransactionDto>> {
    const merchantIds = await this.callerScope.merchantIdsForList(
      authInfo,
      filter.merchantId,
    );
    return this.purchaseService.findAll(pageable, filter, merchantIds);
  }

  /**
   * Not built yet: a 422 `NOT_IMPLEMENTED` (B9). It needs the provider status
   * inquiry B10 builds; see `refreshStatusNotBuilt`.
   *
   * `resend-callback` used to sit beside it and was removed (B9): replaying
   * the provider's stored callback could only re-apply a body nobody verified,
   * and a terminal purchase ignores it anyway. Refresh status is the real
   * version of that action.
   */
  @Post('refresh-status')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({
    summary: "Ask the provider for this purchase's status (not built yet: 422)",
  })
  @ApiBody({ type: PurchaseCallbackActionDto })
  refreshStatus(@Body() dto: PurchaseCallbackActionDto): never {
    void dto;
    throw refreshStatusNotBuilt();
  }

  /**
   * Re-sends a paid purchase's payin notification to the merchant's webhook
   * URL (B9). 409 unless the purchase is SUCCESS, 422 when the merchant has no
   * payin URL, 502 when its endpoint refuses or does not answer.
   */
  @Post('notify-merchant')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({
    summary: "Re-send this purchase's payin notification to the merchant",
  })
  @ApiBody({ type: PurchaseCallbackActionDto })
  @ApiOkResponse({ type: ResponseDto })
  async notifyMerchant(
    @Body() dto: PurchaseCallbackActionDto,
  ): Promise<ResponseDto<null>> {
    await this.purchaseService.notifyMerchant(dto);
    return new ResponseDto({
      status: ResponseStatus.SUCCESS,
      message: 'Merchant notified',
    });
  }
}
