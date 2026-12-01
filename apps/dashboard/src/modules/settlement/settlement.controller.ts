import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { TRANSACTION_OPERATOR_ROLES } from '../../auth/auth.constant';
import { CheckPolicies, Roles } from '../../auth/decorator';
import { Page, Pagination } from '../../shared/pagination';
import type { Pageable } from '../../shared/pagination';
import { PurchaseTransactionDto } from '../purchase/dto/purchase-transaction.dto';
import { FilterSettlementDto } from './dto/filter-settlement.dto';
import { SettlementService } from './settlement.service';

/** Every merchant's settled and unsettled money at once, so admins only. */
@ApiTags('Settlement')
@ApiBearerAuth()
@Roles(...TRANSACTION_OPERATOR_ROLES)
@Controller('settlement')
export class SettlementController {
  constructor(private readonly settlementService: SettlementService) {}

  @Get('settled')
  @CheckPolicies()
  @ApiOperation({ summary: 'Settled purchases' })
  @ApiOkResponse({ type: PurchaseTransactionDto, isArray: true })
  findAllSettled(
    @Pagination() pageable: Pageable,
    @Query() filter: FilterSettlementDto,
  ): Promise<Page<PurchaseTransactionDto>> {
    return this.settlementService.findAllSettled(pageable, filter);
  }

  @Get('unsettled')
  @CheckPolicies()
  @ApiOperation({ summary: 'Successful purchases awaiting settlement' })
  @ApiOkResponse({ type: PurchaseTransactionDto, isArray: true })
  findAllUnsettled(
    @Pagination() pageable: Pageable,
    @Query() filter: FilterSettlementDto,
  ): Promise<Page<PurchaseTransactionDto>> {
    return this.settlementService.findAllUnsettled(pageable, filter);
  }

  // `POST settlement/settle` was removed (B8, 2026-12-01). It was a stub, and
  // the decision was not to build it: `apps/settlement` settles automatically,
  // at each boundary of the merchant's policy, claiming every ripe purchase
  // and posting PENDING to AVAILABLE in the same transaction. It settles per
  // merchant and cutoff, never by chosen rows, and stamping `settlementAt` by
  // hand would mark purchases settled with no money moving. A purchase that
  // stays in the unsettled list needs its cause fixed (no fee breakdown, no
  // policy or window in force), not another run.
}
