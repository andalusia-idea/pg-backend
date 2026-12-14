import {
  BalanceBucketEnum,
  BalanceDirectionEnum,
  BalanceHolderTypeEnum,
  BalanceMovement,
  BalanceReasonEnum,
  BalanceService,
  BalanceSourceTypeEnum,
  BalanceWriteTx,
  INTERNAL_HOLDER_ID,
} from '@app/balance';
import { FeeTypeEnum } from '@app/microservice';
import Decimal from 'decimal.js';
import {
  BalanceMovementError,
  buildTopupApproved,
  buildWithdrawCompleted,
  buildWithdrawReleased,
  FeeDetailLegSource,
} from './balance-movement';

/**
 * The ledger movements a top-up approval and a withdrawal's two outcomes post.
 *
 * Each is also run through the real `BalanceService.post()` against a fake
 * transaction client, so its validation - positive amounts, one leg per
 * snapshot row, transfer reasons netting to zero - passes on the movements
 * these builders actually produce, not on hand-written ones.
 */
describe('balance movements', () => {
  const MERCHANT_ID = 27;
  const AGENT_A = 40;
  const AGENT_B = 41;
  const ADMIN_ID = 2;

  const feeDetails: FeeDetailLegSource[] = [
    { type: FeeTypeEnum.MERCHANT, nominal: '98500.00', agentId: null },
    { type: FeeTypeEnum.PROVIDER, nominal: '800.00', agentId: null },
    { type: FeeTypeEnum.INTERNAL, nominal: '1000.00', agentId: null },
    { type: FeeTypeEnum.AGENT, nominal: '150.00', agentId: AGENT_A },
    { type: FeeTypeEnum.AGENT, nominal: '0.00', agentId: AGENT_B },
  ];

  /** Every leg as a comparable tuple. */
  const legsOf = (movement: BalanceMovement) =>
    movement.legs.map((leg) => [
      leg.holderType,
      leg.holderId,
      leg.bucket,
      leg.direction,
      leg.amount.toFixed(2),
    ]);

  /** Posts through the real service; rejects if its validation would. */
  const post = (movement: BalanceMovement) => {
    const tx: BalanceWriteTx = {
      balanceEntry: {
        createManyAndReturn: ({ data }) =>
          Promise.resolve(
            data.map((row, index) => ({
              id: BigInt(index + 1),
              holderType: row.holderType,
              holderId: row.holderId,
              bucket: row.bucket,
            })),
          ),
      },
      $queryRaw: () => Promise.resolve([] as never),
      $executeRaw: () => Promise.resolve(1),
    };
    return new BalanceService().post(tx, movement);
  };

  describe('buildTopupApproved', () => {
    const movement = buildTopupApproved({
      topupId: 5,
      merchantId: MERCHANT_ID,
      netNominal: new Decimal('98050.00'),
      feeDetails,
      createdBy: ADMIN_ID,
    });

    it("credits the merchant's net and the cuts to AVAILABLE", () => {
      expect(movement).toMatchObject({
        reason: BalanceReasonEnum.TOPUP_APPROVED,
        sourceType: BalanceSourceTypeEnum.TOPUP,
        sourceId: 5,
        createdBy: ADMIN_ID,
      });
      // No leg for the MERCHANT fee row, the provider, or a zero cut.
      expect(legsOf(movement)).toEqual([
        [
          BalanceHolderTypeEnum.MERCHANT,
          MERCHANT_ID,
          BalanceBucketEnum.AVAILABLE,
          BalanceDirectionEnum.CREDIT,
          '98050.00',
        ],
        [
          BalanceHolderTypeEnum.INTERNAL,
          INTERNAL_HOLDER_ID,
          BalanceBucketEnum.AVAILABLE,
          BalanceDirectionEnum.CREDIT,
          '1000.00',
        ],
        [
          BalanceHolderTypeEnum.AGENT,
          AGENT_A,
          BalanceBucketEnum.AVAILABLE,
          BalanceDirectionEnum.CREDIT,
          '150.00',
        ],
      ]);
    });

    it('passes the ledger validation', async () => {
      await expect(post(movement)).resolves.toBeUndefined();
    });
  });

  describe('buildWithdrawCompleted', () => {
    const holder = {
      holderType: BalanceHolderTypeEnum.MERCHANT,
      holderId: MERCHANT_ID,
    };
    const movement = buildWithdrawCompleted({
      withdrawId: 9,
      holder,
      netNominal: new Decimal('51950.00'),
      feeDetails,
      createdBy: ADMIN_ID,
    });

    it('consumes the reservation and credits the cuts', () => {
      expect(movement).toMatchObject({
        reason: BalanceReasonEnum.PAYOUT_COMPLETED,
        sourceType: BalanceSourceTypeEnum.WITHDRAW,
        sourceId: 9,
      });
      expect(legsOf(movement)).toEqual([
        [
          BalanceHolderTypeEnum.MERCHANT,
          MERCHANT_ID,
          BalanceBucketEnum.RESERVED,
          BalanceDirectionEnum.DEBIT,
          '51950.00',
        ],
        [
          BalanceHolderTypeEnum.INTERNAL,
          INTERNAL_HOLDER_ID,
          BalanceBucketEnum.AVAILABLE,
          BalanceDirectionEnum.CREDIT,
          '1000.00',
        ],
        [
          BalanceHolderTypeEnum.AGENT,
          AGENT_A,
          BalanceBucketEnum.AVAILABLE,
          BalanceDirectionEnum.CREDIT,
          '150.00',
        ],
      ]);
    });

    it('passes the ledger validation, for an agent holder too', async () => {
      await expect(post(movement)).resolves.toBeUndefined();
      await expect(
        post(
          buildWithdrawCompleted({
            withdrawId: 10,
            holder: {
              holderType: BalanceHolderTypeEnum.AGENT,
              holderId: AGENT_A,
            },
            netNominal: new Decimal('20000.00'),
            feeDetails: [],
            createdBy: ADMIN_ID,
          }),
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('buildWithdrawReleased', () => {
    const movement = buildWithdrawReleased({
      withdrawId: 9,
      holder: { holderType: BalanceHolderTypeEnum.AGENT, holderId: AGENT_A },
      netNominal: new Decimal('20000.00'),
      createdBy: ADMIN_ID,
    });

    it('moves the reservation back to AVAILABLE, whole, with no fee legs', () => {
      expect(movement.reason).toBe(BalanceReasonEnum.PAYOUT_FAILED);
      expect(legsOf(movement)).toEqual([
        [
          BalanceHolderTypeEnum.AGENT,
          AGENT_A,
          BalanceBucketEnum.RESERVED,
          BalanceDirectionEnum.DEBIT,
          '20000.00',
        ],
        [
          BalanceHolderTypeEnum.AGENT,
          AGENT_A,
          BalanceBucketEnum.AVAILABLE,
          BalanceDirectionEnum.CREDIT,
          '20000.00',
        ],
      ]);
    });

    it('passes the ledger validation, which checks it nets to zero', async () => {
      await expect(post(movement)).resolves.toBeUndefined();
    });
  });

  it('refuses an agent fee row with no agent', () => {
    expect(() =>
      buildTopupApproved({
        topupId: 5,
        merchantId: MERCHANT_ID,
        netNominal: new Decimal('100.00'),
        feeDetails: [
          { type: FeeTypeEnum.AGENT, nominal: '0.00', agentId: null },
        ],
        createdBy: ADMIN_ID,
      }),
    ).toThrow(BalanceMovementError);
  });
});
