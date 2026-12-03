import {
  BalanceReasonEnum,
  BalanceService as BalanceLedgerService,
  BalanceSourceTypeEnum,
} from '@app/balance';
import { ROLE } from '@app/microservice';
import { METADATA_KEY } from '@app/upstream';
import { ROLES_KEY } from '../auth/decorator/roles.decorator';
import { AuthInfoDto } from '../auth/dto/auth-info.dto';
import { ApiError, ApiErrorCode } from '../shared/exception';
import { InvalidRequestException } from '../shared/exception/invalid-request.exception';
import { ResponseException } from '../shared/exception/response.exception';
import { DisbursementController } from './disbursement/disbursement.controller';
import { DisbursementService } from './disbursement/disbursement.service';
import { PurchaseController } from './purchase/purchase.controller';
import { PurchaseService } from './purchase/purchase.service';
import {
  AUDIT_SOURCE_RESEND_CALLBACK,
  CALLBACK_REPLAY_METADATA_KEY,
  MerchantNotification,
} from './transaction-shared';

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

/** A Prisma Decimal as far as the code is concerned. */
const money = (value: string) => ({ toString: () => value });

const ID = 42;
const MERCHANT_ID = 27;
const ADMIN_ID = 2;
const admin = new AuthInfoDto({
  userId: ADMIN_ID,
  profileId: 1,
  role: ROLE.ADMIN,
});
const RECEIVED_AT = new Date('2026-12-01T03:02:15.000Z');

/** The status, code and message an `ApiError` carries. */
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

type Entry = Record<string, unknown>;

/** The ledger's half of a transaction client, recording what it posts. */
const ledgerTx = (entries: Entry[]) => ({
  balanceEntry: {
    findFirst: jest.fn().mockResolvedValue({ id: BigInt(7) }),
    createManyAndReturn: jest.fn(({ data }: { data: Entry[] }) => {
      entries.push(...data);
      return Promise.resolve(
        data.map((d, i) => ({ ...d, id: BigInt(100 + i) })),
      );
    }),
  },
  $queryRaw: jest.fn(),
  $executeRaw: jest.fn().mockResolvedValue(1),
});

const legs = (entries: Entry[]) =>
  entries
    .map((e) => [e.holderType, e.holderId, e.bucket, e.direction, e.amount])
    .sort((a, b) => String(a).localeCompare(String(b)));

/**
 * B9's resend-callback: an admin re-applies the provider's last logged callback
 * to a transaction still PENDING. Against a faked database and the real ledger
 * writer, so each movement passes the ledger's own validation.
 *
 * Pins that a replay is the callback, not an approximation of it: the stored
 * payload goes through the provider's own mapper, the purchase's fees come
 * from the shared calculation, the money moves by the shared builders, and the
 * write is conditional on PENDING so a replay and a live callback cannot both
 * land.
 */
describe('resend-callback (B9)', () => {
  let send: jest.Mock<Promise<void>, [MerchantNotification]>;

  beforeEach(() => {
    send = jest.fn<Promise<void>, [MerchantNotification]>(() =>
      Promise.resolve(),
    );
  });

  describe('purchase', () => {
    const PROVIDER_REFERENCE = 'FM-6b8eb98488dc52e299d53479384';

    const qris = (over: Record<string, unknown> = {}) => ({
      transaction_id: PROVIDER_REFERENCE,
      external_id: 'SYS-42',
      amount: 100000,
      status: 'SUCCESS',
      description: 'Payment Received',
      paid_date: '2026-12-01 10:02:11+07:00',
      ...over,
    });

    const purchaseRow = (over: Record<string, unknown> = {}) => ({
      id: ID,
      merchantId: MERCHANT_ID,
      status: 'PENDING',
      providerName: 'MOTIONPAY',
      paymentMethodName: 'QRIS',
      providerReference: PROVIDER_REFERENCE,
      nominal: money('100000'),
      ...over,
    });

    const finalRow = (status: string, paidAt: Date | null) => ({
      id: ID,
      merchantId: MERCHANT_ID,
      systemReference: 'SYS-42',
      merchantReference: 'INV-42',
      status,
      nominal: money('100000'),
      netNominal: money(status === 'SUCCESS' ? '97900' : '0'),
      paidAt,
      metadata: {},
      feeDetails: [],
    });

    let entries: Entry[];
    let tx: ReturnType<typeof ledgerTx> & {
      purchaseTransaction: {
        findFirstOrThrow: jest.Mock;
        updateMany: jest.Mock;
        findFirst: jest.Mock;
      };
      purchaseFeeDetail: { createMany: jest.Mock };
      transactionAudit: { create: jest.Mock };
    };
    let master: {
      $transaction: jest.Mock;
      purchaseTransaction: { findFirst: jest.Mock };
      webhookLog: { findFirst: jest.Mock };
      baseFee: { findFirst: jest.Mock };
      merchantFee: { findUnique: jest.Mock };
      agentShareholder: { findMany: jest.Mock };
    };
    let service: PurchaseService;

    const stored = (payload: unknown) =>
      master.webhookLog.findFirst.mockResolvedValue({
        id: 9001,
        source: 'MOTIONPAY',
        payload,
        receivedAt: RECEIVED_AT,
      });

    beforeEach(() => {
      entries = [];
      tx = {
        ...ledgerTx(entries),
        purchaseTransaction: {
          findFirstOrThrow: jest.fn(),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findFirst: jest.fn(),
        },
        purchaseFeeDetail: { createMany: jest.fn() },
        transactionAudit: { create: jest.fn() },
      };
      master = {
        $transaction: jest.fn((fn: (client: unknown) => unknown) => fn(tx)),
        purchaseTransaction: {
          findFirst: jest.fn().mockResolvedValue(purchaseRow()),
        },
        webhookLog: { findFirst: jest.fn() },
        // The figures of the shared calculation's own spec: 100000 splits
        // 800 / 1000 / 300, the agents 30 / 180 / 90, the merchant nets 97900.
        baseFee: {
          findFirst: jest.fn().mockResolvedValue({
            id: 3,
            feeProviderFixed: money('0'),
            feeProviderPercentage: money('0.8'),
          }),
        },
        merchantFee: {
          findUnique: jest.fn().mockResolvedValue({
            feeInternalFixed: money('600'),
            feeInternalPercentage: money('0.4'),
            feeAgentFixed: money('100'),
            feeAgentPercentage: money('0.2'),
          }),
        },
        agentShareholder: {
          findMany: jest.fn().mockResolvedValue([
            { agentId: 5, percentagePerAgent: money('10') },
            { agentId: 6, percentagePerAgent: money('60') },
            { agentId: 7, percentagePerAgent: money('30') },
          ]),
        },
      };
      service = new PurchaseService(
        {} as never,
        master as never,
        { send } as never,
        new BalanceLedgerService(),
      );
    });

    const paidAt = new Date('2026-12-01T03:02:11.000Z');

    it('SUCCESS: writes the status and payment time, the fee rows, and PAYIN_CAPTURED, then notifies', async () => {
      stored(qris());
      tx.purchaseTransaction.findFirstOrThrow
        .mockResolvedValueOnce({ metadata: { createdBy: 'api' } })
        .mockResolvedValueOnce(finalRow('SUCCESS', paidAt));

      const result = await service.resendCallback(admin, { purchaseId: ID });

      // The newest logged callback matched to this purchase.
      expect(master.webhookLog.findFirst).toHaveBeenCalledWith({
        where: {
          transactionType: 'PURCHASE',
          transactionId: ID,
          deletedAt: null,
        },
        orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
        select: { id: true, source: true, payload: true, receivedAt: true },
      });

      const [claim] = tx.purchaseTransaction.updateMany.mock.calls[0] as [
        {
          where: unknown;
          data: {
            status: string;
            paidAt: Date | null;
            netNominal: { toString(): string };
            metadata: Record<string, unknown>;
          };
        },
      ];
      expect(claim.where).toEqual({
        id: ID,
        status: 'PENDING',
        deletedAt: null,
      });
      expect(claim.data.status).toBe('SUCCESS');
      // The provider's payment time, as the live callback writes it.
      expect(claim.data.paidAt).toEqual(paidAt);
      expect(claim.data.netNominal.toString()).toBe('97900');
      expect(claim.data.metadata.createdBy).toBe('api');
      expect(claim.data.metadata[METADATA_KEY.QRIS_CALLBACK]).toEqual(qris());
      expect(claim.data.metadata[CALLBACK_REPLAY_METADATA_KEY]).toMatchObject({
        webhookLogId: 9001,
        receivedAt: RECEIVED_AT.toISOString(),
        replayedBy: ADMIN_ID,
      });

      const [{ data: feeRows }] = tx.purchaseFeeDetail.createMany.mock
        .calls[0] as [{ data: Entry[] }];
      expect(
        feeRows.map((row) => [
          row.type,
          row.agentId ?? null,
          String(row.nominal),
          row.purchaseId,
          row.createdBy,
        ]),
      ).toEqual([
        ['MERCHANT', null, '100000', ID, ADMIN_ID],
        ['PROVIDER', null, '800', ID, ADMIN_ID],
        ['INTERNAL', null, '1000', ID, ADMIN_ID],
        ['AGENT', 5, '30', ID, ADMIN_ID],
        ['AGENT', 6, '180', ID, ADMIN_ID],
        ['AGENT', 7, '90', ID, ADMIN_ID],
      ]);

      expect(legs(entries)).toEqual(
        legs([
          {
            holderType: 'MERCHANT',
            holderId: MERCHANT_ID,
            bucket: 'PENDING',
            direction: 'CREDIT',
            amount: '97900.00',
          },
          {
            holderType: 'INTERNAL',
            holderId: 0,
            bucket: 'PENDING',
            direction: 'CREDIT',
            amount: '1000.00',
          },
          {
            holderType: 'AGENT',
            holderId: 5,
            bucket: 'PENDING',
            direction: 'CREDIT',
            amount: '30.00',
          },
          {
            holderType: 'AGENT',
            holderId: 6,
            bucket: 'PENDING',
            direction: 'CREDIT',
            amount: '180.00',
          },
          {
            holderType: 'AGENT',
            holderId: 7,
            bucket: 'PENDING',
            direction: 'CREDIT',
            amount: '90.00',
          },
        ]),
      );
      expect(entries[0]).toMatchObject({
        reason: BalanceReasonEnum.PAYIN_CAPTURED,
        sourceType: BalanceSourceTypeEnum.PURCHASE,
        sourceId: ID,
        createdBy: ADMIN_ID,
      });

      expect(tx.transactionAudit.create).toHaveBeenCalledWith({
        data: {
          transactionId: ID,
          transactionType: 'PURCHASE',
          oldStatus: 'PENDING',
          newStatus: 'SUCCESS',
          source: AUDIT_SOURCE_RESEND_CALLBACK,
        },
      });

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]).toMatchObject({
        kind: 'payin',
        transactionId: ID,
        status: 'SUCCESS',
      });
      expect(result.callback).toEqual({
        webhookLogId: 9001,
        receivedAt: RECEIVED_AT,
        status: 'SUCCESS',
      });
      expect(result.merchantNotification).toEqual({
        delivered: true,
        detail: null,
      });
      expect(result.purchase.id).toBe(ID);
    });

    it('EXPIRED: writes the status with no payment time, fees or money, and tells nobody, as the live callback does', async () => {
      stored(
        qris({
          status: 'FAILED',
          description: 'Order expired',
          expired_date: '2026-12-01 10:15:00+07:00',
          paid_date: undefined,
        }),
      );
      tx.purchaseTransaction.findFirstOrThrow
        .mockResolvedValueOnce({ metadata: null })
        .mockResolvedValueOnce(finalRow('EXPIRED', null));

      const result = await service.resendCallback(admin, { purchaseId: ID });

      const [claim] = tx.purchaseTransaction.updateMany.mock.calls[0] as [
        { data: Record<string, unknown> },
      ];
      expect(claim.data.status).toBe('EXPIRED');
      expect(claim.data.paidAt).toBeNull();
      expect(claim.data).not.toHaveProperty('netNominal');
      expect(master.baseFee.findFirst).not.toHaveBeenCalled();
      expect(tx.purchaseFeeDetail.createMany).not.toHaveBeenCalled();
      expect(entries).toEqual([]);
      expect(tx.transactionAudit.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ newStatus: 'EXPIRED' }) as unknown,
      });
      expect(send).not.toHaveBeenCalled();
      expect(result.merchantNotification).toBeNull();
    });

    it('keeps the replay when the merchant cannot be told, and says why', async () => {
      stored(qris());
      tx.purchaseTransaction.findFirstOrThrow
        .mockResolvedValueOnce({ metadata: {} })
        .mockResolvedValueOnce(finalRow('SUCCESS', paidAt));
      send.mockRejectedValue(
        ApiError.badGateway(
          'The merchant webhook answered 500',
          ApiErrorCode.MERCHANT_WEBHOOK_FAILED,
        ),
      );

      const result = await service.resendCallback(admin, { purchaseId: ID });

      expect(entries.length).toBeGreaterThan(0);
      expect(result.merchantNotification).toEqual({
        delivered: false,
        detail: 'The merchant webhook answered 500',
      });
    });

    describe('refusals, which change nothing', () => {
      const nothingWritten = () => {
        expect(master.$transaction).not.toHaveBeenCalled();
        expect(entries).toEqual([]);
        expect(send).not.toHaveBeenCalled();
      };

      it('404 for an unknown purchase', async () => {
        master.purchaseTransaction.findFirst.mockResolvedValue(null);

        expect(
          await failureOf(service.resendCallback(admin, { purchaseId: ID })),
        ).toEqual({ statusCode: 404, code: 'NOT_FOUND' });
        nothingWritten();
      });

      it('409 for a purchase no longer PENDING, without reading the log', async () => {
        master.purchaseTransaction.findFirst.mockResolvedValue(
          purchaseRow({ status: 'SUCCESS' }),
        );

        expect(
          await failureOf(service.resendCallback(admin, { purchaseId: ID })),
        ).toEqual({ statusCode: 409, code: 'CONFLICT' });
        expect(master.webhookLog.findFirst).not.toHaveBeenCalled();
        nothingWritten();
      });

      it('422 NO_STORED_CALLBACK when no callback was ever logged for it', async () => {
        master.webhookLog.findFirst.mockResolvedValue(null);

        expect(
          await failureOf(service.resendCallback(admin, { purchaseId: ID })),
        ).toEqual({ statusCode: 422, code: ApiErrorCode.NO_STORED_CALLBACK });
        nothingWritten();
      });

      it('422 CALLBACK_NOT_REPLAYABLE for a callback naming another payment, or not in the provider’s shape', async () => {
        stored(qris({ transaction_id: 'FM-someone-else' }));
        expect(
          await failureOf(service.resendCallback(admin, { purchaseId: ID })),
        ).toEqual({
          statusCode: 422,
          code: ApiErrorCode.CALLBACK_NOT_REPLAYABLE,
        });

        stored({ hello: 'world' });
        expect(
          await failureOf(service.resendCallback(admin, { purchaseId: ID })),
        ).toEqual({
          statusCode: 422,
          code: ApiErrorCode.CALLBACK_NOT_REPLAYABLE,
        });
        nothingWritten();
      });

      it('422 CALLBACK_NOT_FINAL when the provider’s last word was PENDING', async () => {
        stored(qris({ status: 'PENDING', paid_date: undefined }));

        expect(
          await failureOf(service.resendCallback(admin, { purchaseId: ID })),
        ).toEqual({ statusCode: 422, code: ApiErrorCode.CALLBACK_NOT_FINAL });
        nothingWritten();
      });

      it('422 FEE_NOT_CONFIGURED for a paid callback with no fee to split it by', async () => {
        stored(qris());
        master.merchantFee.findUnique.mockResolvedValue(null);

        expect(
          await failureOf(service.resendCallback(admin, { purchaseId: ID })),
        ).toEqual({ statusCode: 422, code: ApiErrorCode.FEE_NOT_CONFIGURED });
        nothingWritten();
      });

      it('409 when a live callback moved it first, posting nothing', async () => {
        stored(qris());
        tx.purchaseTransaction.findFirstOrThrow.mockResolvedValueOnce({
          metadata: {},
        });
        tx.purchaseTransaction.updateMany.mockResolvedValue({ count: 0 });
        tx.purchaseTransaction.findFirst.mockResolvedValue({
          status: 'SUCCESS',
        });

        expect(
          await failureOf(service.resendCallback(admin, { purchaseId: ID })),
        ).toEqual({ statusCode: 409, code: 'CONFLICT' });
        expect(tx.purchaseFeeDetail.createMany).not.toHaveBeenCalled();
        expect(entries).toEqual([]);
        expect(send).not.toHaveBeenCalled();
      });
    });
  });

  describe('disbursement', () => {
    const jatelindo = (responseCode: string, traceNumber = 'SYS-42') => ({
      DisbursementResponse: [],
      traceNumber,
      jpaReferenceNo: 'JPA-991',
      status: { responseCode, message: 'm', description: '' },
    });

    const SBI_REJECTED =
      'GAGAL, RC:14. TRX DANAD.0895393712855 KET:Nomor tujuan salah. SALDO:641093543 REFID:SYS-42.';

    const payoutRow = (over: Record<string, unknown> = {}) => ({
      id: ID,
      status: 'PENDING',
      systemReference: 'SYS-42',
      providerName: 'JATELINDO',
      paymentMethodName: 'TRANSFERBANK',
      ...over,
    });

    const claimedRow = (status: string) => ({
      id: ID,
      merchantId: MERCHANT_ID,
      status,
      netNominal: money('15678.00'),
      metadata: { upstream: { rc: 'A01' } },
    });

    const finalRow = (status: string, paidAt: Date | null) => ({
      id: ID,
      merchantId: MERCHANT_ID,
      systemReference: 'SYS-42',
      merchantReference: 'PAY-42',
      status,
      nominal: money('13978.00'),
      netNominal: money('15678.00'),
      bankCode: '014',
      accountNumber: '1234567890',
      accountHolderName: 'PT Contoh',
      paidAt,
      metadata: {},
      feeDetails: [],
    });

    let entries: Entry[];
    let tx: ReturnType<typeof ledgerTx> & {
      disbursementTransaction: {
        updateMany: jest.Mock;
        findFirst: jest.Mock;
        update: jest.Mock;
      };
      disbursementFeeDetail: { findMany: jest.Mock };
      transactionAudit: { create: jest.Mock };
    };
    let master: {
      $transaction: jest.Mock;
      disbursementTransaction: { findFirst: jest.Mock };
      webhookLog: { findFirst: jest.Mock };
    };
    let service: DisbursementService;

    const stored = (payload: unknown, source = 'JATELINDO') =>
      master.webhookLog.findFirst.mockResolvedValue({
        id: 9002,
        source,
        payload,
        receivedAt: RECEIVED_AT,
      });

    beforeEach(() => {
      entries = [];
      tx = {
        ...ledgerTx(entries),
        disbursementTransaction: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findFirst: jest.fn(),
          update: jest.fn(),
        },
        disbursementFeeDetail: {
          findMany: jest.fn().mockResolvedValue([
            { type: 'MERCHANT', nominal: money('15678.00'), agentId: null },
            { type: 'PROVIDER', nominal: money('1500.00'), agentId: null },
            { type: 'INTERNAL', nominal: money('150.00'), agentId: null },
            { type: 'AGENT', nominal: money('50.00'), agentId: 40 },
          ]),
        },
        transactionAudit: { create: jest.fn() },
      };
      master = {
        $transaction: jest.fn((fn: (client: unknown) => unknown) => fn(tx)),
        disbursementTransaction: {
          findFirst: jest.fn().mockResolvedValue(payoutRow()),
        },
        webhookLog: { findFirst: jest.fn() },
      };
      service = new DisbursementService(
        {} as never,
        master as never,
        { send } as never,
        new BalanceLedgerService(),
      );
    });

    it('Jatelindo SUCCESS: consumes the reservation, credits the fees, records the reference and the replay, and notifies', async () => {
      stored(jatelindo('A00'));
      tx.disbursementTransaction.findFirst.mockResolvedValue(
        claimedRow('SUCCESS'),
      );
      tx.disbursementTransaction.update.mockResolvedValue(
        finalRow('SUCCESS', RECEIVED_AT),
      );

      const result = await service.resendCallback(admin, {
        disbursementId: ID,
      });

      expect(master.webhookLog.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            transactionType: 'DISBURSEMENT',
            transactionId: ID,
            deletedAt: null,
          },
        }),
      );
      const [claim] = tx.disbursementTransaction.updateMany.mock.calls[0] as [
        { where: unknown; data: Record<string, unknown> },
      ];
      expect(claim.where).toEqual({
        id: ID,
        status: 'PENDING',
        deletedAt: null,
      });
      expect(claim.data).toEqual({
        status: 'SUCCESS',
        // When the callback arrived: what the live path would have stamped.
        paidAt: RECEIVED_AT,
        providerReference: 'JPA-991',
      });

      expect(legs(entries)).toEqual(
        legs([
          {
            holderType: 'MERCHANT',
            holderId: MERCHANT_ID,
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
            amount: '50.00',
          },
        ]),
      );
      expect(entries[0]).toMatchObject({
        reason: BalanceReasonEnum.PAYOUT_COMPLETED,
        sourceType: BalanceSourceTypeEnum.DISBURSEMENT,
        sourceId: ID,
        createdBy: ADMIN_ID,
      });
      expect(tx.transactionAudit.create).toHaveBeenCalledWith({
        data: {
          transactionId: ID,
          transactionType: 'DISBURSEMENT',
          oldStatus: 'PENDING',
          newStatus: 'SUCCESS',
          source: AUDIT_SOURCE_RESEND_CALLBACK,
        },
      });

      const [{ data }] = tx.disbursementTransaction.update.mock.calls[0] as [
        { data: { metadata: Record<string, unknown> } },
      ];
      expect(data.metadata.upstream).toEqual({ rc: 'A01' });
      expect(data.metadata[METADATA_KEY.TRANSFER_CALLBACK]).toEqual(
        jatelindo('A00'),
      );
      expect(data.metadata[CALLBACK_REPLAY_METADATA_KEY]).toMatchObject({
        webhookLogId: 9002,
        replayedBy: ADMIN_ID,
      });

      expect(send.mock.calls[0][0]).toMatchObject({
        kind: 'payout',
        transactionId: ID,
        status: 'SUCCESS',
      });
      expect(result.callback).toMatchObject({
        webhookLogId: 9002,
        status: 'SUCCESS',
      });
      expect(result.merchantNotification.delivered).toBe(true);
    });

    it('SBI FAILED: gives the reservation back whole, with no payment time, keeping what the reply said', async () => {
      master.disbursementTransaction.findFirst.mockResolvedValue(
        payoutRow({
          providerName: 'SBI',
          paymentMethodName: 'TRANSFEREWALLET_DANA',
        }),
      );
      stored(
        {
          clientId: 'SYS-42',
          serverId: 'SBI-778',
          message: SBI_REJECTED,
          product: 'DANAD',
        },
        'SBI',
      );
      tx.disbursementTransaction.findFirst.mockResolvedValue(
        claimedRow('FAILED'),
      );
      tx.disbursementTransaction.update.mockResolvedValue(
        finalRow('FAILED', null),
      );

      await service.resendCallback(admin, { disbursementId: ID });

      const [claim] = tx.disbursementTransaction.updateMany.mock.calls[0] as [
        { data: Record<string, unknown> },
      ];
      expect(claim.data).toEqual({
        status: 'FAILED',
        paidAt: null,
        providerReference: 'SBI-778',
      });
      expect(
        entries.map((e) => [
          e.holderType,
          e.bucket,
          e.direction,
          e.amount,
          e.reason,
        ]),
      ).toEqual([
        ['MERCHANT', 'AVAILABLE', 'CREDIT', '15678.00', 'PAYOUT_FAILED'],
        ['MERCHANT', 'RESERVED', 'DEBIT', '15678.00', 'PAYOUT_FAILED'],
      ]);
      expect(tx.disbursementFeeDetail.findMany).not.toHaveBeenCalled();

      const [{ data }] = tx.disbursementTransaction.update.mock.calls[0] as [
        { data: { metadata: Record<string, unknown> } },
      ];
      expect(data.metadata.responseCode).toBe('14');
    });

    it('MotionPay e-wallet: reads the Biller callback, as the payout was sent', async () => {
      master.disbursementTransaction.findFirst.mockResolvedValue(
        payoutRow({
          providerName: 'MOTIONPAY',
          paymentMethodName: 'TRANSFEREWALLET_DANA',
        }),
      );
      stored(
        {
          status: 200,
          message: 'Success',
          description: 'Transaksi berhasil',
          data: {
            external_id: 'SYS-42-P',
            transaction_id: 'MP-BIL-551',
            product_code: 'DANA10',
            product_name: 'DANA 10.000',
            customer_id: '0895393712855',
            amount: '10000',
            fee: '0',
            penalty: '0',
            total: '10000',
            customer_name: null,
            tarif_daya: null,
            jumlah_kwh: null,
            serial_number: 'SN-1',
          },
        },
        'MOTIONPAY',
      );
      tx.disbursementTransaction.findFirst.mockResolvedValue(
        claimedRow('SUCCESS'),
      );
      tx.disbursementTransaction.update.mockResolvedValue(
        finalRow('SUCCESS', RECEIVED_AT),
      );

      const result = await service.resendCallback(admin, {
        disbursementId: ID,
      });

      expect(result.callback.status).toBe('SUCCESS');
      const [claim] = tx.disbursementTransaction.updateMany.mock.calls[0] as [
        { data: Record<string, unknown> },
      ];
      expect(claim.data.providerReference).toBe('MP-BIL-551');
    });

    describe('refusals, which change nothing', () => {
      const nothingWritten = () => {
        expect(master.$transaction).not.toHaveBeenCalled();
        expect(entries).toEqual([]);
        expect(send).not.toHaveBeenCalled();
      };

      it('404 for an unknown payout, 409 for one no longer PENDING', async () => {
        master.disbursementTransaction.findFirst.mockResolvedValueOnce(null);
        expect(
          await failureOf(
            service.resendCallback(admin, { disbursementId: ID }),
          ),
        ).toEqual({ statusCode: 404, code: 'NOT_FOUND' });

        master.disbursementTransaction.findFirst.mockResolvedValueOnce(
          payoutRow({ status: 'FAILED' }),
        );
        expect(
          await failureOf(
            service.resendCallback(admin, { disbursementId: ID }),
          ),
        ).toEqual({ statusCode: 409, code: 'CONFLICT' });
        expect(master.webhookLog.findFirst).not.toHaveBeenCalled();
        nothingWritten();
      });

      it('422 NO_STORED_CALLBACK when no callback was ever logged for it', async () => {
        master.webhookLog.findFirst.mockResolvedValue(null);

        expect(
          await failureOf(
            service.resendCallback(admin, { disbursementId: ID }),
          ),
        ).toEqual({ statusCode: 422, code: ApiErrorCode.NO_STORED_CALLBACK });
        nothingWritten();
      });

      it('422 CALLBACK_NOT_REPLAYABLE for a callback naming another payout', async () => {
        stored(jatelindo('A00', 'SYS-99'));

        expect(
          await failureOf(
            service.resendCallback(admin, { disbursementId: ID }),
          ),
        ).toEqual({
          statusCode: 422,
          code: ApiErrorCode.CALLBACK_NOT_REPLAYABLE,
        });
        nothingWritten();
      });

      it('422 CALLBACK_NOT_FINAL for a suspect answer the provider has not settled', async () => {
        // E18 is Jatelindo's timeout: outcome unknown, held as PENDING.
        stored(jatelindo('E18'));

        expect(
          await failureOf(
            service.resendCallback(admin, { disbursementId: ID }),
          ),
        ).toEqual({ statusCode: 422, code: ApiErrorCode.CALLBACK_NOT_FINAL });
        nothingWritten();
      });

      it('409 when a live callback moved it first, posting nothing', async () => {
        stored(jatelindo('A00'));
        tx.disbursementTransaction.updateMany.mockResolvedValue({ count: 0 });
        tx.disbursementTransaction.findFirst.mockResolvedValue(
          claimedRow('SUCCESS'),
        );

        expect(
          await failureOf(
            service.resendCallback(admin, { disbursementId: ID }),
          ),
        ).toEqual({ statusCode: 409, code: 'CONFLICT' });
        expect(entries).toEqual([]);
        expect(send).not.toHaveBeenCalled();
      });
    });
  });

  describe('routes', () => {
    it('are SUPER_ADMIN and ADMIN only', () => {
      for (const controller of [PurchaseController, DisbursementController]) {
        expect(
          Reflect.getMetadata(
            ROLES_KEY,
            controller.prototype['resendCallback'],
          ),
        ).toEqual([ROLE.SUPER_ADMIN, ROLE.ADMIN]);
      }
    });

    it('say what was applied, and whether the merchant heard', async () => {
      const callback = {
        webhookLogId: 9001,
        receivedAt: RECEIVED_AT,
        status: 'SUCCESS',
      };
      const purchase = new PurchaseController(
        {
          resendCallback: jest.fn().mockResolvedValue({
            purchase: {},
            callback,
            merchantNotification: { delivered: true, detail: null },
          }),
        } as never,
        {} as never,
      );
      expect(
        (await purchase.resendCallback(admin, { purchaseId: ID })).message,
      ).toBe(
        "Purchase 42 set to SUCCESS from the provider's callback. The merchant was notified.",
      );

      const payout = new DisbursementController(
        {
          resendCallback: jest.fn().mockResolvedValue({
            disbursement: {},
            callback: { ...callback, status: 'FAILED' },
            merchantNotification: {
              delivered: false,
              detail: 'No payout webhook URL is registered',
            },
          }),
        } as never,
        {} as never,
      );
      expect(
        (await payout.resendCallback(admin, { disbursementId: ID })).message,
      ).toBe(
        "Disbursement 42 set to FAILED from the provider's callback. The merchant was not notified: No payout webhook URL is registered",
      );
    });
  });
});
