import {
  BalanceBucketEnum,
  BalanceDirectionEnum,
  BalanceHolderTypeEnum,
  BalanceService as BalanceLedgerService,
  BalanceReasonEnum,
  BalanceSourceTypeEnum,
  BUCKET_ORDER,
  INTERNAL_HOLDER_ID,
  MONEY_SCALE,
} from '@app/balance';
import {
  PRISMA_MASTER_PROVIDER_KEY,
  PRISMA_SLAVE_PROVIDER_KEY,
} from '@app/prisma';
import { Prisma, PrismaClient } from '@dashboard/prisma';
import { Inject, Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { ApiError, ApiErrorCode } from '../../shared/exception';
import { Page, Pageable, paging } from '../../shared/pagination';
import {
  BalanceAdjustmentDto,
  BalanceAdjustmentResultDto,
  CreateBalanceAdjustmentDto,
  FilterBalanceAdjustmentDto,
  HolderBalanceDto,
} from './dto/balance-adjustment.dto';

/**
 * How long an identical adjustment is taken for a second click rather than
 * a second correction.
 */
export const DUPLICATE_ADJUSTMENT_WINDOW_MS = 60_000;

type Holder = { holderType: BalanceHolderTypeEnum; holderId: number };

/** A request leg, checked, with its position in the request for messages. */
type CheckedLeg = {
  index: number;
  bucket: BalanceBucketEnum;
  direction: BalanceDirectionEnum;
  amount: Decimal;
};

type AdjustmentRow = {
  id: number;
  holderType: string;
  holderId: number;
  bucket: string;
  direction: string;
  amount: { toString(): string };
  reason: string;
  evidence: string | null;
  createdAt: Date;
  createdBy: number;
};

/**
 * Manual balance adjustment (B12, Step 12 of the settlement plan): the one way
 * to correct a balance by hand.
 *
 * Each leg of a request writes a `BalanceAdjustment` row and posts one
 * `MANUAL_ADJUSTMENT` entry for it (`sourceType: ADJUSTMENT`, `sourceId`: the
 * row's id), through the shared ledger writer. The rows, the entries and the
 * snapshot move together in one transaction.
 *
 * Four guards, all inside that transaction:
 *
 * - **No bucket goes below zero.** The ledger itself does not check: a debit
 *   posts whatever the bucket holds. So each bucket the request touches is
 *   locked first (`FOR UPDATE`, in the ledger's own bucket order, so this
 *   cannot deadlock against a settlement batch or a payout), and a debit
 *   larger than the locked amount is a 422.
 * - **A pending payout's reservation is not released here.** A RESERVED debit
 *   may not dip into what the holder's PENDING disbursements and withdrawals
 *   still hold; see `heldByPendingPayouts`. Also a 422.
 * - **A second click is refused.** An adjustment's ledger entry is keyed by its
 *   own new id, so the ledger's unique key cannot catch a double submit the
 *   way it catches a replayed webhook. Instead, an adjustment identical to one
 *   saved for the same holder in the last minute (same bucket, direction,
 *   amount and reason) is a 409. Adjustments for one holder are serialized by
 *   a transaction-scoped advisory lock, so two simultaneous submits cannot both
 *   miss each other.
 * - **The holder exists.** A MERCHANT or AGENT id must have its detail row,
 *   deleted or not: correcting a closed account's balance is a legitimate
 *   use. The INTERNAL holder is always 0.
 */
@Injectable()
export class BalanceAdjustmentService {
  constructor(
    @Inject(PRISMA_SLAVE_PROVIDER_KEY)
    private readonly prismaSlave: PrismaClient,
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
    private readonly ledger: BalanceLedgerService,
  ) {}

  async create(
    authInfo: AuthInfoDto,
    dto: CreateBalanceAdjustmentDto,
  ): Promise<BalanceAdjustmentResultDto> {
    const holder: Holder = {
      holderType: dto.holderType,
      holderId: dto.holderId,
    };
    const legs = checkLegs(dto);
    const evidence = dto.evidence ? dto.evidence : null;

    await this.assertHolderExists(holder);

    return this.prismaMaster.$transaction(async (tx) => {
      await lockHolder(tx, holder);
      const balances = await lockBuckets(tx, holder, legs);
      await assertNotDuplicate(tx, holder, legs, dto.reason);
      const heldReserved = legs.some(isReservedDebit)
        ? await heldByPendingPayouts(tx, holder)
        : new Decimal(0);
      assertDebitsCovered(holder, legs, balances, heldReserved);

      const rows: AdjustmentRow[] = [];
      for (const leg of legs) {
        const row = await tx.balanceAdjustment.create({
          data: {
            ...holder,
            bucket: leg.bucket,
            direction: leg.direction,
            amount: leg.amount.toFixed(MONEY_SCALE),
            reason: dto.reason,
            evidence,
            createdBy: authInfo.userId,
          },
        });

        await this.ledger.post(tx, {
          reason: BalanceReasonEnum.MANUAL_ADJUSTMENT,
          sourceType: BalanceSourceTypeEnum.ADJUSTMENT,
          sourceId: row.id,
          createdBy: authInfo.userId,
          legs: [
            {
              ...holder,
              bucket: leg.bucket,
              direction: leg.direction,
              amount: leg.amount,
            },
          ],
        });

        rows.push(row);
      }

      const entryIds = await entryIdsOf(
        tx,
        rows.map((row) => row.id),
      );

      return new BalanceAdjustmentResultDto({
        adjustments: rows.map((row) => toDto(row, entryIds)),
        balance: await balanceOf(tx, holder),
      });
    });
  }

  /** Newest first, for one holder or for every holder. */
  async findAll(
    pageable: Pageable,
    filter: FilterBalanceAdjustmentDto,
  ): Promise<Page<BalanceAdjustmentDto>> {
    const hasType = filter.holderType !== undefined;
    const hasId = filter.holderId !== undefined;

    if (hasType !== hasId) {
      throw ApiError.validationFailed({
        [hasType ? 'holderId' : 'holderType']:
          'holderType and holderId are given together, or not at all',
      });
    }

    const where: Prisma.BalanceAdjustmentWhereInput = {};
    if (hasType && hasId) {
      where.holderType = filter.holderType;
      where.holderId = filter.holderId;
    }

    const { skip, take } = paging(pageable);

    const [total, rows] = await this.prismaSlave.$transaction([
      this.prismaSlave.balanceAdjustment.count({ where }),
      this.prismaSlave.balanceAdjustment.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
    ]);

    const entryIds = await entryIdsOf(
      this.prismaSlave,
      rows.map((row) => row.id),
    );

    return new Page<BalanceAdjustmentDto>({
      pageable,
      total,
      data: rows.map((row) => toDto(row, entryIds)),
    });
  }

  private async assertHolderExists(holder: Holder): Promise<void> {
    if (holder.holderType === BalanceHolderTypeEnum.INTERNAL) {
      if (holder.holderId !== INTERNAL_HOLDER_ID) {
        throw ApiError.validationFailed({
          holderId: `The INTERNAL holder is always ${INTERNAL_HOLDER_ID}`,
        });
      }
      return;
    }

    const where = { userId: holder.holderId };
    const select = { id: true } as const;
    const found =
      holder.holderType === BalanceHolderTypeEnum.MERCHANT
        ? await this.prismaMaster.merchantDetail.findUnique({ where, select })
        : await this.prismaMaster.agentDetail.findUnique({ where, select });

    if (!found) {
      const kind =
        holder.holderType === BalanceHolderTypeEnum.MERCHANT
          ? 'Merchant'
          : 'Agent';
      throw ApiError.notFound(`${kind} ${holder.holderId}`);
    }
  }
}

/**
 * Positive amounts, one leg per bucket, sorted into the ledger's bucket
 * order: the order every lock below is taken in.
 */
function checkLegs(dto: CreateBalanceAdjustmentDto): CheckedLeg[] {
  const fields: Record<string, string> = {};
  const seen = new Set<string>();

  const legs = dto.legs.map((leg, index): CheckedLeg => {
    const amount = new Decimal(leg.amount);

    if (amount.lessThanOrEqualTo(0)) {
      fields[`legs.${index}.amount`] = 'amount must be greater than 0';
    }
    if (seen.has(leg.bucket)) {
      fields[`legs.${index}.bucket`] =
        `${leg.bucket} is in more than one leg; combine them into one`;
    }
    seen.add(leg.bucket);

    return {
      index,
      bucket: leg.bucket,
      direction: leg.direction,
      amount,
    };
  });

  if (Object.keys(fields).length > 0) {
    throw ApiError.validationFailed(fields);
  }

  return legs.sort((a, b) => BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket]);
}

/**
 * Serialize adjustments for one holder until this transaction ends.
 *
 * Taken before any row lock, and by nothing but this service, so it cannot
 * join a deadlock cycle with the ledger's row locks. Wrapped in a subquery
 * because `pg_advisory_xact_lock` returns `void`, which Prisma cannot read.
 */
async function lockHolder(
  tx: Prisma.TransactionClient,
  holder: Holder,
): Promise<void> {
  const key = `balance-adjustment:${holder.holderType}:${holder.holderId}`;

  await tx.$queryRaw`
    SELECT 1 AS locked
    FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS held
  `;
}

/**
 * Lock each bucket the request touches and read what it holds. A bucket with
 * no snapshot row yet holds zero, and there is nothing to lock: a credit
 * creates the row, and a debit is refused.
 */
async function lockBuckets(
  tx: Prisma.TransactionClient,
  holder: Holder,
  legs: CheckedLeg[],
): Promise<Map<BalanceBucketEnum, Decimal>> {
  const balances = new Map<BalanceBucketEnum, Decimal>();

  // One statement per bucket, in order, so the lock order is the ledger's.
  for (const leg of legs) {
    const rows = await tx.$queryRaw<{ amount: string }[]>`
      SELECT "amount"::text AS amount
      FROM transaction."BalanceSnapshot"
      WHERE "holderType" = ${holder.holderType}::transaction."BalanceHolderTypeEnum"
        AND "holderId"   = ${holder.holderId}
        AND "bucket"     = ${leg.bucket}::transaction."BalanceBucketEnum"
      FOR UPDATE
    `;

    balances.set(leg.bucket, new Decimal(rows[0]?.amount ?? 0));
  }

  return balances;
}

async function assertNotDuplicate(
  tx: Prisma.TransactionClient,
  holder: Holder,
  legs: CheckedLeg[],
  reason: string,
): Promise<void> {
  const recent = await tx.balanceAdjustment.findFirst({
    where: {
      ...holder,
      reason,
      createdAt: { gte: new Date(Date.now() - DUPLICATE_ADJUSTMENT_WINDOW_MS) },
      OR: legs.map((leg) => ({
        bucket: leg.bucket,
        direction: leg.direction,
        amount: leg.amount.toFixed(MONEY_SCALE),
      })),
    },
    orderBy: { id: 'desc' },
    select: {
      id: true,
      bucket: true,
      direction: true,
      amount: true,
      createdAt: true,
    },
  });

  if (!recent) return;

  const secondsAgo = Math.max(
    0,
    Math.round((Date.now() - recent.createdAt.getTime()) / 1000),
  );

  throw ApiError.conflict(
    `An identical adjustment (${holder.holderType} ${holder.holderId}, ${recent.direction} ${new Decimal(recent.amount.toString()).toFixed(MONEY_SCALE)} on ${recent.bucket}, same reason) was saved ${secondsAgo} seconds ago, as adjustment ${recent.id}. If a second one is intended, wait a minute or say in the reason how it differs.`,
  );
}

const isReservedDebit = (leg: CheckedLeg): boolean =>
  leg.bucket === BalanceBucketEnum.RESERVED &&
  leg.direction === BalanceDirectionEnum.DEBIT;

/**
 * What the holder's PENDING disbursements and withdrawals still hold in
 * RESERVED: the `PAYOUT_RESERVED` entries whose transaction has not finished.
 *
 * That money is not the adjustment's to move. Its payout's own outcome will
 * consume or release it - a callback, B10's resolve, or a withdrawal's
 * approve or reject - and if an adjustment had already handed it back, that
 * outcome would move it a second time: a late SUCCESS callback debiting a
 * RESERVED that no longer holds it, or a reject crediting AVAILABLE twice.
 * Only a reservation whose transaction is already final, stranded by a bug
 * such as the one `2427cc7` fixed, is the adjustment's to release.
 *
 * Read after the RESERVED snapshot row is locked. A payout finishing in the
 * meantime is still counted as held, which errs on the side of refusing.
 */
async function heldByPendingPayouts(
  tx: Prisma.TransactionClient,
  holder: Holder,
): Promise<Decimal> {
  const rows = await tx.$queryRaw<{ held: string }[]>`
    SELECT COALESCE(SUM(e."amount"), 0)::text AS held
    FROM transaction."BalanceEntry" e
    WHERE e."holderType" = ${holder.holderType}::transaction."BalanceHolderTypeEnum"
      AND e."holderId"   = ${holder.holderId}
      AND e."bucket"     = 'RESERVED'
      AND e."reason"     = 'PAYOUT_RESERVED'
      AND (
        (e."sourceType" = 'DISBURSEMENT' AND EXISTS (
          SELECT 1 FROM transaction."DisbursementTransaction" d
          WHERE d."id" = e."sourceId" AND d."status" = 'PENDING'
        ))
        OR (e."sourceType" = 'WITHDRAW' AND EXISTS (
          SELECT 1 FROM transaction."WithdrawTransaction" w
          WHERE w."id" = e."sourceId" AND w."status" = 'PENDING'
        ))
      )
  `;

  return new Decimal(rows[0]?.held ?? 0);
}

/**
 * Every debit fits in what its bucket holds: nothing goes below zero, and
 * RESERVED never drops below what PENDING payouts still hold in it.
 */
function assertDebitsCovered(
  holder: Holder,
  legs: CheckedLeg[],
  balances: Map<BalanceBucketEnum, Decimal>,
  heldReserved: Decimal,
): void {
  const fields: Record<string, string> = {};
  let first: string | null = null;
  const who = `${holder.holderType} ${holder.holderId}`;
  const money = (value: Decimal) => value.toFixed(MONEY_SCALE);

  for (const leg of legs) {
    if (leg.direction !== BalanceDirectionEnum.DEBIT) continue;

    const balance = balances.get(leg.bucket) ?? new Decimal(0);
    const floor = isReservedDebit(leg) ? heldReserved : new Decimal(0);
    if (leg.amount.lessThanOrEqualTo(balance.minus(floor))) continue;

    const message = floor.isZero()
      ? `${who}'s ${leg.bucket} balance is ${money(balance)}, so a debit of ${money(leg.amount)} would take it below zero`
      : `${who}'s RESERVED balance is ${money(balance)}, and PENDING payouts or withdrawals still hold ${money(floor)} of it, so at most ${money(Decimal.max(balance.minus(floor), 0))} can be debited. Release a pending one by resolving the payout or rejecting the withdrawal, not by an adjustment`;
    fields[`legs.${leg.index}.amount`] = message;
    first ??= message;
  }

  if (first !== null) {
    throw ApiError.unprocessable(
      first,
      ApiErrorCode.INSUFFICIENT_BALANCE,
      fields,
    );
  }
}

/** The ledger entry each adjustment posted, by adjustment id, as strings. */
async function entryIdsOf(
  client: Pick<Prisma.TransactionClient, 'balanceEntry'>,
  adjustmentIds: number[],
): Promise<Map<number, string>> {
  if (adjustmentIds.length === 0) return new Map();

  const entries = await client.balanceEntry.findMany({
    where: {
      reason: BalanceReasonEnum.MANUAL_ADJUSTMENT,
      sourceType: BalanceSourceTypeEnum.ADJUSTMENT,
      sourceId: { in: adjustmentIds },
    },
    select: { id: true, sourceId: true },
  });

  return new Map(entries.map((entry) => [entry.sourceId, String(entry.id)]));
}

async function balanceOf(
  tx: Prisma.TransactionClient,
  holder: Holder,
): Promise<HolderBalanceDto> {
  const snapshots = await tx.balanceSnapshot.findMany({
    where: { ...holder },
    select: { bucket: true, amount: true },
  });

  const amountOf = (bucket: BalanceBucketEnum): string => {
    const snapshot = snapshots.find((s) => s.bucket === bucket);
    return new Decimal(snapshot ? snapshot.amount.toString() : 0).toFixed(
      MONEY_SCALE,
    );
  };

  return new HolderBalanceDto({
    ...holder,
    balanceActive: amountOf(BalanceBucketEnum.AVAILABLE),
    balancePending: amountOf(BalanceBucketEnum.PENDING),
    balanceReserved: amountOf(BalanceBucketEnum.RESERVED),
  });
}

/**
 * The row holds a Prisma Decimal and a Date where the DTO declares strings;
 * `ToMoneyString` and `ToJakartaISO` convert them during serialization.
 */
function toDto(
  row: AdjustmentRow,
  entryIds: Map<number, string>,
): BalanceAdjustmentDto {
  return new BalanceAdjustmentDto({
    ...row,
    entryId: entryIds.get(row.id) ?? null,
  } as unknown as BalanceAdjustmentDto);
}
