import Decimal from 'decimal.js';
import type { AgentFeeEachDto, FeeCalculationResultDto } from './dto';
import { FeeTypeEnum } from './microservice.enum';

/** A money or percentage column, as Prisma, Redis or a string hands it over. */
type DecimalLike = Decimal.Value | { toString(): string };

const toDecimal = (value: DecimalLike): Decimal =>
  value instanceof Decimal ? value : new Decimal(value.toString());

/** Everything a purchase's fee is computed from, already looked up. */
export type PurchaseFeeInput = {
  merchantId: number;
  providerName: string;
  nominal: DecimalLike;
  /** The provider's `BaseFee` for this method and `PURCHASE`. */
  baseFee: {
    feeProviderFixed: DecimalLike;
    feeProviderPercentage: DecimalLike;
  };
  /** The merchant's `MerchantFee` on that base fee. */
  merchantFee: {
    feeInternalFixed: DecimalLike;
    feeInternalPercentage: DecimalLike;
    feeAgentFixed: DecimalLike;
    feeAgentPercentage: DecimalLike;
  };
  /** The merchant's `AgentShareholder` rows. Read only when there is an agent cut. */
  shareholders: { agentId: number; percentagePerAgent: DecimalLike }[];
};

/**
 * A purchase's fee split: what the provider, the house and the agents take, and
 * what the merchant nets.
 *
 * **The one calculation for purchases.** `apps/config`'s `PurchaseFeeService`
 * answers `apps/transaction` with it when a QRIS callback settles a purchase,
 * and the dashboard uses it when an admin re-applies a stored callback (B9). So
 * the same purchase gets the same figures whichever path settles it.
 *
 * The arithmetic is `apps/config`'s, moved here unchanged:
 * - every cut is summed unrounded, and rounded to 2 places only in the answer;
 * - the merchant nets `nominal` minus the unrounded cuts;
 * - agents get a share only when the merchant fee has an agent cut, each one
 *   `percentagePerAgent` of that cut.
 *
 * So the rounded cuts and the rounded net can differ from `nominal` by a cent.
 * That is the existing behaviour, kept so both paths agree, not an invitation
 * to round differently here.
 */
export function calculatePurchaseFee(
  input: PurchaseFeeInput,
): FeeCalculationResultDto {
  const nominal = toDecimal(input.nominal);
  const providerFixed = toDecimal(input.baseFee.feeProviderFixed);
  const providerPercentage = toDecimal(input.baseFee.feeProviderPercentage);
  const internalFixed = toDecimal(input.merchantFee.feeInternalFixed);
  const internalPercentage = toDecimal(input.merchantFee.feeInternalPercentage);
  const agentFixed = toDecimal(input.merchantFee.feeAgentFixed);
  const agentPercentage = toDecimal(input.merchantFee.feeAgentPercentage);

  const feeProviderTotal = new Decimal(0)
    .plus(providerFixed)
    .plus(nominal.times(providerPercentage.dividedBy(100)));

  const feeInternalTotal = new Decimal(0)
    .plus(internalFixed)
    .plus(nominal.times(internalPercentage.dividedBy(100)));

  // A merchant with no agent cut has no agents to pay, whatever shareholders
  // are on file.
  const hasAgents = !agentFixed.isZero() || !agentPercentage.isZero();

  const feeAgentTotal = new Decimal(0)
    .plus(agentFixed)
    .plus(nominal.times(agentPercentage.dividedBy(100)));

  const agents: AgentFeeEachDto[] = hasAgents
    ? input.shareholders.map((shareholder) => {
        const share = toDecimal(shareholder.percentagePerAgent);
        return {
          agentId: shareholder.agentId,
          nominal: feeAgentTotal.times(share.dividedBy(100)).toFixed(2),
          feePercentage: share.toFixed(2),
        };
      })
    : [];

  const merchantNetAmount = nominal
    .minus(feeProviderTotal)
    .minus(feeInternalTotal)
    .minus(feeAgentTotal);
  const merchantPercentage = merchantNetAmount.dividedBy(nominal).times(100);

  return {
    providerFee: {
      name: input.providerName,
      nominal: feeProviderTotal.toFixed(2),
      feeFixed: providerFixed.toFixed(2),
      feePercentage: providerPercentage.toFixed(2),
    },
    internalFee: {
      nominal: feeInternalTotal.toFixed(2),
      feeFixed: internalFixed.toFixed(2),
      feePercentage: internalPercentage.toFixed(2),
    },
    agentFee: {
      nominal: feeAgentTotal.toFixed(2),
      feeFixed: agentFixed.toFixed(2),
      feePercentage: agentPercentage.toFixed(2),
      agents,
    },
    merchantFee: {
      merchantId: input.merchantId,
      netNominal: merchantNetAmount.toFixed(2),
      nominal: nominal.toFixed(2),
      feePercentage: merchantPercentage.toFixed(2),
    },
  } as FeeCalculationResultDto;
}

/** One `PurchaseFeeDetail` row, ready for a create. */
export type PurchaseFeeDetailRow = {
  type: FeeTypeEnum;
  agentId?: number;
  nominal: Decimal;
  feeFixed?: Decimal;
  feePercentage: Decimal;
  createdBy: number;
};

/**
 * The fee rows a purchase's split is stored as: one per party, agents
 * itemised, in this order. The rows `apps/transaction` writes when a callback
 * settles a purchase, and the dashboard when it re-applies one, so every
 * listing reads both alike.
 *
 * **The MERCHANT row carries the gross `nominal`** and the merchant's net as a
 * percentage, as purchases always have. (Top-ups and withdrawals put the net
 * there instead; `mapFeeDetails` in the dashboard reads both.)
 *
 * `createdBy` goes on every row: they are a nested create, which the audit
 * extensions don't stamp.
 */
export function purchaseFeeDetailRows(
  fee: FeeCalculationResultDto,
  createdBy: number,
): PurchaseFeeDetailRow[] {
  return [
    {
      createdBy,
      type: FeeTypeEnum.MERCHANT,
      nominal: new Decimal(fee.merchantFee.nominal),
      feePercentage: new Decimal(fee.merchantFee.feePercentage),
    },
    {
      createdBy,
      type: FeeTypeEnum.PROVIDER,
      nominal: new Decimal(fee.providerFee.nominal),
      feeFixed: new Decimal(fee.providerFee.feeFixed),
      feePercentage: new Decimal(fee.providerFee.feePercentage),
    },
    {
      createdBy,
      type: FeeTypeEnum.INTERNAL,
      nominal: new Decimal(fee.internalFee.nominal),
      feeFixed: new Decimal(fee.internalFee.feeFixed),
      feePercentage: new Decimal(fee.internalFee.feePercentage),
    },
    ...fee.agentFee.agents.map((agent) => ({
      createdBy,
      type: FeeTypeEnum.AGENT,
      agentId: agent.agentId,
      nominal: new Decimal(agent.nominal),
      feePercentage: new Decimal(agent.feePercentage),
    })),
  ];
}
