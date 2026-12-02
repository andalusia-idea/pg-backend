import {
  BalanceReasonEnum,
  BalanceService as BalanceLedgerService,
  BalanceSourceTypeEnum,
} from '@app/balance';
import { ROLE } from '@app/microservice';
import { ArgumentMetadata } from '@nestjs/common';
import Decimal from 'decimal.js';
import { ROLES_KEY } from '../../auth/decorator/roles.decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { ApiError, ApiErrorCode } from '../../shared/exception';
import { InvalidRequestException } from '../../shared/exception/invalid-request.exception';
import { ResponseException } from '../../shared/exception/response.exception';
import { CustomValidationPipe } from '../../shared/pipe';
import { MerchantNotification } from '../transaction-shared';
import { DisbursementController } from './disbursement.controller';
import {
  AUDIT_SOURCE_RESOLVE,
  DisbursementService,
  RESOLUTION_METADATA_KEY,
} from './disbursement.service';
import {
  ResolveDisbursementDto,
  StuckDisbursementQueryDto,
} from './dto/resolve-disbursement.dto';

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

/**
 * B10's manual half: an admin resolves a PENDING payout, and lists the stuck
 * ones. Against a faked database and the real ledger writer, so each
 * movement passes the ledger's own validation.
 *
 * Pins the money rules: only from PENDING and only once, only with a
 * reservation, the same legs a provider callback posts, the reason kept,
 * the merchant told afterwards without the notification being able to undo
 * the resolve.
 */
describe('disbursement resolve and stuck list (B10)', () => {
  const ID = 42;
  const MERCHANT_ID = 27;
  const ADMIN_ID = 2;
  const admin = new AuthInfoDto({
    userId: ADMIN_ID,
    profileId: 1,
    role: ROLE.ADMIN,
  });

  /** The row as it reads after the claim moved it out of PENDING. */
  const claimedRow = (status: string) => ({
    id: ID,
    merchantId: MERCHANT_ID,
    status,
    netNominal: money('15678.00'),
    metadata: { upstream: { rc: 'E18' } },
  });

  /** The row `update` hands back: what the answer and the notification read. */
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

  const body = (
    status: 'SUCCESS' | 'FAILED',
    extra: Partial<ResolveDisbursementDto> = {},
  ): ResolveDisbursementDto => ({
    disbursementId: ID,
    status: status as ResolveDisbursementDto['status'],
    reason: 'Jatelindo support confirmed by email; their ref JPA-991',
    ...extra,
  });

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
      return {
        statusCode: dto.statusCode,
        code: dto.error?.code,
        message: dto.message,
      };
    }
    throw new Error(`expected an ApiError, got ${String(error)}`);
  };

  type Entry = Record<string, unknown>;
  let entries: Entry[];
  let tx: {
    disbursementTransaction: {
      updateMany: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
    };
    disbursementFeeDetail: { findMany: jest.Mock };
    balanceEntry: { findFirst: jest.Mock; createManyAndReturn: jest.Mock };
    transactionAudit: { create: jest.Mock };
    $queryRaw: jest.Mock;
    $executeRaw: jest.Mock;
  };
  let master: {
    $transaction: jest.Mock;
    disbursementTransaction: { count: jest.Mock; findMany: jest.Mock };
  };
  let send: jest.Mock<Promise<void>, [MerchantNotification]>;
  let service: DisbursementService;

  beforeEach(() => {
    entries = [];
    tx = {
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
      balanceEntry: {
        findFirst: jest.fn().mockResolvedValue({ id: BigInt(7) }),
        createManyAndReturn: jest.fn(({ data }: { data: Entry[] }) => {
          entries.push(...data);
          return Promise.resolve(
            data.map((d, i) => ({ ...d, id: BigInt(100 + i) })),
          );
        }),
      },
      transactionAudit: { create: jest.fn() },
      $queryRaw: jest.fn(),
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    master = {
      $transaction: jest.fn((arg: unknown) =>
        typeof arg === 'function'
          ? (arg as (client: unknown) => unknown)(tx)
          : Promise.all(arg as Promise<unknown>[]),
      ),
      disbursementTransaction: { count: jest.fn(), findMany: jest.fn() },
    };
    send = jest.fn<Promise<void>, [MerchantNotification]>(() =>
      Promise.resolve(),
    );

    service = new DisbursementService(
      {} as never,
      master as never,
      { send } as never,
      new BalanceLedgerService(),
    );
  });

  describe('resolve', () => {
    it('SUCCESS: claims it from PENDING, consumes the reservation, credits the fees, keeps the reason, and notifies', async () => {
      tx.disbursementTransaction.findFirst.mockResolvedValue(
        claimedRow('SUCCESS'),
      );
      tx.disbursementTransaction.update.mockImplementation(() =>
        Promise.resolve(finalRow('SUCCESS', new Date())),
      );

      const result = await service.resolve(
        admin,
        body('SUCCESS', { evidence: 'TICKET-9' }),
      );

      const [claim] = tx.disbursementTransaction.updateMany.mock.calls[0] as [
        { where: unknown; data: { status: string; paidAt: Date | null } },
      ];
      expect(claim.where).toEqual({
        id: ID,
        status: 'PENDING',
        deletedAt: null,
      });
      expect(claim.data.status).toBe('SUCCESS');
      expect(claim.data.paidAt).toBeInstanceOf(Date);

      expect(
        entries.map((e) => [
          e.holderType,
          e.holderId,
          e.bucket,
          e.direction,
          e.amount,
        ]),
      ).toEqual([
        ['MERCHANT', MERCHANT_ID, 'RESERVED', 'DEBIT', '15678.00'],
        ['INTERNAL', 0, 'AVAILABLE', 'CREDIT', '150.00'],
        ['AGENT', 40, 'AVAILABLE', 'CREDIT', '50.00'],
      ]);
      expect(entries[0]).toMatchObject({
        reason: BalanceReasonEnum.PAYOUT_COMPLETED,
        sourceType: BalanceSourceTypeEnum.DISBURSEMENT,
        sourceId: ID,
        createdBy: ADMIN_ID,
      });
      // The fee rows are read the way the callback reads them.
      expect(tx.disbursementFeeDetail.findMany).toHaveBeenCalledWith({
        where: { disbursementId: ID },
        select: { type: true, nominal: true, agentId: true },
      });

      expect(tx.transactionAudit.create).toHaveBeenCalledWith({
        data: {
          transactionId: ID,
          transactionType: 'DISBURSEMENT',
          oldStatus: 'PENDING',
          newStatus: 'SUCCESS',
          source: AUDIT_SOURCE_RESOLVE,
        },
      });

      const [{ data }] = tx.disbursementTransaction.update.mock.calls[0] as [
        { data: { metadata: Record<string, Record<string, unknown>> } },
      ];
      expect(data.metadata.upstream).toEqual({ rc: 'E18' });
      expect(data.metadata[RESOLUTION_METADATA_KEY]).toMatchObject({
        status: 'SUCCESS',
        reason: 'Jatelindo support confirmed by email; their ref JPA-991',
        evidence: 'TICKET-9',
        resolvedBy: ADMIN_ID,
      });

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]).toMatchObject({
        kind: 'payout',
        transactionId: ID,
        status: 'SUCCESS',
        body: { transactionId: 'SYS-42', status: 'SUCCESS' },
      });
      expect(result.merchantNotification).toEqual({
        delivered: true,
        detail: null,
      });
      expect(result.disbursement.id).toBe(ID);
    });

    it('FAILED: gives the reservation back whole, with no paidAt and no fee legs', async () => {
      tx.disbursementTransaction.findFirst.mockResolvedValue(
        claimedRow('FAILED'),
      );
      tx.disbursementTransaction.update.mockResolvedValue(
        finalRow('FAILED', null),
      );

      await service.resolve(admin, body('FAILED'));

      const [claim] = tx.disbursementTransaction.updateMany.mock.calls[0] as [
        { data: { paidAt: Date | null } },
      ];
      expect(claim.data.paidAt).toBeNull();
      expect(
        entries.map((e) => [
          e.holderType,
          e.bucket,
          e.direction,
          e.amount,
          e.reason,
        ]),
        // In the ledger's lock order: AVAILABLE before RESERVED.
      ).toEqual([
        ['MERCHANT', 'AVAILABLE', 'CREDIT', '15678.00', 'PAYOUT_FAILED'],
        ['MERCHANT', 'RESERVED', 'DEBIT', '15678.00', 'PAYOUT_FAILED'],
      ]);
      expect(tx.disbursementFeeDetail.findMany).not.toHaveBeenCalled();
      expect(send.mock.calls[0][0].body).toMatchObject({
        status: 'FAILED',
        paidAt: null,
      });
    });

    it('answers 409 for a payout no longer PENDING, and moves nothing', async () => {
      tx.disbursementTransaction.updateMany.mockResolvedValue({ count: 0 });
      tx.disbursementTransaction.findFirst.mockResolvedValue(
        claimedRow('SUCCESS'),
      );

      expect(await failureOf(service.resolve(admin, body('FAILED')))).toEqual({
        statusCode: 409,
        code: 'CONFLICT',
        message:
          'Disbursement 42 is SUCCESS; only a PENDING payout can be resolved',
      });
      expect(entries).toEqual([]);
      expect(tx.transactionAudit.create).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown payout', async () => {
      tx.disbursementTransaction.updateMany.mockResolvedValue({ count: 0 });
      tx.disbursementTransaction.findFirst.mockResolvedValue(null);

      expect(
        await failureOf(service.resolve(admin, body('SUCCESS'))),
      ).toMatchObject({
        statusCode: 404,
        message: 'Disbursement 42 not found',
      });
    });

    it('answers 409 for a payout with no reservation, and moves nothing', async () => {
      tx.disbursementTransaction.findFirst.mockResolvedValue(
        claimedRow('SUCCESS'),
      );
      tx.balanceEntry.findFirst.mockResolvedValue(null);

      const failure = await failureOf(service.resolve(admin, body('SUCCESS')));

      expect(failure.statusCode).toBe(409);
      expect(failure.message).toContain('has no balance reservation');
      expect(tx.balanceEntry.findFirst).toHaveBeenCalledWith({
        where: {
          holderType: 'MERCHANT',
          holderId: MERCHANT_ID,
          bucket: 'RESERVED',
          reason: 'PAYOUT_RESERVED',
          sourceType: 'DISBURSEMENT',
          sourceId: ID,
        },
        select: { id: true },
      });
      expect(entries).toEqual([]);
      expect(send).not.toHaveBeenCalled();
    });

    it('still resolves when the merchant cannot be told, and says why', async () => {
      tx.disbursementTransaction.findFirst.mockResolvedValue(
        claimedRow('SUCCESS'),
      );
      tx.disbursementTransaction.update.mockResolvedValue(
        finalRow('SUCCESS', new Date()),
      );
      send.mockRejectedValueOnce(
        ApiError.unprocessable(
          'Merchant 27 has no payout webhook URL registered',
          ApiErrorCode.WEBHOOK_URL_NOT_SET,
        ),
      );

      const noUrl = await service.resolve(admin, body('SUCCESS'));
      expect(noUrl.merchantNotification).toEqual({
        delivered: false,
        detail: 'Merchant 27 has no payout webhook URL registered',
      });
      expect(entries.length).toBeGreaterThan(0);

      send.mockRejectedValueOnce(new Error('socket hang up'));
      const broken = await service.resolve(admin, body('SUCCESS'));
      expect(broken.merchantNotification).toEqual({
        delivered: false,
        detail: 'The notification could not be sent',
      });
    });
  });

  describe('findStuck', () => {
    beforeEach(() => {
      master.disbursementTransaction.count.mockResolvedValue(0);
      master.disbursementTransaction.findMany.mockResolvedValue([]);
    });

    const whereOf = () =>
      (
        master.disbursementTransaction.findMany.mock.calls[0] as [
          {
            where: { status: string; createdAt: { lt: Date } };
            orderBy: unknown;
          },
        ]
      )[0];

    it('lists PENDING payouts older than 24 hours by default, oldest first, with no date window', async () => {
      await service.findStuck({ page: 1, size: 20 }, {});

      const query = whereOf();
      expect(query.where).toMatchObject({ deletedAt: null, status: 'PENDING' });
      const ageMs = Date.now() - query.where.createdAt.lt.getTime();
      expect(Math.round(ageMs / 3_600_000)).toBe(24);
      expect(query.orderBy).toEqual([{ createdAt: 'asc' }, { id: 'asc' }]);
    });

    it('takes another threshold', async () => {
      await service.findStuck({ page: 1, size: 20 }, { olderThanHours: 2 });

      const ageMs = Date.now() - whereOf().where.createdAt.lt.getTime();
      expect(Math.round(ageMs / 3_600_000)).toBe(2);
    });
  });

  it('resolve and the stuck list are SUPER_ADMIN and ADMIN only', () => {
    for (const handler of ['resolve', 'findStuck'] as const) {
      expect(
        Reflect.getMetadata(
          ROLES_KEY,
          DisbursementController.prototype[handler],
        ),
      ).toEqual([ROLE.SUPER_ADMIN, ROLE.ADMIN]);
    }
  });

  describe('request shapes, through the app validation pipe', () => {
    const pipe = new CustomValidationPipe();

    const parse = async (
      metatype: ArgumentMetadata['metatype'],
      value: unknown,
      type: ArgumentMetadata['type'] = 'body',
    ) => {
      try {
        return {
          dto: (await pipe.transform(value, { type, metatype })) as Record<
            string,
            unknown
          >,
        };
      } catch (error) {
        if (!(error instanceof InvalidRequestException)) throw error;
        return {
          fields: error.getResponseDto().error?.fields as Record<
            string,
            string
          >,
        };
      }
    };

    it('takes a string id, trims the reason, and only SUCCESS or FAILED', async () => {
      expect(
        (
          await parse(ResolveDisbursementDto, {
            disbursementId: '42',
            status: 'FAILED',
            reason: '  checked  ',
          })
        ).dto,
      ).toMatchObject({
        disbursementId: 42,
        status: 'FAILED',
        reason: 'checked',
      });

      for (const status of ['PENDING', 'EXPIRED', 'CANCELLED', 'success']) {
        expect(
          Object.keys(
            (
              await parse(ResolveDisbursementDto, {
                disbursementId: 42,
                status,
                reason: 'x',
              })
            ).fields ?? {},
          ),
        ).toEqual(['status']);
      }
    });

    it('requires a reason that is not blank', async () => {
      expect(
        (
          await parse(ResolveDisbursementDto, {
            disbursementId: 42,
            status: 'SUCCESS',
            reason: '   ',
          })
        ).fields,
      ).toEqual({ reason: 'reason should not be empty' });
    });

    it('olderThanHours is a whole number from 1', async () => {
      expect(
        (
          await parse(
            StuckDisbursementQueryDto,
            { olderThanHours: '6' },
            'query',
          )
        ).dto,
      ).toEqual({ olderThanHours: 6 });
      expect(
        Object.keys(
          (
            await parse(
              StuckDisbursementQueryDto,
              { olderThanHours: '0' },
              'query',
            )
          ).fields ?? {},
        ),
      ).toEqual(['olderThanHours']);
    });
  });

  it('netNominal reaches the ledger as the exact reserved figure', async () => {
    tx.disbursementTransaction.findFirst.mockResolvedValue({
      ...claimedRow('FAILED'),
      netNominal: money('10000.5'),
    });
    tx.disbursementTransaction.update.mockResolvedValue(
      finalRow('FAILED', null),
    );

    await service.resolve(admin, body('FAILED'));

    expect(entries.map((e) => e.amount)).toEqual(['10000.50', '10000.50']);
    expect(new Decimal(String(entries[0].amount)).equals('10000.5')).toBe(true);
  });
});
