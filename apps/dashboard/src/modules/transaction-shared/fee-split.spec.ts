import { FeeTypeEnum } from '@app/microservice';
import Decimal from 'decimal.js';
import {
  feeDetailRows,
  FeeDirection,
  FeeSplitError,
  FeeSplitInput,
  NO_FEE,
  splitFee,
} from './fee-split';

/**
 * The dashboard's fee split, for the top-ups and withdrawals it creates.
 *
 * What matters most is the direction - fees out of `nominal` for money in, on
 * top of it for money out - and that every number adds up to the cent, since
 * these become balance movements that nothing downstream re-checks.
 */
describe('splitFee', () => {
  const base: FeeSplitInput = {
    nominal: '100000',
    direction: FeeDirection.DEDUCTED,
    provider: NO_FEE,
    internal: NO_FEE,
    agent: NO_FEE,
    shareholders: [],
  };

  const money = (value: Decimal) => value.toFixed(2);

  it('takes the fees out of nominal for money in', () => {
    const split = splitFee({
      ...base,
      provider: { fixed: 0, percentage: '0.8' },
      internal: { fixed: 1000, percentage: 0 },
      agent: { fixed: 500, percentage: 0 },
      shareholders: [{ agentId: 7, percentage: 100 }],
    });

    expect(money(split.provider.nominal)).toBe('800.00');
    expect(money(split.internal.nominal)).toBe('1000.00');
    expect(money(split.agent.nominal)).toBe('500.00');
    expect(money(split.netNominal)).toBe('97700.00');
    expect(split.merchantPercentage.toFixed(4)).toBe('97.7000');
    expect(split.agents).toEqual([
      { agentId: 7, percentage: new Decimal(100), nominal: new Decimal(500) },
    ]);
  });

  it('adds the fees on top of nominal for money out', () => {
    const split = splitFee({
      ...base,
      nominal: '50000',
      direction: FeeDirection.ADDED,
      provider: { fixed: 500, percentage: 0 },
      internal: { fixed: 150, percentage: 0 },
      agent: { fixed: 50, percentage: 0 },
      shareholders: [
        { agentId: 2, percentage: 70 },
        { agentId: 1, percentage: 30 },
      ],
    });

    expect(money(split.netNominal)).toBe('50700.00');
    // Ordered by agentId, whatever order the rows came in.
    expect(split.agents.map((a) => [a.agentId, money(a.nominal)])).toEqual([
      [1, '15.00'],
      [2, '35.00'],
    ]);
  });

  it('rounds each cut half-up to the cent before taking the net', () => {
    const split = splitFee({
      ...base,
      nominal: '12345.67',
      provider: { fixed: 0, percentage: '0.8' }, // 98.76536
      internal: { fixed: 0, percentage: '0.4' }, // 49.38268
    });

    expect(money(split.provider.nominal)).toBe('98.77');
    expect(money(split.internal.nominal)).toBe('49.38');
    // Exactly nominal minus the rounded cuts, so it matches the fee rows.
    expect(money(split.netNominal)).toBe('12197.52');
  });

  it("gives the shareholders' rounding residual to the largest share", () => {
    const split = splitFee({
      ...base,
      agent: { fixed: '0.10', percentage: 0 },
      shareholders: [
        { agentId: 1, percentage: '33.3333' },
        { agentId: 2, percentage: '33.3334' },
        { agentId: 3, percentage: '33.3333' },
      ],
    });

    // Each rounds to 0.03, three of them 0.09; the missing cent goes to agent 2.
    expect(split.agents.map((a) => [a.agentId, money(a.nominal)])).toEqual([
      [1, '0.03'],
      [2, '0.04'],
      [3, '0.03'],
    ]);
    const total = split.agents.reduce(
      (sum, a) => sum.plus(a.nominal),
      new Decimal(0),
    );
    expect(total.equals(split.agent.nominal)).toBe(true);
  });

  it('lists no agents when the agent cut is zero', () => {
    const split = splitFee({
      ...base,
      shareholders: [{ agentId: 1, percentage: 100 }],
    });

    expect(split.agents).toEqual([]);
    expect(money(split.netNominal)).toBe('100000.00');
  });

  describe('refuses', () => {
    const expectRefused = (
      input: FeeSplitInput,
      field: 'nominal' | 'config',
    ) => {
      let caught: unknown;
      try {
        splitFee(input);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(FeeSplitError);
      expect((caught as FeeSplitError).field).toBe(field);
    };

    it('a nominal of zero', () => {
      expectRefused({ ...base, nominal: '0' }, 'nominal');
    });

    it('a nominal finer than a cent', () => {
      expectRefused({ ...base, nominal: '10.005' }, 'nominal');
    });

    it('a top-up the fees would swallow', () => {
      expectRefused(
        { ...base, nominal: '1000', internal: { fixed: 1000, percentage: 0 } },
        'nominal',
      );
    });

    it('a withdrawal whose fees dwarf it past the rate column', () => {
      expectRefused(
        {
          ...base,
          nominal: '1',
          direction: FeeDirection.ADDED,
          provider: { fixed: 1200, percentage: 0 },
        },
        'nominal',
      );
    });

    it('an agent fee with nobody to receive it', () => {
      expectRefused(
        { ...base, agent: { fixed: 500, percentage: 0 } },
        'config',
      );
    });

    it('agent shares that do not total 100%', () => {
      expectRefused(
        {
          ...base,
          agent: { fixed: 500, percentage: 0 },
          shareholders: [{ agentId: 1, percentage: 60 }],
        },
        'config',
      );
    });

    it('a negative rate', () => {
      expectRefused(
        { ...base, internal: { fixed: -1, percentage: 0 } },
        'config',
      );
    });
  });
});

describe('feeDetailRows', () => {
  it('writes one row per party, agents itemised, attributed to the caller', () => {
    const split = splitFee({
      nominal: '50000',
      direction: FeeDirection.ADDED,
      provider: { fixed: 500, percentage: 0 },
      internal: { fixed: 150, percentage: '0.1' },
      agent: { fixed: 50, percentage: 0 },
      shareholders: [{ agentId: 9, percentage: 100 }],
    });

    expect(feeDetailRows(split, 31)).toEqual([
      {
        type: FeeTypeEnum.MERCHANT,
        nominal: '50750.00',
        feePercentage: '101.5000',
        createdBy: 31,
      },
      {
        type: FeeTypeEnum.PROVIDER,
        nominal: '500.00',
        feeFixed: '500.00',
        feePercentage: '0.0000',
        createdBy: 31,
      },
      {
        type: FeeTypeEnum.INTERNAL,
        nominal: '200.00',
        feeFixed: '150.00',
        feePercentage: '0.1000',
        createdBy: 31,
      },
      {
        type: FeeTypeEnum.AGENT,
        agentId: 9,
        nominal: '50.00',
        feePercentage: '100.0000',
        createdBy: 31,
      },
    ]);
  });
});
