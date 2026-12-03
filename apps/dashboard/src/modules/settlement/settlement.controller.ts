import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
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
import {
  FilterSettlementRunDto,
  FilterStuckSettlementRunDto,
  SettlementBatchDto,
  SettlementRunDto,
} from './dto/settlement-run.dto';
import { SettlementService } from './settlement.service';

/**
 * Every merchant's settled and unsettled money at once, and the settlement
 * engine's run and batch history (B18), so admins only.
 */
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

  @Get('runs')
  @CheckPolicies()
  @ApiOperation({
    summary: 'Settlement runs, newest boundary first',
    description:
      "Each run with its batches' totals and an `attention` flag. Filters: " +
      'merchantId, status, paymentMethodName (a method, or *), and from/to on ' +
      'dueAt, each on its own. Do not compute durations from the timestamps: ' +
      'claimedAt is on the database clock, finishedAt on the app clock.',
  })
  @ApiOkResponse({ type: SettlementRunDto, isArray: true })
  findAllRuns(
    @Pagination() pageable: Pageable,
    @Query() filter: FilterSettlementRunDto,
  ): Promise<Page<SettlementRunDto>> {
    return this.settlementService.findAllRuns(pageable, filter);
  }

  @Get('runs/stuck')
  @CheckPolicies()
  @ApiOperation({
    summary: 'Settlement runs that need a person, oldest boundary first',
    description:
      'FAILED; claimed more than once (RETRIED); RUNNING past the sweeper ' +
      'lease (LEASE_EXPIRED); or never claimed an hour after its boundary ' +
      '(OVERDUE). The reason is in `attention`.',
  })
  @ApiOkResponse({ type: SettlementRunDto, isArray: true })
  findStuckRuns(
    @Pagination() pageable: Pageable,
    @Query() filter: FilterStuckSettlementRunDto,
  ): Promise<Page<SettlementRunDto>> {
    return this.settlementService.findStuckRuns(pageable, filter);
  }

  @Get('runs/:runId/batches')
  @CheckPolicies()
  @ApiOperation({
    summary: "One settlement run's batches",
    description:
      'In the order they were written. A batch holds up to 100 purchases; ' +
      'GET settlement/settled?batchId= lists them.',
  })
  @ApiOkResponse({ type: SettlementBatchDto, isArray: true })
  findBatchesByRun(
    @Param('runId', ParseIntPipe) runId: number,
    @Pagination() pageable: Pageable,
  ): Promise<Page<SettlementBatchDto>> {
    return this.settlementService.findBatchesByRun(runId, pageable);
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
