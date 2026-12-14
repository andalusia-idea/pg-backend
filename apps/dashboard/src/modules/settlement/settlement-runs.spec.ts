import { ROLE } from '@app/microservice';
import { ArgumentMetadata } from '@nestjs/common';
import { instanceToPlain } from 'class-transformer';
import Decimal from 'decimal.js';
import { STALE_AFTER_MINUTES } from 'apps/settlement/src/settlement/settlement-run.constant';
import { ROLES_KEY } from '../../auth/decorator/roles.decorator';
import { ResponseException } from '../../shared/exception/response.exception';
import { InvalidRequestException } from '../../shared/exception/invalid-request.exception';
import { CustomValidationPipe } from '../../shared/pipe';
import { FilterSettlementDto } from './dto/filter-settlement.dto';
import {
  FilterSettlementRunDto,
  SettlementRunAttention,
} from './dto/settlement-run.dto';
import { SettlementController } from './settlement.controller';
import {
  RUN_OVERDUE_AFTER_MINUTES,
  SettlementService,
  settlementRunAttention,
} from './settlement.service';

/**
 * Same reason as the other dashboard specs: the generated Prisma client is ESM
 * and has no jest mapper. ts-jest hoists this above the imports.
 */
jest.mock(
  '@dashboard/prisma',
  () =>
    new Proxy(
      {
        __esModule: true,
        PrismaClient: class {},
        TransactionStatusEnum: { SUCCESS: 'SUCCESS' },
      } as never,
      {
        get: (target: Record<string, unknown>, key: string) =>
          key in target ? target[key] : {},
      },
    ),
  { virtual: true },
);

const MINUTE = 60_000;
const ago = (minutes: number, now = Date.now()) =>
  new Date(now - minutes * MINUTE);

const run = (overrides: Record<string, unknown> = {}) => ({
  id: 41,
  merchantId: 27,
  paymentMethodName: 'QRIS',
  dueAt: new Date('2026-12-02T08:00:00Z'),
  status: 'DONE',
  attempts: 1,
  claimedBy: 'settlement-pod-a',
  claimedAt: new Date('2026-12-02T08:00:30.330922Z'),
  finishedAt: new Date('2026-12-02T08:00:30.047Z'),
  failureReason: null,
  createdAt: new Date('2026-12-02T08:00:00.010Z'),
  createdBy: 11,
  ...overrides,
});

/** B18. The rule that decides whether a run needs a person. */
describe('settlementRunAttention (B18)', () => {
  const now = new Date('2026-12-03T10:00:00Z');
  const at = (overrides: Record<string, unknown>) =>
    settlementRunAttention(run(overrides) as never, now);

  it('flags FAILED, whatever else is true', () => {
    expect(at({ status: 'FAILED', attempts: 3 })).toBe('FAILED');
  });

  it('flags a run claimed more than once as RETRIED, running or waiting', () => {
    expect(
      at({ status: 'RUNNING', attempts: 2, claimedAt: ago(1, now.getTime()) }),
    ).toBe('RETRIED');
    expect(at({ status: 'PENDING', attempts: 1, claimedAt: null })).toBe(
      'RETRIED',
    );
  });

  it("flags a first attempt RUNNING past the sweeper's lease", () => {
    const lease = STALE_AFTER_MINUTES;
    expect(
      at({ status: 'RUNNING', claimedAt: ago(lease + 1, now.getTime()) }),
    ).toBe('LEASE_EXPIRED');
    expect(
      at({ status: 'RUNNING', claimedAt: ago(lease - 1, now.getTime()) }),
    ).toBeNull();
  });

  it('flags a never-claimed run an hour past its boundary as OVERDUE', () => {
    const hour = RUN_OVERDUE_AFTER_MINUTES;
    expect(
      at({
        status: 'PENDING',
        attempts: 0,
        claimedAt: null,
        dueAt: ago(hour + 1, now.getTime()),
      }),
    ).toBe('OVERDUE');
    expect(
      at({
        status: 'PENDING',
        attempts: 0,
        claimedAt: null,
        dueAt: ago(hour - 1, now.getTime()),
      }),
    ).toBeNull();
  });

  it('leaves a DONE run alone, even one that needed a retry', () => {
    expect(at({ status: 'DONE', attempts: 2 })).toBeNull();
  });
});

describe('SettlementService run and batch reads (B18)', () => {
  let runCount: jest.Mock;
  let runFindMany: jest.Mock;
  let runFindUnique: jest.Mock;
  let batchGroupBy: jest.Mock;
  let batchCount: jest.Mock;
  let batchFindMany: jest.Mock;
  let purchaseCount: jest.Mock;
  let purchaseFindMany: jest.Mock;
  let service: SettlementService;

  const page = { page: 1, size: 20 };

  beforeEach(() => {
    runCount = jest.fn().mockResolvedValue(1);
    runFindMany = jest.fn().mockResolvedValue([run()]);
    runFindUnique = jest.fn().mockResolvedValue({ id: 41 });
    batchGroupBy = jest.fn().mockResolvedValue([
      {
        runId: 41,
        _count: { _all: 2 },
        _sum: {
          transactionCount: 150,
          grossAmount: new Decimal('1500000'),
          feeAmount: new Decimal('12000.5'),
          netAmount: new Decimal('1487999.5'),
        },
      },
    ]);
    batchCount = jest.fn().mockResolvedValue(2);
    batchFindMany = jest.fn().mockResolvedValue([]);
    purchaseCount = jest.fn().mockResolvedValue(0);
    purchaseFindMany = jest.fn().mockResolvedValue([]);

    service = new SettlementService(
      {
        $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
        settlementRun: {
          count: runCount,
          findMany: runFindMany,
          findUnique: runFindUnique,
        },
        settlementBatch: {
          groupBy: batchGroupBy,
          count: batchCount,
          findMany: batchFindMany,
        },
        purchaseTransaction: {
          count: purchaseCount,
          findMany: purchaseFindMany,
        },
      } as never,
      {} as never,
    );
  });

  describe('findAllRuns', () => {
    it("answers each run with its batches' totals, as the API sends them", async () => {
      const result = await service.findAllRuns(page, {});
      const [plain] = instanceToPlain(result.data) as Record<string, unknown>[];

      expect(plain).toEqual({
        id: 41,
        merchantId: 27,
        paymentMethodName: 'QRIS',
        dueAt: '2026-12-02T15:00:00+07:00',
        status: 'DONE',
        attempts: 1,
        claimedBy: 'settlement-pod-a',
        claimedAt: '2026-12-02T15:00:30+07:00',
        finishedAt: '2026-12-02T15:00:30+07:00',
        failureReason: null,
        createdAt: '2026-12-02T15:00:00+07:00',
        createdBy: 11,
        batchCount: 2,
        transactionCount: 150,
        grossAmount: '1500000.00',
        feeAmount: '12000.50',
        netAmount: '1487999.50',
        attention: null,
      });
      expect(result.pagination.totalCount).toBe(1);
    });

    it('answers zeros for a run that wrote no batch, and reads totals once per page', async () => {
      runFindMany.mockResolvedValue([run({ id: 42 })]);
      batchGroupBy.mockResolvedValue([]);

      const [plain] = instanceToPlain(
        (await service.findAllRuns(page, {})).data,
      ) as Record<string, unknown>[];

      expect(plain).toMatchObject({
        batchCount: 0,
        transactionCount: 0,
        grossAmount: '0.00',
        feeAmount: '0.00',
        netAmount: '0.00',
      });
      expect(batchGroupBy).toHaveBeenCalledTimes(1);
      expect(batchGroupBy.mock.calls[0][0].where).toEqual({
        runId: { in: [42] },
      });
    });

    it('skips the totals read for an empty page', async () => {
      runFindMany.mockResolvedValue([]);

      await service.findAllRuns(page, {});

      expect(batchGroupBy).not.toHaveBeenCalled();
    });

    it('applies each filter on its own, newest boundary first', async () => {
      const from = new Date('2026-12-01T00:00:00Z');

      await service.findAllRuns(page, {
        merchantId: 27,
        status: 'FAILED',
        paymentMethodName: '*',
        from,
      });

      const [query] = runFindMany.mock.calls[0];
      expect(query.where).toEqual({
        merchantId: 27,
        status: 'FAILED',
        paymentMethodName: '*',
        dueAt: { gte: from },
      });
      expect(query.orderBy).toEqual([{ dueAt: 'desc' }, { id: 'desc' }]);
      expect(runCount.mock.calls[0][0].where).toEqual(query.where);
    });
  });

  describe('findStuckRuns', () => {
    it('asks for every run whose attention would be set, oldest boundary first', async () => {
      const before = Date.now();
      await service.findStuckRuns(page, { merchantId: 27 });

      const [query] = runFindMany.mock.calls[0];
      const [failed, retriedRunning, retriedPending, lease, overdue] =
        query.where.OR;
      expect(failed).toEqual({ status: 'FAILED' });
      expect(retriedRunning).toEqual({
        status: 'RUNNING',
        attempts: { gt: 1 },
      });
      expect(retriedPending).toEqual({
        status: 'PENDING',
        attempts: { gt: 0 },
      });
      expect(lease.status).toBe('RUNNING');
      expect(Math.round((before - lease.claimedAt.lt.getTime()) / MINUTE)).toBe(
        STALE_AFTER_MINUTES,
      );
      expect(overdue.status).toBe('PENDING');
      expect(Math.round((before - overdue.dueAt.lt.getTime()) / MINUTE)).toBe(
        RUN_OVERDUE_AFTER_MINUTES,
      );
      expect(query.where.merchantId).toBe(27);
      expect(query.orderBy).toEqual([{ dueAt: 'asc' }, { id: 'asc' }]);
    });

    it('labels each run it returns', async () => {
      runFindMany.mockResolvedValue([
        run({ id: 1, status: 'FAILED', attempts: 3 }),
        run({ id: 2, status: 'RUNNING', attempts: 2, claimedAt: ago(1) }),
        run({
          id: 3,
          status: 'PENDING',
          attempts: 0,
          claimedAt: null,
          dueAt: ago(90),
        }),
      ]);
      batchGroupBy.mockResolvedValue([]);

      const result = await service.findStuckRuns(page, {});

      expect(result.data.map((row) => row.attention)).toEqual([
        SettlementRunAttention.FAILED,
        SettlementRunAttention.RETRIED,
        SettlementRunAttention.OVERDUE,
      ]);
    });
  });

  describe('findBatchesByRun', () => {
    it('answers the batches in the order they were written', async () => {
      batchFindMany.mockResolvedValue([
        {
          id: 7,
          runId: 41,
          transactionCount: 100,
          grossAmount: new Decimal('1000000'),
          feeAmount: new Decimal('8000'),
          netAmount: new Decimal('992000'),
          sweptFrom: new Date('2026-12-01T01:00:00Z'),
          sweptTo: new Date('2026-12-01T23:00:00Z'),
          postedAt: new Date('2026-12-02T08:00:31Z'),
        },
      ]);

      const result = await service.findBatchesByRun(41, page);

      expect(batchFindMany.mock.calls[0][0]).toMatchObject({
        where: { runId: 41 },
        orderBy: { id: 'asc' },
      });
      expect(instanceToPlain(result.data)).toEqual([
        {
          id: 7,
          runId: 41,
          transactionCount: 100,
          grossAmount: '1000000.00',
          feeAmount: '8000.00',
          netAmount: '992000.00',
          sweptFrom: '2026-12-01T08:00:00+07:00',
          sweptTo: '2026-12-02T06:00:00+07:00',
          postedAt: '2026-12-02T15:00:31+07:00',
        },
      ]);
      expect(result.pagination.totalCount).toBe(2);
    });

    it('answers 404 for an unknown run', async () => {
      runFindUnique.mockResolvedValue(null);

      const error = await service
        .findBatchesByRun(999, page)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ResponseException);
      expect((error as ResponseException).getResponseDto().statusCode).toBe(
        404,
      );
      expect(batchFindMany).not.toHaveBeenCalled();
    });
  });

  describe('settled purchases by batch', () => {
    it('narrows settlement/settled to one batch', async () => {
      await service.findAllSettled(page, { batchId: 7 });

      expect(purchaseFindMany.mock.calls[0][0].where).toMatchObject({
        batchSettlementId: 7,
        settlementAt: { not: null },
      });
    });

    it('leaves settlement/unsettled unfiltered by batch', async () => {
      await service.findAllUnsettled(page, { batchId: 7 });

      expect(purchaseFindMany.mock.calls[0][0].where).not.toHaveProperty(
        'batchSettlementId',
      );
    });
  });
});

describe('SettlementController (B18)', () => {
  it('keeps every route, the new ones included, SUPER_ADMIN and ADMIN only', () => {
    expect(Reflect.getMetadata(ROLES_KEY, SettlementController)).toEqual([
      ROLE.SUPER_ADMIN,
      ROLE.ADMIN,
    ]);
    for (const handler of [
      'findAllRuns',
      'findStuckRuns',
      'findBatchesByRun',
    ] as const) {
      expect(
        Reflect.getMetadata(
          ROLES_KEY,
          Reflect.get(SettlementController.prototype, handler) as object,
        ),
      ).toBeUndefined();
    }
  });

  describe('query shapes, through the app validation pipe', () => {
    const pipe = new CustomValidationPipe();
    const parse = async (
      metatype: ArgumentMetadata['metatype'],
      value: unknown,
    ) => {
      try {
        return {
          dto: (await pipe.transform(value, {
            type: 'query',
            metatype,
          })) as Record<string, unknown>,
        };
      } catch (error) {
        if (!(error instanceof InvalidRequestException)) throw error;
        const body = error.getResponseDto() as unknown as {
          error: { fields: Record<string, string> };
        };
        return { fields: body.error.fields };
      }
    };

    it('takes the filters as query strings', async () => {
      const { dto } = await parse(FilterSettlementRunDto, {
        merchantId: '27',
        status: 'RUNNING',
        paymentMethodName: '*',
        from: '2026-12-01T00:00:00+07:00',
      });

      expect(dto).toMatchObject({
        merchantId: 27,
        status: 'RUNNING',
        paymentMethodName: '*',
      });
      expect(dto?.from).toBeInstanceOf(Date);
    });

    it('refuses an unknown status, a lower-case method and a zero merchant', async () => {
      const { fields } = await parse(FilterSettlementRunDto, {
        merchantId: '0',
        status: 'STUCK',
        paymentMethodName: 'qris',
      });

      expect(Object.keys(fields ?? {}).sort()).toEqual([
        'merchantId',
        'paymentMethodName',
        'status',
      ]);
    });

    it('takes batchId on settlement/settled', async () => {
      expect(
        (await parse(FilterSettlementDto, { batchId: '7' })).dto,
      ).toMatchObject({ batchId: 7 });
      expect(
        (await parse(FilterSettlementDto, { batchId: 'x' })).fields,
      ).toHaveProperty('batchId');
    });
  });
});
