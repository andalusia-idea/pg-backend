import { describe, expect, it, jest } from '@jest/globals';
import Decimal from 'decimal.js';
import {
  BalanceBucketEnum,
  BalanceDirectionEnum,
  BalanceHolderTypeEnum,
  BalanceReasonEnum,
  BalanceSourceTypeEnum,
} from './balance.enum';
import {
  BalanceMovementError,
  buildPayoutCompleted,
  buildPayoutFailed,
  FeeCreditSource,
} from './balance.payout';
import { BalanceService } from './balance.service';
import type { BalanceWriteTx } from './balance.type';

/**
 * The payout builders every sender shares: `apps/transaction` for provider
 * callbacks and failed creates, the dashboard for withdrawals and for a stuck
 * payout an admin resolves (B10). These pin the legs, so a change shows up
 * here rather than as two apps moving different money for one outcome.
 */
describe('payout movements', () => {
  const MERCHANT = { holderType: BalanceHolderTypeEnum.MERCHANT, holderId: 27 };
  const AGENT = { holderType: BalanceHolderTypeEnum.AGENT, holderId: 40 };
  const NET = new Decimal('15678.00');

  /** A Prisma Decimal: another copy of decimal.js, read through toString(). */
  const prismaDecimal = (value: string) => ({ toString: () => value });

  const fees: FeeCreditSource[] = [
    { type: 'MERCHANT', nominal: prismaDecimal('15678.00'), agentId: null },
    { type: 'PROVIDER', nominal: prismaDecimal('1500.00'), agentId: null },
    { type: 'INTERNAL', nominal: prismaDecimal('150.00'), agentId: null },
    { type: 'AGENT', nominal: prismaDecimal('30.00'), agentId: 40 },
    { type: 'AGENT', nominal: prismaDecimal('0.00'), agentId: 41 },
    { type: 'AGENT', nominal: prismaDecimal('20.00'), agentId: 42 },
  ];

  const legsOf = (movement: { legs: { amount: Decimal }[] }) =>
    movement.legs.map((leg) => ({ ...leg, amount: leg.amount.toFixed(2) }));

  it('completed: consumes the reservation and credits the house and each agent, skipping zero cuts', () => {
    const movement = buildPayoutCompleted({
      sourceType: BalanceSourceTypeEnum.DISBURSEMENT,
      sourceId: 42,
      holder: MERCHANT,
      netNominal: NET,
      feeDetails: fees,
      createdBy: 2,
    });

    expect(movement).toMatchObject({
      reason: BalanceReasonEnum.PAYOUT_COMPLETED,
      sourceType: BalanceSourceTypeEnum.DISBURSEMENT,
      sourceId: 42,
      createdBy: 2,
    });
    expect(legsOf(movement)).toEqual([
      {
        ...MERCHANT,
        bucket: 'RESERVED',
        direction: 'DEBIT',
        amount: '15678.00',
      },
      {
        holderType: 'INTERNAL',
        holderId: 0,
        bucket: 'AVAILABLE',
        direction: 'CREDIT',
        amount: '150.00',
      },
      {
        holderType: 'AGENT',
        holderId: 40,
        bucket: 'AVAILABLE',
        direction: 'CREDIT',
        amount: '30.00',
      },
      {
        holderType: 'AGENT',
        holderId: 42,
        bucket: 'AVAILABLE',
        direction: 'CREDIT',
        amount: '20.00',
      },
    ]);
  });

  it('completed: an agent holder and a withdrawal source work the same way', () => {
    const movement = buildPayoutCompleted({
      sourceType: BalanceSourceTypeEnum.WITHDRAW,
      sourceId: 9,
      holder: AGENT,
      netNominal: new Decimal('20000.00'),
      feeDetails: [],
      createdBy: 2,
    });

    expect(movement.sourceType).toBe(BalanceSourceTypeEnum.WITHDRAW);
    expect(legsOf(movement)).toEqual([
      { ...AGENT, bucket: 'RESERVED', direction: 'DEBIT', amount: '20000.00' },
    ]);
  });

  it('completed: refuses an agent fee row with no agent, whatever it is worth', () => {
    for (const nominal of ['30.00', '0.00']) {
      expect(() =>
        buildPayoutCompleted({
          sourceType: BalanceSourceTypeEnum.DISBURSEMENT,
          sourceId: 42,
          holder: MERCHANT,
          netNominal: NET,
          feeDetails: [{ type: 'AGENT', nominal, agentId: null }],
          createdBy: 2,
        }),
      ).toThrow(BalanceMovementError);
    }
  });

  it('failed: gives the reservation back whole, with no fee legs', () => {
    const movement = buildPayoutFailed({
      sourceType: BalanceSourceTypeEnum.DISBURSEMENT,
      sourceId: 42,
      holder: MERCHANT,
      netNominal: NET,
      createdBy: 2,
    });

    expect(movement.reason).toBe(BalanceReasonEnum.PAYOUT_FAILED);
    expect(legsOf(movement)).toEqual([
      {
        ...MERCHANT,
        bucket: BalanceBucketEnum.RESERVED,
        direction: BalanceDirectionEnum.DEBIT,
        amount: '15678.00',
      },
      {
        ...MERCHANT,
        bucket: BalanceBucketEnum.AVAILABLE,
        direction: BalanceDirectionEnum.CREDIT,
        amount: '15678.00',
      },
    ]);
  });

  it("both pass the ledger's own validation, including the transfer check on PAYOUT_FAILED", async () => {
    const tx = {
      balanceEntry: {
        createManyAndReturn: jest.fn(
          ({ data }: { data: Record<string, unknown>[] }) =>
            Promise.resolve(data.map((d, i) => ({ ...d, id: BigInt(i + 1) }))),
        ),
      },
      $queryRaw: jest.fn(),
      $executeRaw: jest.fn(() => Promise.resolve(1)),
    } as unknown as BalanceWriteTx;
    const ledger = new BalanceService();

    await expect(
      ledger.post(
        tx,
        buildPayoutCompleted({
          sourceType: BalanceSourceTypeEnum.DISBURSEMENT,
          sourceId: 42,
          holder: MERCHANT,
          netNominal: NET,
          feeDetails: fees,
          createdBy: 2,
        }),
      ),
    ).resolves.toBeUndefined();
    await expect(
      ledger.post(
        tx,
        buildPayoutFailed({
          sourceType: BalanceSourceTypeEnum.WITHDRAW,
          sourceId: 9,
          holder: AGENT,
          netNominal: new Decimal('20000.00'),
          createdBy: 2,
        }),
      ),
    ).resolves.toBeUndefined();
  });
});
