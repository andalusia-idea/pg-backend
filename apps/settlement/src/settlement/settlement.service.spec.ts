import { Logger } from '@nestjs/common';
import { SettlementService } from './settlement.service';

/**
 * The generated Prisma client cannot be loaded from a spec: it is emitted as
 * ESM, and `@transaction/prisma` is a tsconfig path the root jest config has
 * no mapper for. `../database` re-exports every provider, and so imports every
 * client, so it is replaced by the one key the service injects. ts-jest hoists
 * these above the imports.
 */
jest.mock('@transaction/prisma', () => ({ Prisma: {} }), { virtual: true });
jest.mock('../database', () => ({
  PRISMA_MASTER_TRANSACTION_PROVIDER_KEY: Symbol('master'),
}));

type Claim = { sql: string; values: unknown[] };

/**
 * B14 (D34). A `'*'` run leaves alone every method its merchant has a policy
 * of its own for, so a method's own terms always win.
 */
describe('SettlementService, a wildcard run (B14)', () => {
  const NOW = new Date('2026-12-03T10:00:00Z');
  const MERCHANT_ID = 27;

  let findFirst: jest.Mock;
  let findMany: jest.Mock;
  let claims: Claim[];
  let logSpy: jest.SpyInstance;
  let service: SettlementService;

  beforeEach(() => {
    claims = [];
    // The merchant's default: '*' INSTANT, which settles within a slot.
    findFirst = jest.fn().mockResolvedValue({
      mode: 'INSTANT',
      delayDays: null,
      releaseTimes: [],
      businessDaysOnly: false,
    });
    findMany = jest
      .fn()
      .mockResolvedValue([
        { paymentMethodName: 'QRIS' },
        { paymentMethodName: 'VIRTUALACCOUNT' },
      ]);

    const tx = {
      settlementBatch: {
        create: jest.fn().mockResolvedValue({ id: 9 }),
        delete: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
      $queryRaw: jest.fn(
        (strings: TemplateStringsArray, ...values: unknown[]) => {
          claims.push({ sql: strings.join('$'), values });
          return Promise.resolve([]);
        },
      ),
    };

    logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    service = new SettlementService(
      {
        merchantSettlementPolicy: { findFirst, findMany },
        $transaction: (work: (client: typeof tx) => unknown) => work(tx),
      } as never,
      { post: jest.fn() } as never,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  /** The array the claim compares `paymentMethodName` against. */
  const skippedIn = (claim: Claim): unknown =>
    claim.values.find((value) => Array.isArray(value));

  it('claims nothing on a method that has its own policy in force', async () => {
    await service.settle(
      { id: 1, merchantId: MERCHANT_ID, paymentMethodName: '*' },
      NOW,
    );

    expect(claims).toHaveLength(1);
    expect(claims[0].sql).toContain('"paymentMethodName" <> ALL(');
    expect(skippedIn(claims[0])).toEqual(['QRIS', 'VIRTUALACCOUNT']);
  });

  it("asks for the policies in force at the run's own now, the same test as the cutoff", async () => {
    await service.settle(
      { id: 1, merchantId: MERCHANT_ID, paymentMethodName: '*' },
      NOW,
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          merchantId: MERCHANT_ID,
          paymentMethodName: { not: '*' },
          effectiveFrom: { lte: NOW },
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: NOW } }],
          deletedAt: null,
        },
        distinct: ['paymentMethodName'],
      }),
    );
    expect(findFirst.mock.calls[0][0].where.effectiveFrom).toEqual({
      lte: NOW,
    });
  });

  it('skips nothing when the merchant has no method policy', async () => {
    findMany.mockResolvedValue([]);

    await service.settle(
      { id: 1, merchantId: MERCHANT_ID, paymentMethodName: '*' },
      NOW,
    );

    expect(skippedIn(claims[0])).toEqual([]);
  });

  it('leaves a method run as it was: no lookup, nothing skipped', async () => {
    await service.settle(
      { id: 2, merchantId: MERCHANT_ID, paymentMethodName: 'QRIS' },
      NOW,
    );

    expect(findMany).not.toHaveBeenCalled();
    expect(skippedIn(claims[0])).toEqual([]);
  });

  it('looks nothing up when no policy is in force at all', async () => {
    findFirst.mockResolvedValue(null);

    await expect(
      service.settle(
        { id: 1, merchantId: MERCHANT_ID, paymentMethodName: '*' },
        NOW,
      ),
    ).resolves.toEqual({ batches: 0, claimed: 0 });
    expect(findMany).not.toHaveBeenCalled();
    expect(claims).toHaveLength(0);
  });

  it('names the skipped methods in the run summary', async () => {
    await service.settle(
      { id: 1, merchantId: MERCHANT_ID, paymentMethodName: '*' },
      NOW,
    );

    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'run settled',
        skippedMethods: ['QRIS', 'VIRTUALACCOUNT'],
      }),
    );
  });
});
