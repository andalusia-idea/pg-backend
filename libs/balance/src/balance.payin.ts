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
 * The parts of a purchase's fee split the payin legs are built from: the shape
 * of `FeeCalculationResultDto` in `@app/microservice`, spelled out so this
 * library keeps no dependency on it.
 */
export type PayinFeeSource = {
  merchantFee: { netNominal: Decimal.Value };
  internalFee: { nominal: Decimal.Value };
  agentFee: { agents: { agentId: number; nominal: Decimal.Value }[] };
};

/**
 * `PAYIN_CAPTURED`: a paid purchase credits each holder's PENDING bucket with
 * their share. Settlement later moves it to AVAILABLE.
 *
 * Built in one place because two senders use it: `apps/transaction`, when a
 * provider's QRIS callback settles a purchase, and the dashboard, when an admin
 * re-applies a stored callback (B9). The same purchase must move the same money
 * whichever records it.
 *
 * - **With a fee split:** the merchant gets its net, the house its internal
 *   cut, each agent its share. The provider's cut gets no leg: the provider
 *   keeps it upstream, so it never lands in a balance we track.
 * - **Without one** (only `apps/transaction`, when the fee lookup failed): the
 *   merchant is credited the gross, and settlement then never claims the
 *   purchase, since it has no fee rows.
 * - **A share of exactly zero gets no leg.** `post()` refuses a zero leg, and a
 *   0% shareholder or a zero internal fee is configuration, not a fault. So the
 *   movement can come back with no legs at all, when a fixed provider fee
 *   swallows the whole amount; the caller decides what to do with that, since
 *   `post()` refuses an empty movement too.
 *
 * `merchantId` is the purchase row's, never an id echoed back by the fee
 * service: trusting the echo would let a disagreement pay the wrong merchant.
 */
export function buildPayinCaptured(params: {
  purchaseId: number;
  merchantId: number;
  grossNominal: Decimal.Value | { toString(): string };
  fee: PayinFeeSource | null;
  createdBy: number;
}): BalanceMovement {
  const { purchaseId, merchantId, fee, createdBy } = params;
  const legs: BalanceLeg[] = [];

  const credit = (
    holderType: BalanceHolderTypeEnum,
    holderId: number,
    amount: Decimal,
  ): void => {
    if (amount.isZero()) return;

    legs.push({
      holderType,
      holderId,
      amount,
      bucket: BalanceBucketEnum.PENDING,
      direction: BalanceDirectionEnum.CREDIT,
    });
  };

  if (fee) {
    credit(
      BalanceHolderTypeEnum.MERCHANT,
      merchantId,
      new Decimal(fee.merchantFee.netNominal),
    );
    credit(
      BalanceHolderTypeEnum.INTERNAL,
      INTERNAL_HOLDER_ID,
      new Decimal(fee.internalFee.nominal),
    );
    for (const agent of fee.agentFee.agents) {
      credit(
        BalanceHolderTypeEnum.AGENT,
        agent.agentId,
        new Decimal(agent.nominal),
      );
    }
  } else {
    credit(
      BalanceHolderTypeEnum.MERCHANT,
      merchantId,
      new Decimal(params.grossNominal.toString()),
    );
  }

  return {
    reason: BalanceReasonEnum.PAYIN_CAPTURED,
    sourceType: BalanceSourceTypeEnum.PURCHASE,
    sourceId: purchaseId,
    createdBy,
    legs,
  };
}
