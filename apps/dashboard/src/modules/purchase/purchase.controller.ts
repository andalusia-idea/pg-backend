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
import { FilterTransactionDto } from '../transaction-shared';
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
   * STUB - see docs/dashboard-migration.md §2.3, row 42. Wired for the
   * frontend to integrate against; the provider-callback logic is not yet
   * implemented.
   */
  @Post('resend-callback')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({
    summary: "Resend this purchase's provider callback (stub)",
  })
  @ApiBody({ type: PurchaseCallbackActionDto })
  async resendCallback(
    @Body() dto: PurchaseCallbackActionDto,
  ): Promise<ResponseDto<null>> {
    await this.purchaseService.resendCallback(dto);
    return new ResponseDto({ status: ResponseStatus.SUCCESS });
  }

  /** STUB - see docs/dashboard-migration.md §2.3, row 43. */
  @Post('refresh-status')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({
    summary: "Re-poll the provider for this purchase's status (stub)",
  })
  @ApiBody({ type: PurchaseCallbackActionDto })
  async refreshStatus(
    @Body() dto: PurchaseCallbackActionDto,
  ): Promise<ResponseDto<null>> {
    await this.purchaseService.refreshStatus(dto);
    return new ResponseDto({ status: ResponseStatus.SUCCESS });
  }

  /** STUB - see docs/dashboard-migration.md §2.3, row 44. */
  @Post('notify-merchant')
  @Roles(...TRANSACTION_OPERATOR_ROLES)
  @CheckPolicies()
  @ApiOperation({
    summary: "Re-send this purchase's webhook to the merchant (stub)",
  })
  @ApiBody({ type: PurchaseCallbackActionDto })
  async notifyMerchant(
    @Body() dto: PurchaseCallbackActionDto,
  ): Promise<ResponseDto<null>> {
    await this.purchaseService.notifyMerchant(dto);
    return new ResponseDto({ status: ResponseStatus.SUCCESS });
  }
}
