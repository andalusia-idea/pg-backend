import { FeeTypeEnum } from '@app/microservice';
import Decimal from 'decimal.js';

/**
 * Which way the fees move relative to `nominal`.
 *
 * The one rule that differs between transaction types, and the one to get
 * right: backwards, every withdrawal leaks its fee to the holder.
 */
export const FeeDirection = {
  /** Money in (purchase, top-up): the fees come out of `nominal`. */
  DEDUCTED: 'DEDUCTED',
  /** Money out (disbursement, withdrawal): the fees go on top of `nominal`. */
  ADDED: 'ADDED',
} as const;
export type FeeDirection = (typeof FeeDirection)[keyof typeof FeeDirection];

/** A fixed amount plus a percentage of `nominal`, as fee config stores it. */
export type FeeRate = {
  fixed: Decimal.Value;
  /** 0-100, not 0-1. */
  percentage: Decimal.Value;
};

export const NO_FEE: FeeRate = { fixed: 0, percentage: 0 };

/** One agent's share of the agent cut, as `AgentShareholder` stores it. */
export type FeeShareholder = {
  agentId: number;
  /** 0-100: this agent's share of the agent cut, not of `nominal`. */
  percentage: Decimal.Value;
};

export type FeeSplitInput = {
  nominal: Decimal.Value;
  direction: FeeDirection;
  /** `BaseFee`: what the provider charges. */
  provider: FeeRate;
  /** `MerchantFee.feeInternal*`: the house's cut. */
  internal: FeeRate;
  /** `MerchantFee.feeAgent*`: the agents' cut, split by `shareholders`. */
  agent: FeeRate;
  shareholders: FeeShareholder[];
};

/** One party's cut, with the rate it came from. */
export type FeePart = {
  nominal: Decimal;
  fixed: Decimal;
  percentage: Decimal;
};

export type AgentFeePart = {
  agentId: number;
  nominal: Decimal;
  /** The agent's share of the agent cut, as configured. */
  percentage: Decimal;
};

export type FeeSplit = {
  nominal: Decimal;
  /**
   * What the holder is credited (`DEDUCTED`) or debited (`ADDED`). Always
   * exactly `nominal` minus or plus the provider, internal and agent parts.
   */
  netNominal: Decimal;
  /** `netNominal` as a percentage of `nominal`: the MERCHANT fee row's rate. */
  merchantPercentage: Decimal;
  provider: FeePart;
  internal: FeePart;
  agent: FeePart;
  /** Sums to exactly `agent.nominal`. Empty when the agent cut is zero. */
  agents: AgentFeePart[];
};

/** Fee rows store money at 2 places and percentages at 4. */
const MONEY_PLACES = 2;
const PERCENTAGE_PLACES = 4;

/**
 * `Decimal(8, 4)`, the width of every `*FeeDetail.feePercentage` column. A
 * MERCHANT row rate at or above this would overflow the column, which only
 * happens when fixed fees dwarf the amount.
 */
const PERCENTAGE_COLUMN_LIMIT = new Decimal(10_000);

const HUNDRED = new Decimal(100);

/**
 * A fee split that cannot be made. `field` says whose problem it is: the
 * caller's amount, or the fee configuration an admin owns.
 */
export class FeeSplitError extends Error {
  constructor(
    readonly field: 'nominal' | 'config',
    message: string,
  ) {
    super(message);
    this.name = 'FeeSplitError';
  }
}

/** Half-up to 2 places, the rounding every fee row is stored with. */
const toMoney = (value: Decimal): Decimal =>
  value.toDecimalPlaces(MONEY_PLACES, Decimal.ROUND_HALF_UP);

function partOf(nominal: Decimal, rate: FeeRate): FeePart {
  const fixed = new Decimal(rate.fixed);
  const percentage = new Decimal(rate.percentage);

  if (fixed.isNegative() || percentage.isNegative()) {
    throw new FeeSplitError('config', 'A fee rate cannot be negative');
  }

  return {
    nominal: toMoney(fixed.plus(nominal.times(percentage).dividedBy(HUNDRED))),
    fixed,
    percentage,
  };
}

/**
 * Split the agent cut between shareholders, so that the parts add up to the
 * cut exactly.
 *
 * Each share is rounded on its own, so the parts can miss the total by a cent
 * or two. Legacy, and `apps/config`'s calculators, leave that difference
 * unassigned. Here it goes to the largest shareholder (the lowest `agentId` on
 * a tie), so the agent legs posted on completion credit exactly what the
 * holder was charged for them. Otherwise a cent would be created or lost on
 * each transaction, and no balance check would catch it: entries and
 * snapshots would still agree with each other.
 */
function splitBetweenShareholders(
  agentCut: Decimal,
  shareholders: FeeShareholder[],
): AgentFeePart[] {
  if (agentCut.isZero()) return [];

  if (shareholders.length === 0) {
    throw new FeeSplitError(
      'config',
      'An agent fee is configured but the merchant has no agent shareholders to receive it',
    );
  }

  const ordered = [...shareholders]
    .map((s) => ({ agentId: s.agentId, percentage: new Decimal(s.percentage) }))
    .sort((a, b) => a.agentId - b.agentId);

  const total = ordered.reduce(
    (sum, s) => sum.plus(s.percentage),
    new Decimal(0),
  );
  if (!total.equals(HUNDRED)) {
    throw new FeeSplitError(
      'config',
      `The merchant's agent shares total ${total.toFixed()}%, not 100%`,
    );
  }

  const parts = ordered.map((s) => ({
    agentId: s.agentId,
    percentage: s.percentage,
    nominal: toMoney(agentCut.times(s.percentage).dividedBy(HUNDRED)),
  }));

  const residual = agentCut.minus(
    parts.reduce((sum, p) => sum.plus(p.nominal), new Decimal(0)),
  );

  if (!residual.isZero()) {
    const largest = parts.reduce((best, p) =>
      p.percentage.greaterThan(best.percentage) ? p : best,
    );
    largest.nominal = largest.nominal.plus(residual);
  }

  return parts;
}

/**
 * Split `nominal` into the provider's, the house's and the agents' cuts, and
 * the holder's net.
 *
 * The dashboard's own fee calculator, for the top-ups and withdrawals it
 * creates. The rule is the one `apps/config`'s calculators and legacy apply
 * (`docs/engine/legacy-microservices.md` §3), so the numbers agree with theirs:
 *
 * - each cut is `fixed + nominal × percentage / 100`, rounded half-up to 2
 *   places;
 * - the agent cut is split between the merchant's shareholders by share;
 * - `DEDUCTED`: `netNominal = nominal − provider − internal − agent`;
 * - `ADDED`: `netNominal = nominal + provider + internal + agent`.
 *
 * Two differences, both deliberate:
 * - every cut is rounded *before* `netNominal` is taken from them, so
 *   `netNominal` always equals `nominal` and the stored fee rows to the cent;
 * - the shareholders' parts add up to the agent cut exactly (see
 *   `splitBetweenShareholders`).
 *
 * Throws `FeeSplitError` when no sensible split exists. It never returns a
 * net of zero or less, which `BalanceService` would refuse anyway.
 */
export function splitFee(input: FeeSplitInput): FeeSplit {
  const nominal = new Decimal(input.nominal);

  if (!nominal.isFinite() || nominal.lessThanOrEqualTo(0)) {
    throw new FeeSplitError('nominal', 'nominal must be greater than 0');
  }
  if (nominal.decimalPlaces() > MONEY_PLACES) {
    throw new FeeSplitError(
      'nominal',
      `nominal has more than ${MONEY_PLACES} decimal places`,
    );
  }

  const provider = partOf(nominal, input.provider);
  const internal = partOf(nominal, input.internal);
  const agent = partOf(nominal, input.agent);
  const agents = splitBetweenShareholders(agent.nominal, input.shareholders);

  const fees = provider.nominal.plus(internal.nominal).plus(agent.nominal);
  const netNominal =
    input.direction === FeeDirection.DEDUCTED
      ? nominal.minus(fees)
      : nominal.plus(fees);

  if (netNominal.lessThanOrEqualTo(0)) {
    throw new FeeSplitError(
      'nominal',
      `nominal must be more than the fees it pays (${fees.toFixed(MONEY_PLACES)})`,
    );
  }

  const merchantPercentage = netNominal
    .times(HUNDRED)
    .dividedBy(nominal)
    .toDecimalPlaces(PERCENTAGE_PLACES, Decimal.ROUND_HALF_UP);

  if (merchantPercentage.greaterThanOrEqualTo(PERCENTAGE_COLUMN_LIMIT)) {
    throw new FeeSplitError(
      'nominal',
      `nominal is too small for its fees (${fees.toFixed(MONEY_PLACES)})`,
    );
  }

  return {
    nominal,
    netNominal,
    merchantPercentage,
    provider,
    internal,
    agent,
    agents,
  };
}

/** One `*FeeDetail` row, as `TopupFeeDetail` and `WithdrawFeeDetail` share. */
export type FeeDetailRow = {
  type: FeeTypeEnum;
  agentId?: number;
  nominal: string;
  feeFixed?: string;
  feePercentage: string;
  createdBy: number;
};

/**
 * The fee rows a split is stored as: one per party, agents itemised.
 *
 * The same rows, in the same order, as a disbursement writes
 * (`buildFeeDetails` in `apps/transaction`), so every listing reads them
 * alike. The MERCHANT row carries `netNominal` and its rate, not a fee.
 *
 * `createdBy` is set on every row because these go in as a nested create, and
 * the audit extension only stamps the top-level row.
 */
export function feeDetailRows(
  split: FeeSplit,
  createdBy: number,
): FeeDetailRow[] {
  const percentage = (value: Decimal) => value.toFixed(PERCENTAGE_PLACES);
  const money = (value: Decimal) => value.toFixed(MONEY_PLACES);

  return [
    {
      type: FeeTypeEnum.MERCHANT,
      nominal: money(split.netNominal),
      feePercentage: percentage(split.merchantPercentage),
      createdBy,
    },
    {
      type: FeeTypeEnum.PROVIDER,
      nominal: money(split.provider.nominal),
      feeFixed: money(split.provider.fixed),
      feePercentage: percentage(split.provider.percentage),
      createdBy,
    },
    {
      type: FeeTypeEnum.INTERNAL,
      nominal: money(split.internal.nominal),
      feeFixed: money(split.internal.fixed),
      feePercentage: percentage(split.internal.percentage),
      createdBy,
    },
    ...split.agents.map((agent) => ({
      type: FeeTypeEnum.AGENT,
      agentId: agent.agentId,
      nominal: money(agent.nominal),
      feePercentage: percentage(agent.percentage),
      createdBy,
    })),
  ];
}
