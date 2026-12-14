import {
  BalanceBucketEnum,
  BalanceDirectionEnum,
  BalanceHolderTypeEnum,
  BalanceMovement,
  BalanceReasonEnum,
  BalanceService,
} from '@app/balance';
import { FeeTypeEnum, ROLE } from '@app/microservice';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { InvalidRequestException } from '../../shared/exception/invalid-request.exception';
import { ResponseException } from '../../shared/exception/response.exception';
import { TransactionFeeService } from '../transaction-shared';
import {
  CreateWithdrawalDto,
  WithdrawPaymentMethod,
} from './dto/create-withdrawal.dto';
import { WithdrawalApprovalMethod } from './dto/status-withdrawal.dto';
import { WithdrawService } from './withdraw.service';

/** See topup.service.spec.ts: the generated client cannot load in a spec. */
jest.mock(
  '@dashboard/prisma',
  () => ({
    PrismaClient: class {},
    Prisma: {},
    TransactionStatusEnum: {
      PENDING: 'PENDING',
      SUCCESS: 'SUCCESS',
      FAILED: 'FAILED',
      EXPIRED: 'EXPIRED',
      CANCELLED: 'CANCELLED',
    },
    TransactionTypeEnumConfig: {
      WITHDRAW: 'WITHDRAW',
      TOPUP: 'TOPUP',
      DISBURSEMENT: 'DISBURSEMENT',
      PURCHASE: 'PURCHASE',
    },
    FeeTypeEnum: {
      AGENT: 'AGENT',
      INTERNAL: 'INTERNAL',
      PROVIDER: 'PROVIDER',
      MERCHANT: 'MERCHANT',
    },
  }),
  { virtual: true },
);

/**
 * Withdrawal create, approve and reject, against a faked database.
 *
 * Pins the money rules: create reserves the amount plus fees or writes
 * nothing, a manual approval consumes the reservation, a rejection returns it,
 * each only from PENDING and only once, and API approval is refused.
 */
describe('WithdrawService', () => {
  const MERCHANT_ID = 27;
  const AGENT_ID = 40;
  const ADMIN_ID = 2;

  const as = (role: ROLE, userId: number) =>
    new AuthInfoDto({ userId, profileId: 1, role });
  const merchant = as(ROLE.MERCHANT, MERCHANT_ID);
  const agent = as(ROLE.AGENT, AGENT_ID);
  const admin = as(ROLE.ADMIN, ADMIN_ID);

  const bankWithdrawal: CreateWithdrawalDto = {
    nominal: '50000',
    paymentMethodName: WithdrawPaymentMethod.TRANSFERBANK,
    bankCode: '014',
    accountNumber: '1234567890',
  };
  const usdtWithdrawal: CreateWithdrawalDto = {
    nominal: '20000',
    paymentMethodName: WithdrawPaymentMethod.USDT,
  };

  /** The status and code an `ApiError` carries. */
  const failureOf = async (promise: Promise<unknown>) => {
    const error: unknown = await promise.then(
      () => undefined,
      (e: unknown) => e,
    );
    if (
      error instanceof ResponseException ||
      error instanceof InvalidRequestException
    ) {
      const dto = error.getResponseDto();
      return { statusCode: dto.statusCode, code: dto.error?.code };
    }
    throw new Error(`expected an ApiError, got ${String(error)}`);
  };

  let tx: {
    withdrawTransaction: {
      create: jest.Mock;
      updateMany: jest.Mock;
      findFirst: jest.Mock;
    };
    balanceEntry: { findFirst: jest.Mock };
    transactionAudit: { create: jest.Mock };
  };
  let master: { $transaction: jest.Mock; bank: { findFirst: jest.Mock } };
  let findMerchantFeeConfig: jest.Mock;
  let reserve: jest.Mock;
  let post: jest.Mock;
  let service: WithdrawService;

  /** A merchant's PENDING bank withdrawal, as approve and reject read it back. */
  const pendingRow = {
    id: 9,
    userId: MERCHANT_ID,
    userRole: 'MERCHANT',
    netNominal: '50700.00',
    status: 'PENDING',
    feeDetails: [
      { type: FeeTypeEnum.MERCHANT, nominal: '50700.00', agentId: null },
      { type: FeeTypeEnum.PROVIDER, nominal: '500.00', agentId: null },
      { type: FeeTypeEnum.INTERNAL, nominal: '150.00', agentId: null },
      { type: FeeTypeEnum.AGENT, nominal: '50.00', agentId: AGENT_ID },
    ],
  };

  beforeEach(() => {
    tx = {
      withdrawTransaction: {
        create: jest.fn(({ data }: { data: Record<string, unknown> }) =>
          Promise.resolve({ ...data, id: 9, feeDetails: [] }),
        ),
        updateMany: jest.fn(),
        findFirst: jest.fn(),
      },
      balanceEntry: {
        findFirst: jest.fn().mockResolvedValue({ id: BigInt(1) }),
      },
      transactionAudit: { create: jest.fn() },
    };
    master = {
      $transaction: jest.fn((run: (client: unknown) => unknown) => run(tx)),
      bank: { findFirst: jest.fn().mockResolvedValue({ code: '014' }) },
    };
    findMerchantFeeConfig = jest.fn().mockResolvedValue({
      providerName: 'JATELINDO',
      paymentMethodName: 'TRANSFERBANK',
      provider: { fixed: '500', percentage: '0' },
      internal: { fixed: '150', percentage: '0' },
      agent: { fixed: '50', percentage: '0' },
      shareholders: [{ agentId: AGENT_ID, percentage: '100' }],
    });
    reserve = jest.fn().mockResolvedValue({ ok: true });
    post = jest.fn();

    service = new WithdrawService(
      {} as never,
      master as never,
      { findMerchantFeeConfig } as unknown as TransactionFeeService,
      { reserve, post } as unknown as BalanceService,
    );
  });

  const createdData = () =>
    (
      tx.withdrawTransaction.create.mock.calls[0] as [
        {
          data: Record<string, unknown> & { feeDetails: { create: unknown[] } };
        },
      ]
    )[0].data;

  describe('create', () => {
    it("reserves a merchant's bank withdrawal plus its configured fees", async () => {
      await service.create(merchant, bankWithdrawal);

      expect(findMerchantFeeConfig).toHaveBeenCalledWith({
        merchantId: MERCHANT_ID,
        transactionType: 'WITHDRAW',
        paymentMethodName: 'TRANSFERBANK',
      });
      expect(createdData()).toMatchObject({
        userId: MERCHANT_ID,
        userRole: 'MERCHANT',
        providerName: 'JATELINDO',
        paymentMethodName: 'TRANSFERBANK',
        nominal: '50000.00',
        netNominal: '50700.00',
        bankCode: '014',
        accountNumber: '1234567890',
        accountHolderName: null,
        status: 'PENDING',
      });
      expect(createdData().feeDetails.create).toHaveLength(4);

      const [client, params] = reserve.mock.calls[0] as [
        unknown,
        { amount: { toFixed(n: number): string } } & Record<string, unknown>,
      ];
      expect(client).toBe(tx);
      expect(params).toMatchObject({
        holderType: BalanceHolderTypeEnum.MERCHANT,
        holderId: MERCHANT_ID,
        sourceType: 'WITHDRAW',
        sourceId: 9,
        createdBy: MERCHANT_ID,
      });
      expect(params.amount.toFixed(2)).toBe('50700.00');
    });

    it("withdraws an agent's USDT with no fee, from its own balance", async () => {
      await service.create(agent, usdtWithdrawal);

      expect(findMerchantFeeConfig).not.toHaveBeenCalled();
      expect(master.bank.findFirst).not.toHaveBeenCalled();
      expect(createdData()).toMatchObject({
        userId: AGENT_ID,
        userRole: 'AGENT',
        providerName: 'INTERNAL',
        paymentMethodName: 'USDT',
        nominal: '20000.00',
        netNominal: '20000.00',
        bankCode: null,
        accountNumber: null,
        accountHolderName: null,
      });
      expect(reserve.mock.calls[0][1]).toMatchObject({
        holderType: BalanceHolderTypeEnum.AGENT,
        holderId: AGENT_ID,
      });
    });

    it('refuses a balance that does not cover it, as a 422', async () => {
      reserve.mockResolvedValue({ ok: false, reason: 'INSUFFICIENT_BALANCE' });

      expect(await failureOf(service.create(merchant, bankWithdrawal))).toEqual(
        {
          statusCode: 422,
          code: 'INSUFFICIENT_BALANCE',
        },
      );
    });

    it('refuses an admin, who has no balance to withdraw', async () => {
      expect(
        await failureOf(service.create(admin, bankWithdrawal)),
      ).toMatchObject({ statusCode: 403 });
      expect(master.$transaction).not.toHaveBeenCalled();
    });

    it('refuses bank details on a USDT withdrawal', async () => {
      expect(
        await failureOf(
          service.create(merchant, { ...usdtWithdrawal, bankCode: '014' }),
        ),
      ).toEqual({ statusCode: 422, code: 'VALIDATION_FAILED' });
      expect(master.$transaction).not.toHaveBeenCalled();
    });

    it('refuses a bank code that is unknown, or an e-wallet', async () => {
      master.bank.findFirst.mockResolvedValue(null);
      expect(
        await failureOf(service.create(merchant, bankWithdrawal)),
      ).toMatchObject({ statusCode: 422 });

      master.bank.findFirst.mockClear();
      expect(
        await failureOf(
          service.create(merchant, { ...bankWithdrawal, bankCode: 'DANA' }),
        ),
      ).toMatchObject({ statusCode: 422 });
      expect(master.bank.findFirst).not.toHaveBeenCalled();
      expect(master.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('approve', () => {
    it('refuses API approval before touching anything', async () => {
      expect(
        await failureOf(
          service.approve(admin, {
            withdrawalId: 9,
            approvalMethod: WithdrawalApprovalMethod.API,
          }),
        ),
      ).toEqual({ statusCode: 422, code: 'NOT_IMPLEMENTED' });
      expect(master.$transaction).not.toHaveBeenCalled();
    });

    it('settles a manual approval: SUCCESS, reservation consumed, fees credited', async () => {
      tx.withdrawTransaction.updateMany.mockResolvedValue({ count: 1 });
      tx.withdrawTransaction.findFirst.mockResolvedValue({
        ...pendingRow,
        status: 'SUCCESS',
      });

      await service.approve(admin, {
        withdrawalId: 9,
        approvalMethod: WithdrawalApprovalMethod.MANUAL,
      });

      const [{ where, data }] = tx.withdrawTransaction.updateMany.mock
        .calls[0] as [
        { where: Record<string, unknown>; data: Record<string, unknown> },
      ];
      expect(where).toEqual({ id: 9, status: 'PENDING', deletedAt: null });
      expect(data).toMatchObject({
        status: 'SUCCESS',
        additionalInfo: { approvalMethod: 'MANUAL' },
      });

      const [, movement] = post.mock.calls[0] as [unknown, BalanceMovement];
      expect(movement.reason).toBe(BalanceReasonEnum.PAYOUT_COMPLETED);
      expect(movement.createdBy).toBe(ADMIN_ID);
      expect(
        movement.legs.map((l) => [
          l.holderType,
          l.bucket,
          l.direction,
          l.amount.toFixed(2),
        ]),
      ).toEqual([
        [
          BalanceHolderTypeEnum.MERCHANT,
          BalanceBucketEnum.RESERVED,
          BalanceDirectionEnum.DEBIT,
          '50700.00',
        ],
        [
          BalanceHolderTypeEnum.INTERNAL,
          BalanceBucketEnum.AVAILABLE,
          BalanceDirectionEnum.CREDIT,
          '150.00',
        ],
        [
          BalanceHolderTypeEnum.AGENT,
          BalanceBucketEnum.AVAILABLE,
          BalanceDirectionEnum.CREDIT,
          '50.00',
        ],
      ]);
      expect(tx.transactionAudit.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          transactionType: 'WITHDRAW',
          newStatus: 'SUCCESS',
        }),
      });
    });

    it('refuses a withdrawal that is no longer PENDING', async () => {
      tx.withdrawTransaction.updateMany.mockResolvedValue({ count: 0 });
      tx.withdrawTransaction.findFirst.mockResolvedValue({
        ...pendingRow,
        status: 'CANCELLED',
      });

      expect(
        await failureOf(
          service.approve(admin, {
            withdrawalId: 9,
            approvalMethod: WithdrawalApprovalMethod.MANUAL,
          }),
        ),
      ).toEqual({ statusCode: 409, code: 'CONFLICT' });
      expect(post).not.toHaveBeenCalled();
    });

    it('refuses to settle a withdrawal that holds no reservation', async () => {
      tx.withdrawTransaction.updateMany.mockResolvedValue({ count: 1 });
      tx.withdrawTransaction.findFirst.mockResolvedValue(pendingRow);
      tx.balanceEntry.findFirst.mockResolvedValue(null);

      expect(
        await failureOf(
          service.approve(admin, {
            withdrawalId: 9,
            approvalMethod: WithdrawalApprovalMethod.MANUAL,
          }),
        ),
      ).toEqual({ statusCode: 409, code: 'CONFLICT' });
      expect(post).not.toHaveBeenCalled();
    });
  });

  describe('reject', () => {
    it('marks it CANCELLED and gives the reservation back', async () => {
      tx.withdrawTransaction.updateMany.mockResolvedValue({ count: 1 });
      tx.withdrawTransaction.findFirst.mockResolvedValue({
        ...pendingRow,
        userId: AGENT_ID,
        userRole: 'AGENT',
        netNominal: '20000.00',
        status: 'CANCELLED',
      });

      await service.reject(admin, { withdrawalId: 9 });

      expect(tx.withdrawTransaction.updateMany.mock.calls[0][0].data).toEqual({
        status: 'CANCELLED',
      });
      expect(tx.balanceEntry.findFirst.mock.calls[0][0].where).toMatchObject({
        holderType: BalanceHolderTypeEnum.AGENT,
        holderId: AGENT_ID,
        reason: BalanceReasonEnum.PAYOUT_RESERVED,
        sourceType: 'WITHDRAW',
        sourceId: 9,
      });

      const [, movement] = post.mock.calls[0] as [unknown, BalanceMovement];
      expect(movement.reason).toBe(BalanceReasonEnum.PAYOUT_FAILED);
      expect(
        movement.legs.map((l) => [
          l.holderType,
          l.bucket,
          l.direction,
          l.amount.toFixed(2),
        ]),
      ).toEqual([
        [
          BalanceHolderTypeEnum.AGENT,
          BalanceBucketEnum.RESERVED,
          BalanceDirectionEnum.DEBIT,
          '20000.00',
        ],
        [
          BalanceHolderTypeEnum.AGENT,
          BalanceBucketEnum.AVAILABLE,
          BalanceDirectionEnum.CREDIT,
          '20000.00',
        ],
      ]);
    });
  });
});
