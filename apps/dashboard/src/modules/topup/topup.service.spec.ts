import {
  BalanceBucketEnum,
  BalanceHolderTypeEnum,
  BalanceMovement,
  BalanceReasonEnum,
  BalanceService,
} from '@app/balance';
import { FeeTypeEnum, ROLE } from '@app/microservice';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { InvalidRequestException } from '../../shared/exception/invalid-request.exception';
import { ResponseException } from '../../shared/exception/response.exception';
import { NO_FEE, TransactionFeeService } from '../transaction-shared';
import { TopupService } from './topup.service';

/**
 * The generated Prisma client cannot be loaded from a spec (ESM reading
 * `import.meta.url`, behind a path alias jest has no mapper for). The enums
 * the service and its DTOs read at runtime are spelled out here.
 */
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
 * Top-up create, approve and reject, against a faked database.
 *
 * Pins the money rules: create moves nothing, approve credits once and only
 * from PENDING, reject moves nothing, and only a merchant can ask.
 */
describe('TopupService', () => {
  const MERCHANT_ID = 27;
  const AGENT_ID = 40;
  const ADMIN_ID = 2;

  const as = (role: ROLE, userId: number) =>
    new AuthInfoDto({ userId, profileId: 1, role });
  const merchant = as(ROLE.MERCHANT, MERCHANT_ID);
  const admin = as(ROLE.ADMIN, ADMIN_ID);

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
    topUpTransaction: { updateMany: jest.Mock; findFirst: jest.Mock };
    transactionAudit: { create: jest.Mock };
  };
  let master: {
    $transaction: jest.Mock;
    topUpTransaction: { create: jest.Mock };
  };
  let findMerchantFeeConfig: jest.Mock;
  let post: jest.Mock;
  let service: TopupService;

  /** The PENDING-turned-SUCCESS row approve reads back. */
  const approvedRow = {
    id: 5,
    merchantId: MERCHANT_ID,
    netNominal: '98500.00',
    status: 'SUCCESS',
    feeDetails: [
      { type: FeeTypeEnum.MERCHANT, nominal: '98500.00', agentId: null },
      { type: FeeTypeEnum.PROVIDER, nominal: '0.00', agentId: null },
      { type: FeeTypeEnum.INTERNAL, nominal: '1000.00', agentId: null },
      { type: FeeTypeEnum.AGENT, nominal: '500.00', agentId: AGENT_ID },
    ],
  };

  beforeEach(() => {
    tx = {
      topUpTransaction: { updateMany: jest.fn(), findFirst: jest.fn() },
      transactionAudit: { create: jest.fn() },
    };
    master = {
      $transaction: jest.fn((run: (client: unknown) => unknown) => run(tx)),
      topUpTransaction: {
        create: jest.fn(({ data }: { data: Record<string, unknown> }) =>
          Promise.resolve({ ...data, id: 5, feeDetails: [] }),
        ),
      },
    };
    findMerchantFeeConfig = jest.fn().mockResolvedValue({
      providerName: 'INTERNAL',
      paymentMethodName: 'TRANSFERBANK',
      provider: NO_FEE,
      internal: { fixed: '1000', percentage: '0' },
      agent: { fixed: '500', percentage: '0' },
      shareholders: [{ agentId: AGENT_ID, percentage: '100' }],
    });
    post = jest.fn();

    service = new TopupService(
      {} as never,
      master as never,
      { findMerchantFeeConfig } as unknown as TransactionFeeService,
      { post } as unknown as BalanceService,
    );
  });

  describe('create', () => {
    it("writes a PENDING top-up of the caller's own merchant, and moves no money", async () => {
      await service.create(merchant, { nominal: '100000' });

      expect(findMerchantFeeConfig).toHaveBeenCalledWith({
        merchantId: MERCHANT_ID,
        transactionType: 'TOPUP',
        paymentMethodName: 'TRANSFERBANK',
        providerName: 'INTERNAL',
      });

      const [{ data }] = master.topUpTransaction.create.mock.calls[0] as [
        {
          data: Record<string, unknown> & { feeDetails: { create: unknown[] } };
        },
      ];
      expect(data).toMatchObject({
        merchantId: MERCHANT_ID,
        providerName: 'INTERNAL',
        paymentMethodName: 'TRANSFERBANK',
        nominal: '100000.00',
        netNominal: '98500.00',
        status: 'PENDING',
        receiptImage: '',
      });
      expect(data.systemReference).toMatch(
        new RegExp(`^\\d{13}TTBINTER-${MERCHANT_ID}-[0-9a-f]+$`),
      );
      expect(data.systemReference).toHaveLength(32);
      // MERCHANT, PROVIDER, INTERNAL and one agent.
      expect(data.feeDetails.create).toHaveLength(4);

      expect(master.$transaction).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
    });

    it('refuses an admin, who has no merchant balance to top up', async () => {
      expect(
        await failureOf(service.create(admin, { nominal: '100000' })),
      ).toEqual({ statusCode: 403, code: 'FORBIDDEN' });
      expect(
        await failureOf(
          service.create(as(ROLE.SUPER_ADMIN, 21), { nominal: '100000' }),
        ),
      ).toMatchObject({ statusCode: 403 });
      expect(findMerchantFeeConfig).not.toHaveBeenCalled();
    });

    it('refuses an amount the fees would swallow, as a 422 on nominal', async () => {
      expect(
        await failureOf(service.create(merchant, { nominal: '1500' })),
      ).toEqual({ statusCode: 422, code: 'VALIDATION_FAILED' });
      expect(master.topUpTransaction.create).not.toHaveBeenCalled();
    });
  });

  describe('approve', () => {
    it('marks it SUCCESS and credits the balances, attributed to the admin', async () => {
      tx.topUpTransaction.updateMany.mockResolvedValue({ count: 1 });
      tx.topUpTransaction.findFirst.mockResolvedValue(approvedRow);

      await service.approve(admin, { topupId: 5 });

      const [{ where, data }] = tx.topUpTransaction.updateMany.mock
        .calls[0] as [
        { where: Record<string, unknown>; data: Record<string, unknown> },
      ];
      expect(where).toEqual({ id: 5, status: 'PENDING', deletedAt: null });
      expect(data.status).toBe('SUCCESS');
      expect(data.paidAt).toBeInstanceOf(Date);
      expect(data.settlementAt).toBeInstanceOf(Date);

      const [client, movement] = post.mock.calls[0] as [
        unknown,
        BalanceMovement,
      ];
      expect(client).toBe(tx);
      expect(movement.reason).toBe(BalanceReasonEnum.TOPUP_APPROVED);
      expect(movement.createdBy).toBe(ADMIN_ID);
      expect(movement.legs[0]).toMatchObject({
        holderType: BalanceHolderTypeEnum.MERCHANT,
        holderId: MERCHANT_ID,
        bucket: BalanceBucketEnum.AVAILABLE,
      });
      expect(movement.legs[0].amount.toFixed(2)).toBe('98500.00');
      expect(movement.legs).toHaveLength(3);

      expect(tx.transactionAudit.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          transactionId: 5,
          transactionType: 'TOPUP',
          oldStatus: 'PENDING',
          newStatus: 'SUCCESS',
        }),
      });
    });

    it('refuses a top-up that is no longer PENDING, with a 409 and no money moved', async () => {
      tx.topUpTransaction.updateMany.mockResolvedValue({ count: 0 });
      tx.topUpTransaction.findFirst.mockResolvedValue(approvedRow);

      expect(await failureOf(service.approve(admin, { topupId: 5 }))).toEqual({
        statusCode: 409,
        code: 'CONFLICT',
      });
      expect(post).not.toHaveBeenCalled();
      expect(tx.transactionAudit.create).not.toHaveBeenCalled();
    });

    it('answers 404 for a top-up that does not exist', async () => {
      tx.topUpTransaction.updateMany.mockResolvedValue({ count: 0 });
      tx.topUpTransaction.findFirst.mockResolvedValue(null);

      expect(
        await failureOf(service.approve(admin, { topupId: 404 })),
      ).toMatchObject({ statusCode: 404 });
      expect(post).not.toHaveBeenCalled();
    });
  });

  describe('reject', () => {
    it('marks it CANCELLED and moves no money', async () => {
      tx.topUpTransaction.updateMany.mockResolvedValue({ count: 1 });
      tx.topUpTransaction.findFirst.mockResolvedValue({
        ...approvedRow,
        status: 'CANCELLED',
      });

      await service.reject({ topupId: 5 });

      const [{ data }] = tx.topUpTransaction.updateMany.mock.calls[0] as [
        { data: Record<string, unknown> },
      ];
      expect(data).toEqual({ status: 'CANCELLED' });
      expect(post).not.toHaveBeenCalled();
      expect(tx.transactionAudit.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ newStatus: 'CANCELLED' }),
      });
    });
  });
});
