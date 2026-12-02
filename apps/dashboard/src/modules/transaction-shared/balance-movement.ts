import {
  BalanceBucketEnum,
  BalanceDirectionEnum,
  BalanceHolderTypeEnum,
  BalanceMovement,
  BalanceReasonEnum,
  BalanceSourceTypeEnum,
  buildPayoutCompleted,
  buildPayoutFailed,
  feeCreditLegs,
  PayoutHolder,
} from '@app/balance';
import { FeeTypeEnum } from '@app/microservice';
import Decimal from 'decimal.js';

/**
 * Thrown by the fee legs for a fee row that cannot become a leg. It lives in
 * `@app/balance` with the payout builders since B10, and is re-exported here
 * so existing imports keep working.
 */
export { BalanceMovementError } from '@app/balance';

/** Whose balance a top-up or withdrawal moves. */
export type BalanceHolder = PayoutHolder;

/** Just enough of a `*FeeDetail` row to build the fee legs from. */
export type FeeDetailLegSource = {
  type: FeeTypeEnum;
  /** A Prisma Decimal, or anything else `Decimal` reads. */
  nominal: Decimal.Value | { toString(): string };
  agentId: number | null;
};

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
 * when it asked. The fee legs follow the shared rules in `feeCreditLegs`.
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
      ...feeCreditLegs(params.feeDetails),
    ],
  };
}

/**
 * A withdrawal paid out: consume the holder's reservation, and credit the fees
 * it earned. A disbursement's `PAYOUT_COMPLETED`, with `sourceType: WITHDRAW`;
 * see `buildPayoutCompleted` in `@app/balance`.
 */
export function buildWithdrawCompleted(params: {
  withdrawId: number;
  holder: BalanceHolder;
  netNominal: Decimal;
  feeDetails: FeeDetailLegSource[];
  createdBy: number;
}): BalanceMovement {
  return buildPayoutCompleted({
    sourceType: BalanceSourceTypeEnum.WITHDRAW,
    sourceId: params.withdrawId,
    holder: params.holder,
    netNominal: params.netNominal,
    feeDetails: params.feeDetails,
    createdBy: params.createdBy,
  });
}

/**
 * A withdrawal that will not be paid: give the reservation back, whole. A
 * disbursement's `PAYOUT_FAILED`, with `sourceType: WITHDRAW`; see
 * `buildPayoutFailed` in `@app/balance`.
 */
export function buildWithdrawReleased(params: {
  withdrawId: number;
  holder: BalanceHolder;
  netNominal: Decimal;
  createdBy: number;
}): BalanceMovement {
  return buildPayoutFailed({
    sourceType: BalanceSourceTypeEnum.WITHDRAW,
    sourceId: params.withdrawId,
    holder: params.holder,
    netNominal: params.netNominal,
    createdBy: params.createdBy,
  });
}
