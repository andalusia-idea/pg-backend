import { SettlementModeEnum, SettlementRunStatusEnum } from '@app/microservice';
import {
  PRISMA_MASTER_PROVIDER_KEY,
  PRISMA_SLAVE_PROVIDER_KEY,
} from '@app/prisma';
import { Prisma, PrismaClient, TransactionStatusEnum } from '@dashboard/prisma';
import { Inject, Injectable } from '@nestjs/common';
import {
  settlementCutoff,
  settlementReleaseAt,
  type EligibilityWindow,
} from 'apps/settlement/src/policy';
import { STALE_AFTER_MINUTES } from 'apps/settlement/src/settlement/settlement-run.constant';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { ApiError } from '../../shared/exception';
import { Page, Pageable, paging } from '../../shared/pagination';
import { mapFeeDetails } from '../transaction-shared';
import { PurchaseTransactionDto } from '../purchase/dto/purchase-transaction.dto';
import { FilterSettlementDto } from './dto/filter-settlement.dto';
import {
  SettlePurchaseOutcome,
  SettlePurchaseResultDto,
  SettleResultDto,
  SettleRunResultDto,
  SettleUnsettledDto,
} from './dto/settle-unsettled.dto';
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
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
  ) {}

  /**
   * Settle the selected purchases' merchants now, under their own policies
   * (B8).
   *
   * **It queues work; it moves no money itself.** For each merchant and
   * payment method among the selected purchases, it adds a `SettlementRun`
   * due now, recorded as started by the admin (`createdBy`, which the column
   * exists for). `apps/settlement`'s runner claims it within about 2 minutes,
   * and settles everything that is due under that merchant's policy: the
   * selected purchases that are due, and any others for the same merchant and
   * method. The money moves as for any run, PENDING to AVAILABLE.
   *
   * **The policy still decides.** A purchase its policy does not release yet
   * stays unsettled, whoever asks: settling it early is the error this whole
   * design exists to prevent. Each selected purchase is reported with what will
   * happen to it, worked out with the settlement engine's own functions
   * (`settlementCutoff`, `settlementReleaseAt`) and its own policy and window
   * lookups, so the answer matches what the run will do.
   *
   * A run is queued only for a merchant and method with at least one selected
   * purchase due, and not when a PENDING run for them is already waiting.
   */
  async settle(
    authInfo: AuthInfoDto,
    dto: SettleUnsettledDto,
  ): Promise<SettleResultDto> {
    const now = new Date();
    const ids = [...new Set(dto.ids)];

    const [purchases, withFees] = await Promise.all([
      this.prismaMaster.purchaseTransaction.findMany({
        where: { id: { in: ids }, deletedAt: null },
        select: {
          id: true,
          merchantId: true,
          paymentMethodName: true,
          status: true,
          paidAt: true,
          batchSettlementId: true,
        },
      }),
      this.prismaMaster.purchaseFeeDetail.findMany({
        where: { purchaseId: { in: ids }, deletedAt: null },
        select: { purchaseId: true },
        distinct: ['purchaseId'],
      }),
    ]);
    const byId = new Map(purchases.map((row) => [row.id, row]));
    const hasFees = new Set(withFees.map((row) => row.purchaseId));

    const results = new Map<number, SettlePurchaseResultDto>();
    const result = (
      id: number,
      outcome: SettlePurchaseOutcome,
      detail: string | null = null,
      releaseAt: Date | null = null,
    ) =>
      results.set(
        id,
        new SettlePurchaseResultDto({
          id,
          outcome,
          detail,
          releaseAt: releaseAt as unknown as string | null,
        }),
      );

    // The engine claims only what passes all of these; a row that fails one
    // is reported, and decides no run.
    const groups = new Map<
      string,
      {
        merchantId: number;
        paymentMethodName: string;
        rows: { id: number; paidAt: Date }[];
      }
    >();
    for (const id of ids) {
      const row = byId.get(id);
      if (!row) {
        result(id, SettlePurchaseOutcome.NOT_FOUND, `No purchase ${id}`);
      } else if (row.batchSettlementId !== null) {
        result(id, SettlePurchaseOutcome.ALREADY_SETTLED);
      } else if (row.status !== TransactionStatusEnum.SUCCESS) {
        result(
          id,
          SettlePurchaseOutcome.NOT_SETTLEABLE,
          `It is ${row.status}; only a paid purchase is settled`,
        );
      } else if (!row.paidAt) {
        result(
          id,
          SettlePurchaseOutcome.NOT_SETTLEABLE,
          'It has no payment time, which settlement releases it by',
        );
      } else if (!hasFees.has(id)) {
        result(
          id,
          SettlePurchaseOutcome.NOT_SETTLEABLE,
          'It has no fee breakdown, and settlement only takes a purchase whose shares are known',
        );
      } else {
        const key = `${row.merchantId}|${row.paymentMethodName}`;
        const group = groups.get(key) ?? {
          merchantId: row.merchantId,
          paymentMethodName: row.paymentMethodName,
          rows: [],
        };
        group.rows.push({ id, paidAt: row.paidAt });
        groups.set(key, group);
      }
    }

    const runs: SettleRunResultDto[] = [];
    for (const group of groups.values()) {
      const plan = await this.planGroup(group, now);

      let anyDue = false;
      for (const row of group.rows) {
        if ('refusal' in plan) {
          result(row.id, SettlePurchaseOutcome.NOT_SETTLEABLE, plan.refusal);
        } else if (plan.cutoff !== null && row.paidAt < plan.cutoff) {
          anyDue = true;
          result(row.id, SettlePurchaseOutcome.DUE);
        } else {
          result(
            row.id,
            SettlePurchaseOutcome.NOT_DUE_YET,
            `Not due yet under merchant ${group.merchantId}'s ${plan.mode} policy`,
            plan.releaseAt(row.paidAt),
          );
        }
      }

      if (anyDue) runs.push(await this.queueRun(group, now, authInfo.userId));
    }

    return new SettleResultDto({
      runs,
      purchases: ids.map((id) => results.get(id)!),
    });
  }

  /**
   * What the engine will do for one merchant and method at `now`: the same
   * policy and window lookups as `SettlementService.resolveCutoff` and
   * `resolveWindow` in `apps/settlement`, and the same functions on them.
   * Where the engine would skip or throw, a refusal says why.
   */
  private async planGroup(
    group: { merchantId: number; paymentMethodName: string },
    now: Date,
  ): Promise<
    | { refusal: string }
    | {
        mode: string;
        cutoff: Date | null;
        releaseAt: (paidAt: Date) => Date | null;
      }
  > {
    const { merchantId, paymentMethodName } = group;

    const policy = await this.prismaMaster.merchantSettlementPolicy.findFirst({
      where: {
        merchantId,
        paymentMethodName: { in: [paymentMethodName, '*'] },
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        deletedAt: null,
      },
      // Most specific first, as the engine orders it.
      orderBy: [{ paymentMethodName: 'desc' }, { effectiveFrom: 'desc' }],
    });
    if (!policy) {
      return {
        refusal: `Merchant ${merchantId} has no settlement policy in force for ${paymentMethodName}`,
      };
    }
    if (policy.businessDaysOnly) {
      return {
        refusal: `Merchant ${merchantId}'s policy is business-days-only, which settlement can't apply yet`,
      };
    }

    let window: EligibilityWindow | undefined;
    if (policy.mode === SettlementModeEnum.FOLLOW_UPSTREAM) {
      const windows = await this.prismaMaster.upstreamSettlementWindow.findMany(
        {
          where: {
            paymentMethodName,
            effectiveFrom: { lte: now },
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
            deletedAt: null,
          },
          select: {
            settlementOffset: true,
            settlementTime: true,
            timezone: true,
          },
        },
      );
      if (windows.length === 0) {
        return {
          refusal: `No upstream settlement window is in force for ${paymentMethodName}, which merchant ${merchantId}'s FOLLOW_UPSTREAM policy needs`,
        };
      }
      if (windows.length > 1) {
        return {
          refusal: `${windows.length} upstream settlement windows are in force for ${paymentMethodName}; settlement can't choose one (B15)`,
        };
      }
      window = windows[0];
    }

    try {
      return {
        mode: policy.mode,
        cutoff: settlementCutoff(policy, now, window),
        releaseAt: (paidAt: Date) => {
          try {
            return settlementReleaseAt({ paidAt }, policy, window);
          } catch {
            return null;
          }
        },
      };
    } catch (error) {
      return {
        refusal: `Merchant ${merchantId}'s policy can't be applied: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  /**
   * A run due now for one merchant and method, or the PENDING one already
   * waiting. A RUNNING run doesn't count: it took its cutoff when it started,
   * and may not reach a purchase that only just became due.
   */
  private async queueRun(
    group: { merchantId: number; paymentMethodName: string },
    now: Date,
    createdBy: number,
  ): Promise<SettleRunResultDto> {
    const { merchantId, paymentMethodName } = group;

    const waiting = await this.prismaMaster.settlementRun.findFirst({
      where: {
        merchantId,
        paymentMethodName,
        status: SettlementRunStatusEnum.PENDING,
      },
      orderBy: { id: 'desc' },
      select: { id: true },
    });
    if (waiting) {
      return new SettleRunResultDto({
        runId: waiting.id,
        merchantId,
        paymentMethodName,
        alreadyQueued: true,
      });
    }

    const run = await this.prismaMaster.settlementRun.create({
      data: { merchantId, paymentMethodName, dueAt: now, createdBy },
      select: { id: true },
    });
    return new SettleRunResultDto({
      runId: run.id,
      merchantId,
      paymentMethodName,
      alreadyQueued: false,
    });
  }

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
