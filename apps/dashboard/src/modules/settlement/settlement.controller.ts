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
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { TRANSACTION_OPERATOR_ROLES } from '../../auth/auth.constant';
import { CheckPolicies, CurrentAuthInfo, Roles } from '../../auth/decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { Page, Pagination } from '../../shared/pagination';
import type { Pageable } from '../../shared/pagination';
import { ResponseDto, ResponseStatus } from '../../shared/response.dto';
import { PurchaseTransactionDto } from '../purchase/dto/purchase-transaction.dto';
import { FilterSettlementDto } from './dto/filter-settlement.dto';
import {
  SettlePurchaseOutcome,
  SettleResultDto,
  SettleUnsettledDto,
} from './dto/settle-unsettled.dto';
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

  @Post('settle')
  @CheckPolicies()
  @ApiOperation({
    summary: "Settle the selected purchases' merchants now",
    description:
      'Queues a settlement run due now for each merchant and payment method ' +
      'with a selected purchase that is due under its policy; the settlement ' +
      'service claims it within about 2 minutes. The policy still decides: a ' +
      'purchase it does not release yet stays unsettled, and comes back as ' +
      'NOT_DUE_YET with its releaseAt. Each selected purchase is answered ' +
      'with its outcome, in the order sent.',
  })
  @ApiOkResponse({ type: ResponseDto })
  async settle(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Body() dto: SettleUnsettledDto,
  ): Promise<ResponseDto<SettleResultDto>> {
    const result = await this.settlementService.settle(authInfo, dto);
    return new ResponseDto({
      // Created when a run was added; a request that only met runs already
      // waiting, or nothing due, created nothing.
      status: result.runs.some((run) => !run.alreadyQueued)
        ? ResponseStatus.CREATED
        : ResponseStatus.SUCCESS,
      message: settleMessage(result),
      data: result,
    });
  }
}

/** One line for the toast: what will settle, and what won't. */
export function settleMessage(result: SettleResultDto): string {
  const count = (outcome: SettlePurchaseOutcome) =>
    result.purchases.filter((row) => row.outcome === outcome).length;
  const plural = (n: number, word: string) =>
    `${n} ${word}${n === 1 ? '' : 's'}`;

  const due = count(SettlePurchaseOutcome.DUE);
  const parts: string[] = [];
  if (due > 0) {
    const queued = result.runs.filter((run) => !run.alreadyQueued).length;
    const waiting = result.runs.length - queued;
    const runs = [
      queued > 0 ? `${plural(queued, 'run')} queued` : null,
      waiting > 0 ? `${plural(waiting, 'run')} already waiting` : null,
    ]
      .filter(Boolean)
      .join(', ');
    parts.push(
      `${plural(due, 'purchase')} will settle within about 2 minutes (${runs}).`,
    );
  } else {
    parts.push('Nothing is due to settle, so no run was queued.');
  }

  const rest: [SettlePurchaseOutcome, string][] = [
    [SettlePurchaseOutcome.NOT_DUE_YET, 'not due yet under its policy'],
    [SettlePurchaseOutcome.ALREADY_SETTLED, 'already settled'],
    [SettlePurchaseOutcome.NOT_SETTLEABLE, "can't be settled"],
    [SettlePurchaseOutcome.NOT_FOUND, 'not found'],
  ];
  for (const [outcome, words] of rest) {
    const n = count(outcome);
    if (n > 0) parts.push(`${n} ${words}.`);
  }
  return parts.join(' ');
}
