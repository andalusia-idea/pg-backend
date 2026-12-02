import {
  BalanceBucketEnum,
  BalanceDirectionEnum,
  BalanceHolderTypeEnum,
  BalanceService as BalanceLedgerService,
  BalanceReasonEnum,
  BalanceSourceTypeEnum,
} from '@app/balance';
import { ROLE } from '@app/microservice';
import { ArgumentMetadata } from '@nestjs/common';
import { instanceToPlain } from 'class-transformer';
import Decimal from 'decimal.js';
import { ROLES_KEY } from '../../auth/decorator/roles.decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { InvalidRequestException } from '../../shared/exception/invalid-request.exception';
import { ResponseException } from '../../shared/exception/response.exception';
import { CustomValidationPipe } from '../../shared/pipe';
import {
  BalanceAdjustmentService,
  DUPLICATE_ADJUSTMENT_WINDOW_MS,
} from './balance-adjustment.service';
import { BalanceController } from './balance.controller';
import {
  CreateBalanceAdjustmentDto,
  FilterBalanceAdjustmentDto,
} from './dto/balance-adjustment.dto';

/** See topup.service.spec.ts: the generated client cannot load in a spec. */
jest.mock(
  '@dashboard/prisma',
  () => ({
    PrismaClient: class {},
    Prisma: {},
  }),
  { virtual: true },
);

/**
 * Manual balance adjustment (B12) against a faked database and the real
 * ledger writer, so every movement passes the ledger's own validation.
 *
 * Pins the money rules: each leg is one adjustment row and one entry keyed by
 * it, all in one transaction; no bucket goes below zero; a second identical
 * submit within a minute is refused; buckets are locked in the ledger's order.
 */
describe('BalanceAdjustmentService', () => {
  const MERCHANT_ID = 12;
  const ADMIN_ID = 2;
  const admin = new AuthInfoDto({
    userId: ADMIN_ID,
    profileId: 1,
    role: ROLE.ADMIN,
  });

  type Row = Record<string, unknown> & { id: number; createdAt: Date };
  type Entry = Record<string, unknown> & { id: bigint; sourceId: number };

  /** The merchant's snapshot, by bucket. A missing bucket has no row. */
  let snapshot: Record<string, string>;
  /** What the merchant's PENDING payouts and withdrawals hold in RESERVED. */
  let heldReserved: string;
  let rows: Row[];
  let entries: Entry[];
  let nextRowId: number;
  let nextEntryId: bigint;
  let tx: {
    $queryRaw: jest.Mock;
    $executeRaw: jest.Mock;
    balanceAdjustment: { create: jest.Mock; findFirst: jest.Mock };
    balanceEntry: { createManyAndReturn: jest.Mock; findMany: jest.Mock };
    balanceSnapshot: { findMany: jest.Mock };
  };
  let master: {
    $transaction: jest.Mock;
    merchantDetail: { findUnique: jest.Mock };
    agentDetail: { findUnique: jest.Mock };
  };
  let slave: {
    $transaction: jest.Mock;
    balanceAdjustment: { count: jest.Mock; findMany: jest.Mock };
    balanceEntry: { findMany: jest.Mock };
  };
  let service: BalanceAdjustmentService;

  const body = (
    legs: CreateBalanceAdjustmentDto['legs'],
    overrides: Partial<CreateBalanceAdjustmentDto> = {},
  ): CreateBalanceAdjustmentDto => ({
    holderType: BalanceHolderTypeEnum.MERCHANT,
    holderId: MERCHANT_ID,
    reason:
      'Payout 77 failed at create before 2427cc7; its reservation was never released',
    legs,
    ...overrides,
  });

  const leg = (
    bucket: BalanceBucketEnum,
    direction: BalanceDirectionEnum,
    amount: string,
  ) => ({ bucket, direction, amount });

  /** The status, code, message and fields an `ApiError` carries. */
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
        fields: dto.error?.fields as Record<string, string> | undefined,
      };
    }
    throw new Error(`expected an ApiError, got ${String(error)}`);
  };

  /**
   * Which statements ran, in order: the advisory lock, each bucket's lock,
   * and the read of what PENDING payouts hold.
   */
  const lockOrder = () =>
    tx.$queryRaw.mock.calls.map(
      ([strings, ...values]: [TemplateStringsArray, ...unknown[]]) => {
        const sql = strings.join('?');
        if (sql.includes('pg_advisory_xact_lock')) {
          return `advisory:${String(values[0])}`;
        }
        if (sql.includes('PAYOUT_RESERVED')) return 'held';
        return `bucket:${String(values[2])}`;
      },
    );

  const nothingWritten = () => {
    expect(tx.balanceAdjustment.create).not.toHaveBeenCalled();
    expect(tx.balanceEntry.createManyAndReturn).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    snapshot = { AVAILABLE: '10000.00', RESERVED: '5000.00' };
    heldReserved = '0.00';
    rows = [];
    entries = [];
    nextRowId = 100;
    nextEntryId = BigInt(9000);

    tx = {
      $queryRaw: jest.fn(
        (strings: TemplateStringsArray, ...values: unknown[]) => {
          const sql = strings.join('?');
          if (sql.includes('pg_advisory_xact_lock')) {
            return Promise.resolve([{ locked: 1 }]);
          }
          if (sql.includes('PAYOUT_RESERVED')) {
            return Promise.resolve([{ held: heldReserved }]);
          }
          if (sql.includes('FOR UPDATE')) {
            const amount = snapshot[String(values[2])];
            return Promise.resolve(amount === undefined ? [] : [{ amount }]);
          }
          throw new Error(`unexpected query: ${sql}`);
        },
      ),
      // The ledger's snapshot upsert: holderType, holderId, bucket, signed amount, ...
      $executeRaw: jest.fn((_strings: TemplateStringsArray, ...values) => {
        const bucket = String(values[2]);
        snapshot[bucket] = new Decimal(snapshot[bucket] ?? 0)
          .plus(String(values[3]))
          .toFixed(2);
        return Promise.resolve(1);
      }),
      balanceAdjustment: {
        create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
          const row: Row = { ...data, id: nextRowId++, createdAt: new Date() };
          rows.push(row);
          return Promise.resolve(row);
        }),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      balanceEntry: {
        createManyAndReturn: jest.fn(
          ({ data }: { data: Record<string, unknown>[] }) => {
            const created = data.map(
              (d) => ({ ...d, id: nextEntryId++ }) as Entry,
            );
            entries.push(...created);
            return Promise.resolve(created);
          },
        ),
        findMany: jest.fn(
          ({
            where,
          }: {
            where: {
              reason: string;
              sourceType: string;
              sourceId: { in: number[] };
            };
          }) =>
            Promise.resolve(
              entries
                .filter(
                  (e) =>
                    e.reason === where.reason &&
                    e.sourceType === where.sourceType &&
                    where.sourceId.in.includes(e.sourceId),
                )
                .map((e) => ({ id: e.id, sourceId: e.sourceId })),
            ),
        ),
      },
      balanceSnapshot: {
        findMany: jest.fn(() =>
          Promise.resolve(
            Object.entries(snapshot).map(([bucket, amount]) => ({
              bucket,
              amount: new Decimal(amount),
            })),
          ),
        ),
      },
    };
    master = {
      $transaction: jest.fn((run: (client: unknown) => unknown) => run(tx)),
      merchantDetail: { findUnique: jest.fn().mockResolvedValue({ id: 1 }) },
      agentDetail: { findUnique: jest.fn().mockResolvedValue({ id: 1 }) },
    };
    slave = {
      $transaction: jest.fn((queries: Promise<unknown>[]) =>
        Promise.all(queries),
      ),
      balanceAdjustment: { count: jest.fn(), findMany: jest.fn() },
      balanceEntry: tx.balanceEntry,
    };

    service = new BalanceAdjustmentService(
      slave as never,
      master as never,
      new BalanceLedgerService(),
    );
  });

  describe('create', () => {
    it('credits a bucket: one adjustment row, one MANUAL_ADJUSTMENT entry keyed by it', async () => {
      const result = await service.create(
        admin,
        body(
          [
            leg(
              BalanceBucketEnum.AVAILABLE,
              BalanceDirectionEnum.CREDIT,
              '2500.5',
            ),
          ],
          {
            evidence: 'TICKET-481',
          },
        ),
      );

      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        holderType: 'MERCHANT',
        holderId: MERCHANT_ID,
        bucket: 'AVAILABLE',
        direction: 'CREDIT',
        amount: '2500.50',
        evidence: 'TICKET-481',
        createdBy: ADMIN_ID,
      });
      expect(entries).toEqual([
        expect.objectContaining({
          holderType: 'MERCHANT',
          holderId: MERCHANT_ID,
          bucket: 'AVAILABLE',
          direction: 'CREDIT',
          amount: '2500.50',
          reason: BalanceReasonEnum.MANUAL_ADJUSTMENT,
          sourceType: BalanceSourceTypeEnum.ADJUSTMENT,
          sourceId: rows[0].id,
          createdBy: ADMIN_ID,
        }),
      ]);
      expect(result.adjustments).toHaveLength(1);
      expect(result.adjustments[0].entryId).toBe('9000');
      expect(result.balance).toMatchObject({
        holderType: 'MERCHANT',
        holderId: MERCHANT_ID,
        balanceActive: '12500.50',
        balancePending: '0.00',
        balanceReserved: '5000.00',
      });
    });

    it('moves a stranded reservation back to AVAILABLE in one request, locking buckets in the ledger order', async () => {
      // Listed RESERVED first on purpose: the locks must still go AVAILABLE, RESERVED.
      const result = await service.create(
        admin,
        body([
          leg(BalanceBucketEnum.RESERVED, BalanceDirectionEnum.DEBIT, '5000'),
          leg(BalanceBucketEnum.AVAILABLE, BalanceDirectionEnum.CREDIT, '5000'),
        ]),
      );

      expect(lockOrder()).toEqual([
        `advisory:balance-adjustment:MERCHANT:${MERCHANT_ID}`,
        'bucket:AVAILABLE',
        'bucket:RESERVED',
        'held',
      ]);
      expect(rows.map((r) => [r.bucket, r.direction])).toEqual([
        ['AVAILABLE', 'CREDIT'],
        ['RESERVED', 'DEBIT'],
      ]);
      expect(entries.map((e) => e.sourceId)).toEqual(rows.map((r) => r.id));
      expect(result.adjustments.map((a) => a.entryId)).toEqual([
        '9000',
        '9001',
      ]);
      expect(result.balance).toMatchObject({
        balanceActive: '15000.00',
        balanceReserved: '0.00',
      });
      expect(master.$transaction).toHaveBeenCalledTimes(1);
    });

    it('refuses to release money a PENDING payout or withdrawal still holds in RESERVED', async () => {
      heldReserved = '3000.00';

      const failure = await failureOf(
        service.create(
          admin,
          body([
            leg(
              BalanceBucketEnum.RESERVED,
              BalanceDirectionEnum.DEBIT,
              '2000.01',
            ),
            leg(
              BalanceBucketEnum.AVAILABLE,
              BalanceDirectionEnum.CREDIT,
              '2000.01',
            ),
          ]),
        ),
      );

      expect(failure).toMatchObject({
        statusCode: 422,
        code: 'INSUFFICIENT_BALANCE',
        message:
          "MERCHANT 12's RESERVED balance is 5000.00, and PENDING payouts or withdrawals still hold 3000.00 of it, so at most 2000.00 can be debited. Release a pending one by resolving the payout or rejecting the withdrawal, not by an adjustment",
      });
      expect(Object.keys(failure.fields ?? {})).toEqual(['legs.0.amount']);
      nothingWritten();

      // The stranded part, the 2000.00 no pending transaction holds, can go.
      await service.create(
        admin,
        body([
          leg(BalanceBucketEnum.RESERVED, BalanceDirectionEnum.DEBIT, '2000'),
          leg(BalanceBucketEnum.AVAILABLE, BalanceDirectionEnum.CREDIT, '2000'),
        ]),
      );
      expect(snapshot.RESERVED).toBe('3000.00');
    });

    it('reads what PENDING payouts hold only when RESERVED is debited', async () => {
      await service.create(
        admin,
        body([
          leg(BalanceBucketEnum.RESERVED, BalanceDirectionEnum.CREDIT, '1'),
          leg(BalanceBucketEnum.AVAILABLE, BalanceDirectionEnum.DEBIT, '1'),
        ]),
      );

      expect(lockOrder()).not.toContain('held');
    });

    it('allows a debit down to exactly zero', async () => {
      await service.create(
        admin,
        body([
          leg(
            BalanceBucketEnum.RESERVED,
            BalanceDirectionEnum.DEBIT,
            '5000.00',
          ),
        ]),
      );

      expect(snapshot.RESERVED).toBe('0.00');
    });

    it('refuses a debit that would take a bucket below zero, and writes nothing', async () => {
      const failure = await failureOf(
        service.create(
          admin,
          body([
            leg(BalanceBucketEnum.AVAILABLE, BalanceDirectionEnum.CREDIT, '1'),
            leg(
              BalanceBucketEnum.RESERVED,
              BalanceDirectionEnum.DEBIT,
              '5000.01',
            ),
          ]),
        ),
      );

      expect(failure).toEqual({
        statusCode: 422,
        code: 'INSUFFICIENT_BALANCE',
        message:
          "MERCHANT 12's RESERVED balance is 5000.00, so a debit of 5000.01 would take it below zero",
        fields: {
          'legs.1.amount':
            "MERCHANT 12's RESERVED balance is 5000.00, so a debit of 5000.01 would take it below zero",
        },
      });
      nothingWritten();
    });

    it('refuses a debit on a bucket that has never held anything', async () => {
      const failure = await failureOf(
        service.create(
          admin,
          body([
            leg(BalanceBucketEnum.PENDING, BalanceDirectionEnum.DEBIT, '1'),
          ]),
        ),
      );

      expect(failure.statusCode).toBe(422);
      expect(failure.fields).toEqual({
        'legs.0.amount':
          "MERCHANT 12's PENDING balance is 0.00, so a debit of 1.00 would take it below zero",
      });
      nothingWritten();
    });

    it('refuses an identical adjustment saved in the last minute, and writes nothing', async () => {
      tx.balanceAdjustment.findFirst.mockResolvedValue({
        id: 88,
        bucket: 'AVAILABLE',
        direction: 'CREDIT',
        amount: new Decimal('2500'),
        createdAt: new Date(Date.now() - 12_000),
      });

      const request = body([
        leg(BalanceBucketEnum.AVAILABLE, BalanceDirectionEnum.CREDIT, '2500'),
      ]);
      const failure = await failureOf(service.create(admin, request));

      expect(failure.statusCode).toBe(409);
      expect(failure.message).toBe(
        'An identical adjustment (MERCHANT 12, CREDIT 2500.00 on AVAILABLE, same reason) was saved 12 seconds ago, as adjustment 88. If a second one is intended, wait a minute or say in the reason how it differs.',
      );
      nothingWritten();

      const [{ where }] = tx.balanceAdjustment.findFirst.mock.calls[0] as [
        { where: Record<string, unknown> & { createdAt: { gte: Date } } },
      ];
      expect(where).toMatchObject({
        holderType: 'MERCHANT',
        holderId: MERCHANT_ID,
        reason: request.reason,
        OR: [{ bucket: 'AVAILABLE', direction: 'CREDIT', amount: '2500.00' }],
      });
      expect(Date.now() - where.createdAt.gte.getTime()).toBeGreaterThanOrEqual(
        DUPLICATE_ADJUSTMENT_WINDOW_MS - 1000,
      );
      // Checked after the advisory lock, so a simultaneous submit is seen.
      expect(lockOrder()[0]).toMatch(/^advisory:/);
    });

    it('refuses a zero amount and a bucket named twice before opening a transaction', async () => {
      const failure = await failureOf(
        service.create(
          admin,
          body([
            leg(
              BalanceBucketEnum.AVAILABLE,
              BalanceDirectionEnum.CREDIT,
              '0.00',
            ),
            leg(BalanceBucketEnum.AVAILABLE, BalanceDirectionEnum.DEBIT, '10'),
          ]),
        ),
      );

      expect(failure).toMatchObject({
        statusCode: 422,
        code: 'VALIDATION_FAILED',
        fields: {
          'legs.0.amount': 'amount must be greater than 0',
          'legs.1.bucket':
            'AVAILABLE is in more than one leg; combine them into one',
        },
      });
      expect(master.$transaction).not.toHaveBeenCalled();
    });

    it('takes the INTERNAL holder only as 0, without a lookup', async () => {
      const wrong = await failureOf(
        service.create(
          admin,
          body(
            [
              leg(
                BalanceBucketEnum.AVAILABLE,
                BalanceDirectionEnum.CREDIT,
                '1',
              ),
            ],
            {
              holderType: BalanceHolderTypeEnum.INTERNAL,
              holderId: 5,
            },
          ),
        ),
      );
      expect(wrong).toMatchObject({
        statusCode: 422,
        fields: { holderId: 'The INTERNAL holder is always 0' },
      });

      await service.create(
        admin,
        body(
          [leg(BalanceBucketEnum.AVAILABLE, BalanceDirectionEnum.CREDIT, '1')],
          {
            holderType: BalanceHolderTypeEnum.INTERNAL,
            holderId: 0,
          },
        ),
      );
      expect(rows[0]).toMatchObject({ holderType: 'INTERNAL', holderId: 0 });
      expect(master.merchantDetail.findUnique).not.toHaveBeenCalled();
      expect(master.agentDetail.findUnique).not.toHaveBeenCalled();
    });

    it('answers 404 for a merchant or agent with no detail row', async () => {
      master.merchantDetail.findUnique.mockResolvedValue(null);
      master.agentDetail.findUnique.mockResolvedValue(null);
      const credit = [
        leg(BalanceBucketEnum.AVAILABLE, BalanceDirectionEnum.CREDIT, '1'),
      ];

      expect(
        await failureOf(service.create(admin, body(credit))),
      ).toMatchObject({
        statusCode: 404,
        message: 'Merchant 12 not found',
      });
      expect(
        await failureOf(
          service.create(
            admin,
            body(credit, {
              holderType: BalanceHolderTypeEnum.AGENT,
              holderId: 40,
            }),
          ),
        ),
      ).toMatchObject({ statusCode: 404, message: 'Agent 40 not found' });
      expect(master.agentDetail.findUnique).toHaveBeenCalledWith({
        where: { userId: 40 },
        select: { id: true },
      });
      expect(master.$transaction).not.toHaveBeenCalled();
    });

    it('stores an empty evidence as null', async () => {
      await service.create(
        admin,
        body(
          [leg(BalanceBucketEnum.AVAILABLE, BalanceDirectionEnum.CREDIT, '1')],
          {
            evidence: '',
          },
        ),
      );

      expect(rows[0].evidence).toBeNull();
    });

    it('serializes to JSON: the BigInt entry id as a string, money fixed to 2 places, a Jakarta date', async () => {
      const result = await service.create(
        admin,
        body([
          leg(BalanceBucketEnum.AVAILABLE, BalanceDirectionEnum.CREDIT, '7'),
        ]),
      );

      const json = JSON.parse(JSON.stringify(instanceToPlain(result))) as {
        adjustments: Record<string, unknown>[];
        balance: Record<string, unknown>;
      };

      expect(json.adjustments[0]).toMatchObject({
        id: 100,
        entryId: '9000',
        amount: '7.00',
        createdBy: ADMIN_ID,
      });
      expect(json.adjustments[0].createdAt).toMatch(/\+07:00$/);
      expect(json.balance.balanceActive).toBe('10007.00');
    });
  });

  describe('findAll', () => {
    const pageable = { page: 1, size: 20 };

    it('wants holderType and holderId together', async () => {
      const filter: FilterBalanceAdjustmentDto = {
        holderType: BalanceHolderTypeEnum.MERCHANT,
      };

      expect(await failureOf(service.findAll(pageable, filter))).toMatchObject({
        statusCode: 422,
        fields: {
          holderId: 'holderType and holderId are given together, or not at all',
        },
      });
    });

    it("lists one holder's adjustments newest first, with their entry ids", async () => {
      entries.push({
        id: BigInt(9005),
        sourceId: 101,
        reason: BalanceReasonEnum.MANUAL_ADJUSTMENT,
        sourceType: BalanceSourceTypeEnum.ADJUSTMENT,
      });
      slave.balanceAdjustment.count.mockResolvedValue(1);
      slave.balanceAdjustment.findMany.mockResolvedValue([
        {
          id: 101,
          holderType: 'MERCHANT',
          holderId: MERCHANT_ID,
          bucket: 'AVAILABLE',
          direction: 'CREDIT',
          amount: new Decimal('10'),
          reason: 'r',
          evidence: null,
          createdAt: new Date(),
          createdBy: ADMIN_ID,
        },
      ]);

      const page = await service.findAll(pageable, {
        holderType: BalanceHolderTypeEnum.MERCHANT,
        holderId: MERCHANT_ID,
      });

      expect(slave.balanceAdjustment.findMany).toHaveBeenCalledWith({
        where: { holderType: 'MERCHANT', holderId: MERCHANT_ID },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 0,
        take: 20,
      });
      expect(page.pagination.totalCount).toBe(1);
      expect(page.data[0]).toMatchObject({ id: 101, entryId: '9005' });
    });
  });

  it('both routes are SUPER_ADMIN and ADMIN only', () => {
    for (const handler of ['createAdjustment', 'findAdjustments'] as const) {
      expect(
        Reflect.getMetadata(ROLES_KEY, BalanceController.prototype[handler]),
      ).toEqual([ROLE.SUPER_ADMIN, ROLE.ADMIN]);
    }
  });

  describe('request body, through the app validation pipe', () => {
    const pipe = new CustomValidationPipe();

    const parse = async (
      metatype: ArgumentMetadata['metatype'],
      value: unknown,
    ) => {
      try {
        return {
          dto: (await pipe.transform(value, {
            type: 'body',
            metatype,
          })) as Record<string, unknown>,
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

    const valid = {
      holderType: 'MERCHANT',
      holderId: '12',
      reason: '  stranded reservation  ',
      legs: [{ bucket: 'AVAILABLE', direction: 'CREDIT', amount: '10.5' }],
    };

    it('accepts a numeric-string holderId and trims the reason', async () => {
      const { dto } = await parse(CreateBalanceAdjustmentDto, valid);

      expect(dto).toMatchObject({
        holderId: 12,
        reason: 'stranded reservation',
      });
    });

    it('requires a reason that is not blank', async () => {
      expect(
        (await parse(CreateBalanceAdjustmentDto, { ...valid, reason: '   ' }))
          .fields,
      ).toEqual({ reason: 'reason should not be empty' });
      expect(
        Object.keys(
          (
            await parse(CreateBalanceAdjustmentDto, {
              ...valid,
              reason: undefined,
            })
          ).fields ?? {},
        ),
      ).toEqual(['reason']);
    });

    it('takes one to three legs, each with a known bucket, a direction and a money string', async () => {
      const fieldsOf = async (legs: unknown) =>
        Object.keys(
          (await parse(CreateBalanceAdjustmentDto, { ...valid, legs }))
            .fields ?? {},
        );

      expect(await fieldsOf([])).toEqual(['legs']);
      expect(await fieldsOf(Array(4).fill(valid.legs[0]))).toEqual(['legs']);
      expect(
        await fieldsOf([{ bucket: 'SPARE', direction: 'CREDIT', amount: '1' }]),
      ).toEqual(['legs.0.bucket']);
      expect(
        await fieldsOf([{ bucket: 'AVAILABLE', direction: 'UP', amount: '1' }]),
      ).toEqual(['legs.0.direction']);
      expect(
        await fieldsOf([
          { bucket: 'AVAILABLE', direction: 'CREDIT', amount: '1.234' },
        ]),
      ).toEqual(['legs.0.amount']);
      expect(
        await fieldsOf([
          { bucket: 'AVAILABLE', direction: 'CREDIT', amount: 5 },
        ]),
      ).toEqual(['legs.0.amount']);
    });

    it('refuses an unknown holderType and a reason or evidence over 500 characters', async () => {
      const { fields } = await parse(CreateBalanceAdjustmentDto, {
        ...valid,
        holderType: 'PROVIDER',
        reason: 'x'.repeat(501),
        evidence: 'y'.repeat(501),
      });

      expect(Object.keys(fields ?? {}).sort()).toEqual([
        'evidence',
        'holderType',
        'reason',
      ]);
    });
  });
});
