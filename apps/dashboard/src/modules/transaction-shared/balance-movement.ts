import {
  BalanceBucketEnum,
  BalanceDirectionEnum,
  BalanceHolderTypeEnum,
  BalanceLeg,
  BalanceMovement,
  BalanceReasonEnum,
  BalanceSourceTypeEnum,
  INTERNAL_HOLDER_ID,
} from '@app/balance';
import { FeeTypeEnum } from '@app/microservice';
import Decimal from 'decimal.js';

/** Whose balance a top-up or withdrawal moves. */
export type BalanceHolder = {
  holderType:
    typeof BalanceHolderTypeEnum.MERCHANT | typeof BalanceHolderTypeEnum.AGENT;
  holderId: number;
};

/** Just enough of a `*FeeDetail` row to build the fee legs from. */
export type FeeDetailLegSource = {
  type: FeeTypeEnum;
  /** A Prisma Decimal, or anything else `Decimal` reads. */
  nominal: Decimal.Value | { toString(): string };
  agentId: number | null;
};

/**
 * A fee row that cannot become a leg. Thrown before anything is posted, so the
 * transaction rolls back with the status change.
 */
export class BalanceMovementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BalanceMovementError';
  }
}

const toDecimal = (value: FeeDetailLegSource['nominal']): Decimal =>
  new Decimal(String(value));

/**
 * The house's and the agents' cuts, as AVAILABLE credits.
 *
 * - MERCHANT and PROVIDER rows get no leg. The MERCHANT row is the holder's own
 *   line, posted separately by the caller. The provider keeps its fee, and it
 *   never reaches a balance we track - the same rule as a pay-in or a
 *   disbursement.
 * - A cut of exactly zero gets no leg: `BalanceService` refuses a zero amount,
 *   and a 0% shareholder or a zero internal fee is configuration, not an error.
 * - An AGENT row with no `agentId` cannot be credited to anyone, so it fails
 *   loudly whatever it is worth.
 */
function feeLegs(feeDetails: FeeDetailLegSource[]): BalanceLeg[] {
  const legs: BalanceLeg[] = [];

  for (const feeDetail of feeDetails) {
    if (feeDetail.type === FeeTypeEnum.INTERNAL) {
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

    if (feeDetail.type === FeeTypeEnum.AGENT) {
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
 * An approved top-up: credit the merchant its net, and the house and agents
 * their cuts.
 *
 * ```
 * MERCHANT | AVAILABLE | CREDIT | netNominal
 * INTERNAL | AVAILABLE | CREDIT | internal fee
 * AGENT    | AVAILABLE | CREDIT | agent fee      (one per agent)
 * ```
 *
 * **AVAILABLE, not PENDING.** PENDING means "waiting for an upstream to
 * settle". An admin approves a top-up after seeing the money arrive in the
 * house's account, so there is nothing left to wait for. It would also
 * strand there: the settlement batch claims purchases, never top-ups.
 *
 * `netNominal` comes from the top-up row, the figure the merchant was shown
 * when it asked.
 */
export function buildTopupApproved(params: {
  topupId: number;
  merchantId: number;
  netNominal: Decimal;
  feeDetails: FeeDetailLegSource[];
  createdBy: number;
}): BalanceMovement {
  return {
    reason: BalanceReasonEnum.TOPUP_APPROVED,
    sourceType: BalanceSourceTypeEnum.TOPUP,
    sourceId: params.topupId,
    createdBy: params.createdBy,
    legs: [
      {
        holderType: BalanceHolderTypeEnum.MERCHANT,
        holderId: params.merchantId,
        bucket: BalanceBucketEnum.AVAILABLE,
        direction: BalanceDirectionEnum.CREDIT,
        amount: params.netNominal,
      },
      ...feeLegs(params.feeDetails),
    ],
  };
}

/**
 * A withdrawal paid out: consume the holder's reservation, and credit the fees
 * it earned.
 *
 * ```
 * HOLDER   | RESERVED  | DEBIT  | netNominal
 * INTERNAL | AVAILABLE | CREDIT | internal fee
 * AGENT    | AVAILABLE | CREDIT | agent fee      (one per agent)
 * ```
 *
 * The same shape as a disbursement's `PAYOUT_COMPLETED`
 * (`apps/transaction/.../disbursement-common.service.ts`). The fees are
 * credited on completion, not at reservation: they are earned only by a payout
 * that happens, so a rejection has nothing to reverse.
 *
 * `netNominal` must be the row's, the exact amount `reserve()` moved into
 * RESERVED. Anything else leaves a residue in that bucket for good.
 */
export function buildWithdrawCompleted(params: {
  withdrawId: number;
  holder: BalanceHolder;
  netNominal: Decimal;
  feeDetails: FeeDetailLegSource[];
  createdBy: number;
}): BalanceMovement {
  return {
    reason: BalanceReasonEnum.PAYOUT_COMPLETED,
    sourceType: BalanceSourceTypeEnum.WITHDRAW,
    sourceId: params.withdrawId,
    createdBy: params.createdBy,
    legs: [
      {
        ...params.holder,
        bucket: BalanceBucketEnum.RESERVED,
        direction: BalanceDirectionEnum.DEBIT,
        amount: params.netNominal,
      },
      ...feeLegs(params.feeDetails),
    ],
  };
}

/**
 * A withdrawal that will not be paid: give the reservation back, whole.
 *
 * ```
 * HOLDER | RESERVED  | DEBIT  | netNominal
 * HOLDER | AVAILABLE | CREDIT | netNominal
 * ```
 *
 * No fee legs, since nothing was credited at reservation. `PAYOUT_FAILED` is a
 * transfer reason, so `post()` checks that the two legs net to zero.
 */
export function buildWithdrawReleased(params: {
  withdrawId: number;
  holder: BalanceHolder;
  netNominal: Decimal;
  createdBy: number;
}): BalanceMovement {
  return {
    reason: BalanceReasonEnum.PAYOUT_FAILED,
    sourceType: BalanceSourceTypeEnum.WITHDRAW,
    sourceId: params.withdrawId,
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
