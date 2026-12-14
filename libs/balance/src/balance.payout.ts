import Decimal from 'decimal.js';
import { INTERNAL_HOLDER_ID } from './balance.constant';
import {
  BalanceBucketEnum,
  BalanceDirectionEnum,
  BalanceHolderTypeEnum,
  BalanceReasonEnum,
  BalanceSourceTypeEnum,
} from './balance.enum';
import type { BalanceLeg, BalanceMovement } from './balance.movement';

/**
 * The balance effect of a payout's outcome, built in one place.
 *
 * Three senders use these: `apps/transaction`, when a provider callback or a
 * failed create settles a disbursement; the dashboard, when an admin approves
 * or rejects a withdrawal; and the dashboard again, when an admin resolves a
 * disbursement stuck in PENDING (B10). The same outcome must move the same
 * money whoever records it, so none of them builds the legs itself.
 */

/** Whose reservation a payout consumes or gives back. */
export type PayoutHolder = {
  holderType:
    typeof BalanceHolderTypeEnum.MERCHANT | typeof BalanceHolderTypeEnum.AGENT;
  holderId: number;
};

/** The transactions that reserve money before they pay it out. */
export type PayoutSourceType =
  | typeof BalanceSourceTypeEnum.DISBURSEMENT
  | typeof BalanceSourceTypeEnum.WITHDRAW;

/**
 * The fee types the legs are built from: the values of `FeeTypeEnum` in
 * `@app/microservice`, spelled out so this library keeps no dependency on it.
 */
export const PAYOUT_FEE_TYPE = {
  INTERNAL: 'INTERNAL',
  AGENT: 'AGENT',
} as const;

/** Just enough of a `*FeeDetail` row to build a fee leg from. */
export type FeeCreditSource = {
  /** A `FeeTypeEnum` value. MERCHANT and PROVIDER rows get no leg. */
  type: string;
  /** A Prisma Decimal, or anything else `decimal.js` reads. */
  nominal: Decimal.Value | { toString(): string };
  agentId: number | null;
};

/**
 * A fee row that cannot become a leg. Thrown before anything is posted, so the
 * caller's transaction rolls back with the status change it was part of.
 */
export class BalanceMovementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BalanceMovementError';
  }
}

const toDecimal = (value: FeeCreditSource['nominal']): Decimal =>
  new Decimal(String(value));

/**
 * The house's and the agents' cuts, as AVAILABLE credits.
 *
 * - MERCHANT and PROVIDER rows get no leg. The MERCHANT row is the holder's
 *   own line, posted by the caller. The provider keeps its fee, and it never
 *   reaches a balance we track.
 * - A cut of exactly zero gets no leg: `BalanceService` refuses a zero amount,
 *   and a 0% shareholder or a zero internal fee is configuration, not an
 *   error.
 * - An AGENT row with no `agentId` cannot be credited to anyone, so it fails
 *   loudly whatever it is worth. Checked before the zero skip, because a fee
 *   row with no agent is a defect worth seeing either way.
 *
 * **AVAILABLE, not PENDING.** PENDING models "waiting for an upstream to
 * settle". These fees come out of money that was already settled, and the
 * settlement batch claims purchases only, so in PENDING they would strand.
 */
export function feeCreditLegs(feeDetails: FeeCreditSource[]): BalanceLeg[] {
  const legs: BalanceLeg[] = [];

  for (const feeDetail of feeDetails) {
    if (feeDetail.type === PAYOUT_FEE_TYPE.INTERNAL) {
      const amount = toDecimal(feeDetail.nominal);
      if (amount.isZero()) continue;
      legs.push({
        holderType: BalanceHolderTypeEnum.INTERNAL,
        holderId: INTERNAL_HOLDER_ID,
        bucket: BalanceBucketEnum.AVAILABLE,
        direction: BalanceDirectionEnum.CREDIT,
        amount,
      });
    }

    if (feeDetail.type === PAYOUT_FEE_TYPE.AGENT) {
      if (feeDetail.agentId === null) {
        throw new BalanceMovementError(
          'An agent fee row has no agentId, so it cannot be credited',
        );
      }
      const amount = toDecimal(feeDetail.nominal);
      if (amount.isZero()) continue;
      legs.push({
        holderType: BalanceHolderTypeEnum.AGENT,
        holderId: feeDetail.agentId,
        bucket: BalanceBucketEnum.AVAILABLE,
        direction: BalanceDirectionEnum.CREDIT,
        amount,
      });
    }
  }

  return legs;
}

/**
 * The payout happened: consume the holder's reservation, and credit the fees
 * it earned.
 *
 * ```
 * HOLDER   | RESERVED  | DEBIT  | netNominal
 * INTERNAL | AVAILABLE | CREDIT | internal fee
 * AGENT    | AVAILABLE | CREDIT | agent fee      (one per agent)
 * ```
 *
 * **`netNominal` must be the row's,** the exact amount `reserve()` moved into
 * RESERVED. A recomputed figure leaves a residue in that bucket for good, and
 * the nightly check cannot see it, because entries and snapshot still agree.
 *
 * The fees are credited now, not at reservation: they are earned only by a
 * payout that happens, so a failed one has nothing to reverse. Net across the
 * holders is `-(nominal + providerFee)`, exactly the money that left.
 */
export function buildPayoutCompleted(params: {
  sourceType: PayoutSourceType;
  sourceId: number;
  holder: PayoutHolder;
  netNominal: Decimal;
  feeDetails: FeeCreditSource[];
  createdBy: number;
}): BalanceMovement {
  return {
    reason: BalanceReasonEnum.PAYOUT_COMPLETED,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    createdBy: params.createdBy,
    legs: [
      {
        ...params.holder,
        bucket: BalanceBucketEnum.RESERVED,
        direction: BalanceDirectionEnum.DEBIT,
        amount: params.netNominal,
      },
      ...feeCreditLegs(params.feeDetails),
    ],
  };
}

/**
 * The payout did not happen: give the reservation back, whole.
 *
 * ```
 * HOLDER | RESERVED  | DEBIT  | netNominal
 * HOLDER | AVAILABLE | CREDIT | netNominal
 * ```
 *
 * No fee legs, since nothing was credited at reservation. `PAYOUT_FAILED` is a
 * transfer reason, so `post()` checks that the two legs net to zero.
 */
export function buildPayoutFailed(params: {
  sourceType: PayoutSourceType;
  sourceId: number;
  holder: PayoutHolder;
  netNominal: Decimal;
  createdBy: number;
}): BalanceMovement {
  return {
    reason: BalanceReasonEnum.PAYOUT_FAILED,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    createdBy: params.createdBy,
    legs: [
      {
        ...params.holder,
        bucket: BalanceBucketEnum.RESERVED,
        direction: BalanceDirectionEnum.DEBIT,
        amount: params.netNominal,
      },
      {
        ...params.holder,
        bucket: BalanceBucketEnum.AVAILABLE,
        direction: BalanceDirectionEnum.CREDIT,
        amount: params.netNominal,
      },
    ],
  };
}
