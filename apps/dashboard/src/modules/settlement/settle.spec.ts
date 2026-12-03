import { ROLE } from '@app/microservice';
import { ArgumentMetadata } from '@nestjs/common';
import { instanceToPlain } from 'class-transformer';
import { ROLES_KEY } from '../../auth/decorator/roles.decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { InvalidRequestException } from '../../shared/exception/invalid-request.exception';
import { CustomValidationPipe } from '../../shared/pipe';
import {
  SETTLE_MAX_IDS,
  SettleResultDto,
  SettleUnsettledDto,
} from './dto/settle-unsettled.dto';
import { SettlementController, settleMessage } from './settlement.controller';
import { SettlementService } from './settlement.service';

/** See topup.service.spec.ts: the generated client cannot load in a spec. */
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

/**
 * B8's Settle: "settle the selected rows' merchants now, under their policies".
 *
 * Against a faked database and the settlement engine's own policy functions,
 * so what Settle says will happen is what the engine's run will do. Pins that
 * it queues runs rather than moving money, that the policy still decides, and
 * that each selected row is answered.
 */
describe('settlement settle (B8)', () => {
  // 12:00 in Jakarta.
  const NOW = new Date('2026-12-03T05:00:00.000Z');
  const ADMIN_ID = 2;
  const admin = new AuthInfoDto({
    userId: ADMIN_ID,
    profileId: 1,
    role: ROLE.ADMIN,
  });

  /** Releases at 10:00 and 15:00 Jakarta: at noon, the 10:00 batch is due. */
  const scheduled = {
    mode: 'SCHEDULED',
    delayDays: null,
    releaseTimes: ['10:00', '15:00'],
    businessDaysOnly: false,
  };

  const purchase = (id: number, over: Record<string, unknown> = {}) => ({
    id,
    merchantId: 27,
    paymentMethodName: 'QRIS',
    status: 'SUCCESS',
    // 09:30 Jakarta: before the 10:00 release, so due.
    paidAt: new Date('2026-12-03T02:30:00.000Z'),
    batchSettlementId: null,
    ...over,
  });

  let master: {
    purchaseTransaction: { findMany: jest.Mock };
    purchaseFeeDetail: { findMany: jest.Mock };
    merchantSettlementPolicy: { findFirst: jest.Mock };
    upstreamSettlementWindow: { findMany: jest.Mock };
    settlementRun: { findFirst: jest.Mock; create: jest.Mock };
  };
  let service: SettlementService;

  /** These purchases exist, every one with a fee breakdown unless listed. */
  const given = (
    rows: ReturnType<typeof purchase>[],
    noFees: number[] = [],
  ) => {
    master.purchaseTransaction.findMany.mockResolvedValue(rows);
    master.purchaseFeeDetail.findMany.mockResolvedValue(
      rows
        .filter((row) => !noFees.includes(row.id))
        .map((row) => ({ purchaseId: row.id })),
    );
  };

  const outcomes = (result: SettleResultDto) =>
    result.purchases.map((row) => [row.id, row.outcome]);

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate'] });
    let nextRunId = 500;
    master = {
      purchaseTransaction: { findMany: jest.fn().mockResolvedValue([]) },
      purchaseFeeDetail: { findMany: jest.fn().mockResolvedValue([]) },
      merchantSettlementPolicy: {
        findFirst: jest.fn().mockResolvedValue(scheduled),
      },
      upstreamSettlementWindow: { findMany: jest.fn().mockResolvedValue([]) },
      settlementRun: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(() => Promise.resolve({ id: nextRunId++ })),
      },
    };
    service = new SettlementService({} as never, master as never);
  });

  afterEach(() => jest.useRealTimers());

  it('queues one run due now for a merchant and method with a due purchase, recorded as the admin’s', async () => {
    given([purchase(101)]);

    const result = await service.settle(admin, { ids: [101] });

    expect(master.settlementRun.create).toHaveBeenCalledWith({
      data: {
        merchantId: 27,
        paymentMethodName: 'QRIS',
        dueAt: NOW,
        createdBy: ADMIN_ID,
      },
      select: { id: true },
    });
    expect(result.runs).toEqual([
      {
        runId: 500,
        merchantId: 27,
        paymentMethodName: 'QRIS',
        alreadyQueued: false,
      },
    ]);
    expect(outcomes(result)).toEqual([[101, 'DUE']]);
  });

  it('looks the policy up as the engine does: most specific in force, then the default', async () => {
    given([purchase(101)]);

    await service.settle(admin, { ids: [101] });

    expect(master.merchantSettlementPolicy.findFirst).toHaveBeenCalledWith({
      where: {
        merchantId: 27,
        paymentMethodName: { in: ['QRIS', '*'] },
        effectiveFrom: { lte: NOW },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: NOW } }],
        deletedAt: null,
      },
      orderBy: [{ paymentMethodName: 'desc' }, { effectiveFrom: 'desc' }],
    });
  });

  it('leaves a purchase its policy does not release yet, and says when it will', async () => {
    // 11:00 Jakarta: after the 10:00 release, so it waits for 15:00.
    given([purchase(102, { paidAt: new Date('2026-12-03T04:00:00.000Z') })]);

    const result = await service.settle(admin, { ids: [102] });

    expect(master.settlementRun.create).not.toHaveBeenCalled();
    expect(result.runs).toEqual([]);
    const [row] = instanceToPlain(result.purchases) as Record<
      string,
      unknown
    >[];
    expect(row).toEqual({
      id: 102,
      outcome: 'NOT_DUE_YET',
      // 15:00 Jakarta, in the API's offset.
      releaseAt: '2026-12-03T15:00:00+07:00',
      detail: "Not due yet under merchant 27's SCHEDULED policy",
    });
  });

  it('answers every selected row, in the order sent, once each', async () => {
    given(
      [
        purchase(101),
        purchase(102, { paidAt: new Date('2026-12-03T04:00:00.000Z') }),
        purchase(103, { batchSettlementId: 9 }),
        purchase(104, { status: 'FAILED', paidAt: null }),
        purchase(105),
      ],
      [105],
    );

    const result = await service.settle(admin, {
      ids: [105, 104, 103, 102, 101, 999, 101],
    });

    expect(outcomes(result)).toEqual([
      [105, 'NOT_SETTLEABLE'],
      [104, 'NOT_SETTLEABLE'],
      [103, 'ALREADY_SETTLED'],
      [102, 'NOT_DUE_YET'],
      [101, 'DUE'],
      [999, 'NOT_FOUND'],
    ]);
    expect(result.purchases[0].detail).toMatch(/no fee breakdown/);
    expect(result.purchases[1].detail).toBe(
      'It is FAILED; only a paid purchase is settled',
    );
    expect(master.purchaseTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: [105, 104, 103, 102, 101, 999] }, deletedAt: null },
      }),
    );
    expect(master.settlementRun.create).toHaveBeenCalledTimes(1);
  });

  it('queues one run per merchant and method', async () => {
    given([
      purchase(101),
      purchase(102),
      purchase(201, { merchantId: 31 }),
      purchase(202, { merchantId: 31, paymentMethodName: 'VA' }),
    ]);

    const result = await service.settle(admin, { ids: [101, 102, 201, 202] });

    expect(
      result.runs.map((run) => [run.merchantId, run.paymentMethodName]),
    ).toEqual([
      [27, 'QRIS'],
      [31, 'QRIS'],
      [31, 'VA'],
    ]);
  });

  it('adds no run when one is already waiting for that merchant and method', async () => {
    given([purchase(101)]);
    master.settlementRun.findFirst.mockResolvedValue({ id: 77 });

    const result = await service.settle(admin, { ids: [101] });

    expect(master.settlementRun.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { merchantId: 27, paymentMethodName: 'QRIS', status: 'PENDING' },
      }),
    );
    expect(master.settlementRun.create).not.toHaveBeenCalled();
    expect(result.runs).toEqual([
      {
        runId: 77,
        merchantId: 27,
        paymentMethodName: 'QRIS',
        alreadyQueued: true,
      },
    ]);
    expect(outcomes(result)).toEqual([[101, 'DUE']]);
  });

  it('settles everything at once under an INSTANT policy', async () => {
    master.merchantSettlementPolicy.findFirst.mockResolvedValue({
      ...scheduled,
      mode: 'INSTANT',
      releaseTimes: [],
    });
    given([purchase(101, { paidAt: new Date(NOW.getTime() - 1000) })]);

    expect(outcomes(await service.settle(admin, { ids: [101] }))).toEqual([
      [101, 'DUE'],
    ]);
  });

  describe('where the engine would skip or refuse, it says so and queues nothing', () => {
    const refused = async () => {
      given([purchase(101)]);
      const result = await service.settle(admin, { ids: [101] });
      expect(master.settlementRun.create).not.toHaveBeenCalled();
      expect(result.runs).toEqual([]);
      expect(result.purchases[0].outcome).toBe('NOT_SETTLEABLE');
      return result.purchases[0].detail;
    };

    it('no policy in force', async () => {
      master.merchantSettlementPolicy.findFirst.mockResolvedValue(null);
      expect(await refused()).toBe(
        'Merchant 27 has no settlement policy in force for QRIS',
      );
    });

    it('a business-days-only policy', async () => {
      master.merchantSettlementPolicy.findFirst.mockResolvedValue({
        ...scheduled,
        businessDaysOnly: true,
      });
      expect(await refused()).toMatch(/business-days-only/);
    });

    it('FOLLOW_UPSTREAM with no window, or with several', async () => {
      master.merchantSettlementPolicy.findFirst.mockResolvedValue({
        ...scheduled,
        mode: 'FOLLOW_UPSTREAM',
        releaseTimes: [],
      });
      expect(await refused()).toMatch(/No upstream settlement window/);

      const window = {
        settlementOffset: 0,
        settlementTime: '15:00',
        timezone: 'Asia/Jakarta',
      };
      master.upstreamSettlementWindow.findMany.mockResolvedValue([
        window,
        window,
      ]);
      expect(await refused()).toMatch(/2 upstream settlement windows/);
    });
  });

  it('FOLLOW_UPSTREAM settles by the method’s one window', async () => {
    master.merchantSettlementPolicy.findFirst.mockResolvedValue({
      ...scheduled,
      mode: 'FOLLOW_UPSTREAM',
      releaseTimes: [],
    });
    // H+1 at 10:00 Jakarta: yesterday's purchase is due, today's is not.
    master.upstreamSettlementWindow.findMany.mockResolvedValue([
      {
        settlementOffset: 1,
        settlementTime: '10:00',
        timezone: 'Asia/Jakarta',
      },
    ]);
    given([
      purchase(101, { paidAt: new Date('2026-12-02T02:30:00.000Z') }),
      purchase(102),
    ]);

    const result = await service.settle(admin, { ids: [101, 102] });

    expect(master.upstreamSettlementWindow.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          paymentMethodName: 'QRIS',
        }) as unknown,
      }),
    );
    expect(outcomes(result)).toEqual([
      [101, 'DUE'],
      [102, 'NOT_DUE_YET'],
    ]);
    expect(result.runs).toHaveLength(1);
  });

  describe('the route', () => {
    it('is SUPER_ADMIN and ADMIN only', () => {
      expect(Reflect.getMetadata(ROLES_KEY, SettlementController)).toEqual([
        ROLE.SUPER_ADMIN,
        ROLE.ADMIN,
      ]);
    });

    it('answers 201 when it queued a run, with the outcome of each row and a line saying what will happen', async () => {
      given([
        purchase(101),
        purchase(102, { paidAt: new Date('2026-12-03T04:00:00.000Z') }),
      ]);
      const controller = new SettlementController(service);

      const response = await controller.settle(admin, { ids: [101, 102] });

      expect(response.statusCode).toBe(201);
      expect(response.message).toBe(
        '1 purchase will settle within about 2 minutes (1 run queued). 1 not due yet under its policy.',
      );
      expect(response.data?.purchases).toHaveLength(2);
    });

    it('answers 200 when it queued nothing new', async () => {
      given([purchase(101)]);
      master.settlementRun.findFirst.mockResolvedValue({ id: 77 });
      const controller = new SettlementController(service);

      const response = await controller.settle(admin, { ids: [101] });

      expect(response.statusCode).toBe(200);
      expect(response.message).toBe(
        '1 purchase will settle within about 2 minutes (1 run already waiting).',
      );
    });

    it.each([
      [
        {
          runs: [],
          purchases: [{ outcome: 'NOT_DUE_YET' }, { outcome: 'NOT_FOUND' }],
        },
        'Nothing is due to settle, so no run was queued. 1 not due yet under its policy. 1 not found.',
      ],
      [
        {
          runs: [{ alreadyQueued: false }, { alreadyQueued: true }],
          purchases: [
            { outcome: 'DUE' },
            { outcome: 'DUE' },
            { outcome: 'DUE' },
            { outcome: 'ALREADY_SETTLED' },
            { outcome: 'NOT_SETTLEABLE' },
          ],
        },
        "3 purchases will settle within about 2 minutes (1 run queued, 1 run already waiting). 1 already settled. 1 can't be settled.",
      ],
    ])('says it plainly: %#', (result, message) => {
      expect(settleMessage(result as never)).toBe(message);
    });

    describe('request shape, through the app validation pipe', () => {
      const pipe = new CustomValidationPipe();
      const parse = async (value: unknown) => {
        try {
          return {
            dto: (await pipe.transform(value, {
              type: 'body',
              metatype: SettleUnsettledDto as ArgumentMetadata['metatype'],
            })) as SettleUnsettledDto,
          };
        } catch (error) {
          if (!(error instanceof InvalidRequestException)) throw error;
          return { fields: error.getResponseDto().error?.fields };
        }
      };

      it('takes the ids as strings or numbers', async () => {
        expect((await parse({ ids: ['101', 102] })).dto).toEqual({
          ids: [101, 102],
        });
      });

      it.each([
        ['none', { ids: [] }],
        ['missing', {}],
        ['not ids', { ids: ['abc'] }],
        ['zero', { ids: [0] }],
        [
          'too many',
          { ids: Array.from({ length: SETTLE_MAX_IDS + 1 }, (_, i) => i + 1) },
        ],
      ])('refuses %s with a 422 on ids', async (_, body) => {
        expect(Object.keys((await parse(body)).fields ?? {})).toEqual(['ids']);
      });
    });
  });
});
