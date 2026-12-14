import {
  BalanceBucketEnum,
  BalanceDirectionEnum,
  BalanceHolderTypeEnum,
  BalanceReasonEnum,
  BalanceService,
  BalanceSourceTypeEnum,
  INTERNAL_HOLDER_ID,
  type BalanceLeg,
  type BalanceMovement,
  type BalanceTx,
} from '@app/balance';
import { FeeTypeEnum, SETTLEMENT_RUNNER_USER_ID } from '@app/microservice';
import { PRISMA_MASTER_TRANSACTION_PROVIDER_KEY } from '../database';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@transaction/prisma';
import Decimal from 'decimal.js';
import { settlementCutoff } from '../policy';

/**
 * How many purchases one batch may claim.
 *
 * The cap is why a run can produce several batches. Without it a merchant with
 * 50,000 unsettled purchases would hold row locks for the length of one
 * transaction and write 300,000 balance entries in a single commit; with it,
 * each commit stays small and other pods keep working other merchants
 * meanwhile.
 *
 * **It has to be read together with `BATCH_TIMEOUT_MS`.** A batch is one
 * interactive transaction, so the limit is only reachable if the work fits in
 * the time that transaction is allowed. At 500 and Prisma's 5-second default
 * it did not, and the consequence was not a slow settlement but no settlement
 * at all - see `BATCH_TIMEOUT_MS`.
 *
 * **Lowered from 500 to 100 on 20 Nov 2026, and the reason is not commit
 * size.** `BalanceService.post` updates each holder's snapshot row inside the
 * transaction, and every purchase in a batch credits the same `INTERNAL`
 * holder. Those row locks are held until commit, so while a batch runs, *no
 * other transaction anywhere* can post a movement touching the internal
 * holder - not another merchant's payin capture, not another pod's settlement.
 * The length of a batch is a platform-wide stall on balance writes, and that,
 * rather than the number of rows in one commit, is what the cap governs.
 *
 * Measured: one run of 4,695 purchases took 10 batches with a slowest batch of
 * **7,486ms at 500 per batch** - about 15ms of in-transaction work per
 * purchase, six legs across three holders. 100 puts the stall near 1.5 seconds
 * and costs only the per-batch overhead of a few more commits, which is
 * milliseconds against seconds. `settle()` logs `slowestBatchMs` on every run,
 * so this is a number to re-read rather than re-guess.
 */
const CLAIM_LIMIT = 100;

/**
 * How long one batch's transaction may run before Prisma kills it.
 *
 * **Explicit because the default is 5 seconds and a full batch does not fit.**
 * Found on 20 Nov 2026 by the UAT harness, the first time this code met a real
 * backlog: merchant 27 had 4,746 ripe purchases, and every run died at exactly
 * five seconds with
 *
 *     Transaction API error: A query cannot be executed on an expired
 *     transaction. The timeout for this transaction was 5000 ms, however
 *     5001 ms passed since the start of the transaction.
 *
 * leaving the run `RUNNING`, zero batches written and nothing settled. It is
 * worth being precise about how bad that is: the money was not delayed, it was
 * unsettleable. Each new boundary produced a new run that failed identically,
 * and the sweeper retried each one until `MAX_ATTEMPTS` and gave up. Nothing in
 * the documented checks notices for three days.
 *
 * It had never been hit because no batch before that day held more than three
 * purchases. A cap chosen for "keep the commit small" was never measured
 * against the clock the commit actually runs under.
 *
 * The number is deliberately far above the measured cost of a full batch rather
 * than close to it: the failure mode of being too low is a merchant who cannot
 * be paid, and the cost of being too high is only that a genuinely stuck batch
 * takes longer to give up. It is still well under the sweeper's
 * `STALE_AFTER_MINUTES`, so a batch can never outlive the lease that protects
 * it - which would let a second pod claim a run this one is still working.
 */
const BATCH_TIMEOUT_MS = 120_000;

/**
 * How long to wait for a connection from the pool before starting the batch.
 *
 * Prisma's default is 2 seconds and that is the wrong shape here: the runner
 * drains runs back to back, so a busy pool is ordinary rather than exceptional,
 * and failing to *start* a batch costs the same as failing to finish one.
 */
const BATCH_MAX_WAIT_MS = 10_000;

/** The run fields this service needs. */
export type SettlementRunTarget = {
  readonly id: number;
  readonly merchantId: number;
  readonly paymentMethodName: string;
};

export type SettleResult = {
  readonly batches: number;
  readonly claimed: number;
};

/** One row the claim handed back. Amounts arrive as text - see `claimBatch`. */
type ClaimedRow = {
  id: number;
  paidAt: Date;
  nominal: string;
  netNominal: string;
};

@Injectable()
export class SettlementService {
  private readonly logger = new Logger(SettlementService.name);

  constructor(
    @Inject(PRISMA_MASTER_TRANSACTION_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
    private readonly balanceService: BalanceService,
  ) {}

  /**
   * Settle everything ripe for one run.
   *
   * Loops one batch at a time, **each in its own transaction**, until a claim
   * comes back under the cap. Partial progress is the point rather than a
   * compromise: a crash between batches leaves the finished ones committed and
   * their purchases non-NULL, so the sweeper's retry claims only the remainder.
   *
   * Claiming nothing is the normal outcome. Most runs for most merchants find
   * nothing ripe, and that is a `DONE` run with no batch, not an error.
   */
  async settle(
    run: SettlementRunTarget,
    now = new Date(),
  ): Promise<SettleResult> {
    const cutoff = await this.resolveCutoff(run, now);

    if (!cutoff) {
      this.logger.log({
        msg: 'nothing ripe for this run',
        runId: run.id,
        merchantId: run.merchantId,
      });

      return { batches: 0, claimed: 0 };
    }

    // Resolved once, at the same `now` as the cutoff, so every batch of this
    // run skips the same methods.
    const skippedMethods = await this.methodsWithOwnPolicy(run, now);

    let batches = 0;
    let claimed = 0;
    let slowestBatchMs = 0;

    for (;;) {
      const startedAt = Date.now();
      const count = await this.settleOneBatch(run, cutoff, skippedMethods);
      const batchMs = Date.now() - startedAt;

      if (count === 0) break;

      batches += 1;
      claimed += count;
      slowestBatchMs = Math.max(slowestBatchMs, batchMs);

      // Under the cap means the claim exhausted what was ripe.
      if (count < CLAIM_LIMIT) break;
    }

    // `slowestBatchMs` is here so the next person sizing `CLAIM_LIMIT` or
    // `BATCH_TIMEOUT_MS` has a measurement instead of the guess that produced
    // the 5-second failure. It is the slowest batch rather than the mean
    // because the timeout applies per batch, so the worst one is the only one
    // that can breach it.
    this.logger.log({
      msg: 'run settled',
      runId: run.id,
      merchantId: run.merchantId,
      batches,
      claimed,
      slowestBatchMs,
      batchTimeoutMs: BATCH_TIMEOUT_MS,
      // Only a `'*'` run skips anything: the methods its merchant has a policy
      // of its own for, which that policy's runs settle instead.
      ...(skippedMethods.length > 0 ? { skippedMethods } : {}),
    });

    return { batches, claimed };
  }

  /**
   * The methods a `'*'` run must leave alone: those its merchant has a policy
   * of their own for, in force at `now`. Empty for any other run.
   *
   * **Why (B14, D34).** A `'*'` policy in `INSTANT`, `FIXED_DELAY` or
   * `SCHEDULED` gets one run with `paymentMethodName = '*'`, and its claim used
   * to take ripe purchases on every method. A method with its own policy still
   * got its own runs, so whichever run reached a purchase first settled it,
   * under that run's terms. A `'*'` `INSTANT` merchant with a `QRIS` delay was
   * paid for QRIS within ten minutes: the early payout this whole design exists
   * to prevent. `resolveCutoff` already picks the most specific policy for a
   * method run; this makes the `'*'` run respect the same rule.
   *
   * The same in-force test as `resolveCutoff`, at the same `now`. A policy
   * that has not started yet, has ended or is retired does not count, so the
   * `'*'` run keeps settling that method until the method's own terms apply,
   * and again after they stop.
   *
   * A method left alone here waits for its own policy's runs. If those never
   * come (say, `FOLLOW_UPSTREAM` with no window), its purchases wait too, and
   * show in the "money waiting that should have moved" query. That is the
   * method's own terms winning, not a new failure.
   */
  private async methodsWithOwnPolicy(
    run: SettlementRunTarget,
    now: Date,
  ): Promise<string[]> {
    if (run.paymentMethodName !== '*') return [];

    const policies = await this.prismaMaster.merchantSettlementPolicy.findMany({
      where: {
        merchantId: run.merchantId,
        paymentMethodName: { not: '*' },
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        deletedAt: null,
      },
      select: { paymentMethodName: true },
      distinct: ['paymentMethodName'],
      orderBy: { paymentMethodName: 'asc' },
    });

    return policies.map((policy) => policy.paymentMethodName);
  }

  /**
   * One batch: claim, post the movements, record the totals. One transaction.
   *
   * The ordering is forced and worth stating, because the obvious reading of
   * Step 10 is impossible: the claim writes `batchSettlementId`, so the batch
   * row has to exist before the claim can name it. Insert it with zero totals,
   * claim against its id, then correct the totals once they are known. Nothing
   * outside this transaction ever observes the zero state.
   *
   * The transaction options are not decoration - see `BATCH_TIMEOUT_MS`. With
   * Prisma's defaults a full batch cannot commit at all.
   */
  private async settleOneBatch(
    run: SettlementRunTarget,
    cutoff: Date,
    skippedMethods: readonly string[],
  ): Promise<number> {
    return this.prismaMaster.$transaction(
      async (tx) => {
        const batch = await tx.settlementBatch.create({
          data: { runId: run.id },
          select: { id: true },
        });

        const rows = await this.claimBatch(
          tx,
          run,
          cutoff,
          batch.id,
          skippedMethods,
        );

        if (rows.length === 0) {
          // Returning from inside `$transaction` COMMITS - it does not roll back.
          // Without this delete, every quiet tick would leave a zero-row batch,
          // and most ticks are quiet.
          await tx.settlementBatch.delete({ where: { id: batch.id } });

          return 0;
        }

        const fees = await this.feeLegsByPurchase(tx, rows);

        let gross = new Decimal(0);
        let net = new Decimal(0);

        for (const row of rows) {
          const movement = this.buildSettlementMovement(
            run,
            row,
            batch.id,
            fees,
          );
          await this.balanceService.post(tx, movement);

          gross = gross.plus(row.nominal);
          net = net.plus(row.netNominal);
        }

        const paidAts = rows.map((row) => row.paidAt.getTime());

        await tx.settlementBatch.update({
          where: { id: batch.id },
          data: {
            transactionCount: rows.length,
            grossAmount: gross,
            netAmount: net,
            // Everything the holders did not receive: provider cut plus the
            // merchant's own fee. Derived rather than summed from the detail
            // rows, so it cannot disagree with the two totals beside it.
            feeAmount: gross.minus(net),
            // Descriptive, derived from what was claimed. Never used to select -
            // the claim selects on `batchSettlementId IS NULL`, never a range.
            sweptFrom: new Date(Math.min(...paidAts)),
            sweptTo: new Date(Math.max(...paidAts)),
          },
        });

        return rows.length;
      },
      { timeout: BATCH_TIMEOUT_MS, maxWait: BATCH_MAX_WAIT_MS },
    );
  }

  /**
   * Take up to `CLAIM_LIMIT` ripe purchases for this merchant, atomically.
   *
   * Raw SQL because the whole point is one statement: selecting candidates and
   * then updating them from JavaScript reopens the window two pods could both
   * pass through.
   *
   * Five things in here are deliberate:
   *
   * - **Every identifier is quoted.** No `@map` in this repo, so the table is
   *   `"PurchaseTransaction"` with camelCase columns, and Postgres folds
   *   anything unquoted to lower case.
   * - **Amounts come back as `text`.** `::text` with a quoted alias, parsed into
   *   `Decimal` here, rather than trusting how the driver renders `numeric`.
   * - **`updatedAt` / `updatedBy` are set by hand.** `PurchaseTransaction` is in
   *   `AUDITED_MODELS`, but the audit extension hooks the model API and cannot
   *   see raw SQL, so without this the claim would leave both stale.
   * - **A purchase with no fee detail is not claimed.** `PAYIN_CAPTURED`
   *   credited such a purchase's *gross* to the merchant, with no internal or
   *   agent legs, so settling it from the fee rows would move an amount that
   *   was never in `PENDING`. Leaving it unclaimed delays that merchant; the
   *   alternative over-credits them, and an over-credit can be withdrawn.
   * - **A `'*'` run skips `skippedMethods`,** the methods with a policy of
   *   their own (`methodsWithOwnPolicy`). For any other run the list is empty,
   *   and `<> ALL` of an empty array is true, so nothing changes.
   */
  private async claimBatch(
    tx: BalanceTx,
    run: SettlementRunTarget,
    cutoff: Date,
    batchId: number,
    skippedMethods: readonly string[],
  ): Promise<ClaimedRow[]> {
    const rows = await tx.$queryRaw<ClaimedRow[]>`
      UPDATE "transaction"."PurchaseTransaction"
      SET "batchSettlementId" = ${batchId},
          "settlementAt"      = now(),
          "updatedAt"         = now(),
          "updatedBy"         = ${SETTLEMENT_RUNNER_USER_ID}
      WHERE "id" IN (
        SELECT p."id"
        FROM "transaction"."PurchaseTransaction" p
        WHERE p."merchantId" = ${run.merchantId}
          AND p."status" = 'SUCCESS'
          AND p."batchSettlementId" IS NULL
          AND p."deletedAt" IS NULL
          AND p."paidAt" < ${cutoff}
          AND (${run.paymentMethodName} = '*'
              OR p."paymentMethodName" = ${run.paymentMethodName})
          AND p."paymentMethodName" <> ALL(${[...skippedMethods]}::text[])
          AND EXISTS (
            SELECT 1 FROM "transaction"."PurchaseFeeDetail" fd
            WHERE fd."purchaseId" = p."id" AND fd."deletedAt" IS NULL
          )
        ORDER BY p."paidAt"
        LIMIT ${CLAIM_LIMIT}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING "id",
                "paidAt",
                "nominal"::text    AS "nominal",
                "netNominal"::text AS "netNominal"
    `;

    return rows;
  }

  /**
   * The internal and agent legs for each claimed purchase, from the fee rows
   * written when the payment was captured.
   *
   * **The merchant is not in here.** A `MERCHANT` fee row holds the fee
   * *charged* to the merchant, not what they received - that is
   * `PurchaseTransaction.netNominal`, which is what `PAYIN_CAPTURED` credited.
   * Reading the merchant's share from the fee rows would move the wrong amount
   * and leave a residue in `PENDING` forever.
   *
   * **`PROVIDER` rows get no leg either.** MotionPay deducts their cut upstream,
   * so it never landed in a balance we track.
   */
  private async feeLegsByPurchase(
    tx: BalanceTx,
    rows: readonly ClaimedRow[],
  ): Promise<Map<number, { internal: Decimal; agents: Map<number, Decimal> }>> {
    const details = await tx.purchaseFeeDetail.findMany({
      where: {
        purchaseId: { in: rows.map((row) => row.id) },
        deletedAt: null,
        type: { in: [FeeTypeEnum.INTERNAL, FeeTypeEnum.AGENT] },
      },
      select: { purchaseId: true, type: true, agentId: true, nominal: true },
    });

    const byPurchase = new Map<
      number,
      { internal: Decimal; agents: Map<number, Decimal> }
    >();

    for (const row of rows) {
      byPurchase.set(row.id, { internal: new Decimal(0), agents: new Map() });
    }

    for (const detail of details) {
      const entry = byPurchase.get(detail.purchaseId);
      if (!entry) continue;

      const nominal = new Decimal(detail.nominal.toString());

      if (detail.type === FeeTypeEnum.INTERNAL) {
        entry.internal = entry.internal.plus(nominal);
        continue;
      }

      if (detail.agentId === null) {
        // An AGENT fee with nobody to credit. Refusing is the only safe answer:
        // crediting it to anyone else is inventing a recipient, and dropping it
        // silently leaves that much stranded in the agent's PENDING.
        throw new Error(
          `settlement: purchase ${detail.purchaseId} has an AGENT fee detail with no agentId.`,
        );
      }

      entry.agents.set(
        detail.agentId,
        (entry.agents.get(detail.agentId) ?? new Decimal(0)).plus(nominal),
      );
    }

    return byPurchase;
  }

  /**
   * One movement per purchase, moving every holder's share `PENDING` to
   * `AVAILABLE`.
   *
   * **One movement per purchase, not one per batch.** It is what makes
   * `BalanceEntry`'s unique key - `(holderType, holderId, bucket, reason,
   * sourceType, sourceId)` - a third line of defence: a second attempt to settle
   * purchase 123 hits `P2002` even if the run claim and the column claim were
   * both somehow bypassed. It is also what lets "what did settlement do to
   * purchase 123" stay one query.
   *
   * Two legs per holder, because `MERCHANT_SETTLED` is a transfer reason:
   * `libs/balance` asserts that such a movement nets to zero per holder, which
   * is exactly the claim that money only changed state.
   */
  private buildSettlementMovement(
    run: SettlementRunTarget,
    row: ClaimedRow,
    batchId: number,
    fees: Map<number, { internal: Decimal; agents: Map<number, Decimal> }>,
  ): BalanceMovement {
    const fee = fees.get(row.id);
    const legs: BalanceLeg[] = [];

    const transfer = (
      holderType: BalanceHolderTypeEnum,
      holderId: number,
      amount: Decimal,
    ): void => {
      if (amount.lessThanOrEqualTo(0)) return;

      legs.push(
        {
          holderType,
          holderId,
          amount,
          bucket: BalanceBucketEnum.PENDING,
          direction: BalanceDirectionEnum.DEBIT,
        },
        {
          holderType,
          holderId,
          amount,
          bucket: BalanceBucketEnum.AVAILABLE,
          direction: BalanceDirectionEnum.CREDIT,
        },
      );
    };

    // `run.merchantId`, never a merchant id echoed back from elsewhere.
    transfer(
      BalanceHolderTypeEnum.MERCHANT,
      run.merchantId,
      new Decimal(row.netNominal),
    );
    transfer(
      BalanceHolderTypeEnum.INTERNAL,
      INTERNAL_HOLDER_ID,
      fee?.internal ?? new Decimal(0),
    );

    for (const [agentId, amount] of fee?.agents ?? []) {
      transfer(BalanceHolderTypeEnum.AGENT, agentId, amount);
    }

    return {
      reason: BalanceReasonEnum.MERCHANT_SETTLED,
      sourceType: BalanceSourceTypeEnum.PURCHASE,
      sourceId: row.id,
      batchId,
      createdBy: SETTLEMENT_RUNNER_USER_ID,
      legs,
    };
  }

  /**
   * The `paidAt` cutoff for this run, or `null` when nothing is ripe.
   *
   * Resolved once per run rather than per purchase: the claim filters thousands
   * of rows with one comparison, so the policy has to collapse into a single
   * timestamp first. `settlementCutoff` is proven against `isEligible` for
   * every mode, so the two cannot disagree in the generous direction.
   */
  private async resolveCutoff(
    run: SettlementRunTarget,
    now: Date,
  ): Promise<Date | null> {
    const policy = await this.prismaMaster.merchantSettlementPolicy.findFirst({
      where: {
        merchantId: run.merchantId,
        paymentMethodName: { in: [run.paymentMethodName, '*'] },
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        deletedAt: null,
      },
      // Most specific first, then most recently effective. `'*'` sorts below
      // every upper-case method name, so descending puts an exact method match
      // ahead of the '*' default.
      orderBy: [{ paymentMethodName: 'desc' }, { effectiveFrom: 'desc' }],
    });

    if (!policy) {
      this.logger.warn({
        msg: 'no policy in force; skipping rather than assuming terms',
        runId: run.id,
        merchantId: run.merchantId,
      });

      return null;
    }

    const window = await this.resolveWindow(run, policy.mode, now);

    return settlementCutoff(policy, now, window ?? undefined);
  }

  /**
   * The upstream window for this run's payment method, when the policy needs
   * one.
   *
   * **Known limitation.** `SettlementRun` carries a payment method but no
   * provider, while windows are keyed by both - so this matches on method
   * alone. That is unambiguous today because MotionPay is the only integrated
   * upstream. The moment a second provider serves the same method, one run
   * cannot express two cutoffs, and this refuses rather than silently picking
   * one. Fixing it properly means the enqueuer resolving a provider per run.
   */
  private async resolveWindow(
    run: SettlementRunTarget,
    mode: string,
    now: Date,
  ) {
    if (mode !== 'FOLLOW_UPSTREAM') return null;

    if (run.paymentMethodName === '*') {
      throw new Error(
        `settlement: run ${run.id} is FOLLOW_UPSTREAM on '*', which cannot resolve ` +
          'to one window - a provider settles each method on its own schedule. ' +
          'The enqueuer must fan a FOLLOW_UPSTREAM policy out into one run per method.',
      );
    }

    const windows = await this.prismaMaster.upstreamSettlementWindow.findMany({
      where: {
        paymentMethodName: run.paymentMethodName,
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        deletedAt: null,
      },
    });

    if (windows.length === 0) {
      this.logger.warn({
        msg: 'no upstream window seeded for this method; skipping',
        runId: run.id,
        paymentMethodName: run.paymentMethodName,
      });

      return null;
    }

    if (windows.length > 1) {
      throw new Error(
        `settlement: ${windows.length} upstream windows match method ` +
          `${run.paymentMethodName}; one run cannot carry two cutoffs. ` +
          'Resolve a provider per run before settling this method.',
      );
    }

    return windows[0];
  }
}
