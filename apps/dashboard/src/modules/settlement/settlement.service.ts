import { SettlementRunStatusEnum } from '@app/microservice';
import { PRISMA_SLAVE_PROVIDER_KEY } from '@app/prisma';
import { Prisma, PrismaClient, TransactionStatusEnum } from '@dashboard/prisma';
import { Inject, Injectable } from '@nestjs/common';
import { STALE_AFTER_MINUTES } from 'apps/settlement/src/settlement/settlement-run.constant';
import { ApiError } from '../../shared/exception';
import { Page, Pageable, paging } from '../../shared/pagination';
import { mapFeeDetails } from '../transaction-shared';
import { PurchaseTransactionDto } from '../purchase/dto/purchase-transaction.dto';
import { FilterSettlementDto } from './dto/filter-settlement.dto';
import {
  FilterSettlementRunDto,
  FilterStuckSettlementRunDto,
  SettlementBatchDto,
  SettlementRunAttention,
  SettlementRunDto,
} from './dto/settlement-run.dto';

const MINUTE_MS = 60_000;

/**
 * How long past `dueAt` a never-claimed run may wait before it counts as
 * overdue. The runner claims every two minutes, so an hour means it is not
 * running at all, which the sweeper cannot fix. The same hour as the
 * "Is anything stuck?" query in `docs/batch/settlement-explained.md` §11.
 */
export const RUN_OVERDUE_AFTER_MINUTES = 60;

type RunRow = {
  id: number;
  merchantId: number;
  paymentMethodName: string;
  dueAt: Date;
  status: SettlementRunStatusEnum;
  attempts: number;
  claimedBy: string | null;
  claimedAt: Date | null;
  finishedAt: Date | null;
  failureReason: string | null;
  createdAt: Date;
  createdBy: number;
};

/**
 * Why a run needs a person, or null. One rule for every route; see
 * `SettlementRunAttention` for what each answer means.
 *
 * `RETRIED` counts a `PENDING` run with any attempt: only the sweeper puts a
 * claimed run back to `PENDING`, so it is waiting for its next claim.
 */
export function settlementRunAttention(
  run: Pick<RunRow, 'status' | 'attempts' | 'claimedAt' | 'dueAt'>,
  now: Date,
): SettlementRunAttention | null {
  const { status, attempts } = run;

  if (status === SettlementRunStatusEnum.FAILED) {
    return SettlementRunAttention.FAILED;
  }

  if (
    (status === SettlementRunStatusEnum.RUNNING && attempts > 1) ||
    (status === SettlementRunStatusEnum.PENDING && attempts > 0)
  ) {
    return SettlementRunAttention.RETRIED;
  }

  if (
    status === SettlementRunStatusEnum.RUNNING &&
    run.claimedAt !== null &&
    run.claimedAt < staleBefore(now)
  ) {
    return SettlementRunAttention.LEASE_EXPIRED;
  }

  if (
    status === SettlementRunStatusEnum.PENDING &&
    run.dueAt < overdueBefore(now)
  ) {
    return SettlementRunAttention.OVERDUE;
  }

  return null;
}

const staleBefore = (now: Date) =>
  new Date(now.getTime() - STALE_AFTER_MINUTES * MINUTE_MS);

const overdueBefore = (now: Date) =>
  new Date(now.getTime() - RUN_OVERDUE_AFTER_MINUTES * MINUTE_MS);

@Injectable()
export class SettlementService {
  constructor(
    @Inject(PRISMA_SLAVE_PROVIDER_KEY)
    private readonly prismaSlave: PrismaClient,
  ) {}

  /**
   * Successful purchases that have been settled. `batchId` narrows them to the
   * purchases one settlement batch claimed.
   */
  findAllSettled(
    pageable: Pageable,
    filter: FilterSettlementDto,
  ): Promise<Page<PurchaseTransactionDto>> {
    return this.findPurchases(pageable, filter, { not: null }, filter.batchId);
  }

  /**
   * Successful purchases still awaiting settlement - typically because the
   * automatic settlement run did not pick them up.
   */
  findAllUnsettled(
    pageable: Pageable,
    filter: FilterSettlementDto,
  ): Promise<Page<PurchaseTransactionDto>> {
    return this.findPurchases(pageable, filter, null);
  }

  /** Settlement runs, newest boundary first, each with its batches' totals. */
  findAllRuns(
    pageable: Pageable,
    filter: FilterSettlementRunDto,
  ): Promise<Page<SettlementRunDto>> {
    const where: Prisma.SettlementRunWhereInput = {};

    if (filter.merchantId) where.merchantId = filter.merchantId;
    if (filter.status) where.status = filter.status;
    if (filter.paymentMethodName) {
      where.paymentMethodName = filter.paymentMethodName;
    }
    if (filter.from || filter.to) {
      where.dueAt = {
        ...(filter.from ? { gte: filter.from } : {}),
        ...(filter.to ? { lte: filter.to } : {}),
      };
    }

    return this.findRuns(pageable, where, [{ dueAt: 'desc' }, { id: 'desc' }]);
  }

  /**
   * Runs that need a person, oldest boundary first: every run whose
   * `attention` is not null.
   *
   * Wider than the documented "Is anything stuck?" query, which only looks at
   * `RUNNING` past the lease and `PENDING` past an hour. That query missed
   * finding 10h for days: the run kept being swept and reclaimed, so it was
   * never `RUNNING` for fifteen minutes at a stretch. Counting attempts is
   * what catches it.
   */
  findStuckRuns(
    pageable: Pageable,
    filter: FilterStuckSettlementRunDto,
  ): Promise<Page<SettlementRunDto>> {
    const now = new Date();
    const { FAILED, RUNNING, PENDING } = SettlementRunStatusEnum;

    const where: Prisma.SettlementRunWhereInput = {
      OR: [
        { status: FAILED },
        { status: RUNNING, attempts: { gt: 1 } },
        { status: PENDING, attempts: { gt: 0 } },
        { status: RUNNING, claimedAt: { lt: staleBefore(now) } },
        { status: PENDING, dueAt: { lt: overdueBefore(now) } },
      ],
    };

    if (filter.merchantId) where.merchantId = filter.merchantId;

    return this.findRuns(
      pageable,
      where,
      [{ dueAt: 'asc' }, { id: 'asc' }],
      now,
    );
  }

  /** One run's batches, in the order they were written. 404 for an unknown run. */
  async findBatchesByRun(
    runId: number,
    pageable: Pageable,
  ): Promise<Page<SettlementBatchDto>> {
    const run = await this.prismaSlave.settlementRun.findUnique({
      where: { id: runId },
      select: { id: true },
    });
    if (!run) throw ApiError.notFound('Settlement run');

    const where: Prisma.SettlementBatchWhereInput = { runId };
    const { skip, take } = paging(pageable);

    const [total, batches] = await this.prismaSlave.$transaction([
      this.prismaSlave.settlementBatch.count({ where }),
      this.prismaSlave.settlementBatch.findMany({
        where,
        orderBy: { id: 'asc' },
        skip,
        take,
      }),
    ]);

    return new Page<SettlementBatchDto>({
      pageable,
      total,
      data: batches.map((batch) => new SettlementBatchDto(batch)),
    });
  }

  private async findRuns(
    pageable: Pageable,
    where: Prisma.SettlementRunWhereInput,
    orderBy: Prisma.SettlementRunOrderByWithRelationInput[],
    now = new Date(),
  ): Promise<Page<SettlementRunDto>> {
    const { skip, take } = paging(pageable);

    const [total, runs] = await this.prismaSlave.$transaction([
      this.prismaSlave.settlementRun.count({ where }),
      this.prismaSlave.settlementRun.findMany({ where, orderBy, skip, take }),
    ]);

    // One grouped read for the page's totals, rather than loading every batch:
    // a run that worked through a backlog can have hundreds.
    const totals =
      runs.length === 0
        ? []
        : await this.prismaSlave.settlementBatch.groupBy({
            by: ['runId'],
            where: { runId: { in: runs.map((run) => run.id) } },
            _count: { _all: true },
            _sum: {
              transactionCount: true,
              grossAmount: true,
              feeAmount: true,
              netAmount: true,
            },
          });
    const totalsByRun = new Map(totals.map((row) => [row.runId, row]));

    const data = runs.map((run) => {
      const sums = totalsByRun.get(run.id);

      return new SettlementRunDto({
        ...(run as RunRow),
        batchCount: sums?._count._all ?? 0,
        transactionCount: sums?._sum.transactionCount ?? 0,
        grossAmount: sums?._sum.grossAmount ?? '0',
        feeAmount: sums?._sum.feeAmount ?? '0',
        netAmount: sums?._sum.netAmount ?? '0',
        attention: settlementRunAttention(run as RunRow, now),
      });
    });

    return new Page<SettlementRunDto>({ pageable, total, data });
  }

  private async findPurchases(
    pageable: Pageable,
    filter: FilterSettlementDto,
    settlementAt: Prisma.PurchaseTransactionWhereInput['settlementAt'],
    batchId?: number | null,
  ): Promise<Page<PurchaseTransactionDto>> {
    const where: Prisma.PurchaseTransactionWhereInput = {
      deletedAt: null,
      status: TransactionStatusEnum.SUCCESS,
      settlementAt,
    };

    if (filter.merchantId) where.merchantId = filter.merchantId;
    if (batchId) where.batchSettlementId = batchId;

    // Legacy applies the range only when both ends are present; a lone `from`
    // or `to` is ignored rather than being treated as an open-ended bound.
    if (filter.from && filter.to) {
      where.createdAt = { gte: filter.from, lte: filter.to };
    }

    const { skip, take } = paging(pageable);

    const [total, items] = await this.prismaSlave.$transaction([
      this.prismaSlave.purchaseTransaction.count({ where }),
      this.prismaSlave.purchaseTransaction.findMany({
        where,
        include: { feeDetails: { where: { deletedAt: null } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
    ]);

    // The row holds Prisma Decimal and Date values where the DTO declares
    // string; the ToMoneyString / ToJakartaISO transforms convert them during
    // serialization, so the cast bridges the pre-serialization shape.
    const data = items.map((item) => {
      const { feeDetails, totalFeeCut } = mapFeeDetails(item.feeDetails);

      return new PurchaseTransactionDto({
        ...item,
        metadata: item.metadata as Record<string, unknown> | null,
        totalFeeCut,
        feeDetails,
      } as unknown as PurchaseTransactionDto);
    });

    return new Page<PurchaseTransactionDto>({ pageable, total, data });
  }
}
