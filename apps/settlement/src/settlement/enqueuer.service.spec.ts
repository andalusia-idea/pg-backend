import {
  isPurchasePaymentMethod,
  PaymentMethodNameEnum,
  PURCHASE_PAYMENT_METHOD_NAMES,
  SettlementModeEnum,
} from '@app/microservice';
import { Logger } from '@nestjs/common';
import { EnqueuerService } from './enqueuer.service';

/**
 * The generated Prisma client cannot be loaded from a spec: it is emitted as
 * ESM, and `@transaction/prisma` is a tsconfig path the root jest config has
 * no mapper for. `../database` re-exports every provider, and so imports every
 * client, so it is replaced by the one key the enqueuer injects. ts-jest
 * hoists these above the imports.
 */
jest.mock('@transaction/prisma', () => ({}), { virtual: true });
jest.mock('../database', () => ({
  PRISMA_MASTER_TRANSACTION_PROVIDER_KEY: Symbol('master'),
}));
// Only the decorator is touched here, and the tick is called directly. Virtual,
// so the suite also runs where `node_modules` predates the dependency.
jest.mock(
  '@nestjs/schedule',
  () => ({
    Cron: () => () => undefined,
    CronExpression: { EVERY_10_MINUTES: '0 */10 * * * *' },
  }),
  { virtual: true },
);

type Window = {
  paymentMethodName: string;
  settlementOffset: number;
  settlementTime: string | null;
  timezone: string;
};

const MERCHANT_ID = 27;

const policy = (
  overrides: Partial<{
    id: number;
    paymentMethodName: string;
    mode: SettlementModeEnum;
    delayDays: number | null;
    releaseTimes: string[];
  }> = {},
) => ({
  id: 1,
  merchantId: MERCHANT_ID,
  paymentMethodName: '*',
  mode: SettlementModeEnum.FOLLOW_UPSTREAM,
  delayDays: null,
  releaseTimes: [],
  businessDaysOnly: false,
  // Far enough back that no boundary is skipped for predating the terms.
  effectiveFrom: new Date('2026-01-01T00:00:00Z'),
  ...overrides,
});

const window = (
  paymentMethodName: string,
  settlementTime = '15:00',
): Window => ({
  paymentMethodName,
  settlementOffset: 1,
  settlementTime,
  timezone: 'Asia/Jakarta',
});

/** The windows the engine seed carries, payout rails included. */
const SEEDED_WINDOWS: Window[] = [
  window(PaymentMethodNameEnum.QRIS),
  window(PaymentMethodNameEnum.VIRTUALACCOUNT, '23:59'),
  // Teleanjar's two batches: deliberate, and the reason the old fan-out
  // logged an error on every tick.
  window(PaymentMethodNameEnum.TRANSFERBANK, '13:00'),
  window(PaymentMethodNameEnum.TRANSFERBANK, '19:00'),
  window(PaymentMethodNameEnum.TRANSFEREWALLET_DANA),
];

/**
 * B26. A `'*'` `FOLLOW_UPSTREAM` policy fans out over purchase methods only,
 * because settlement claims `PurchaseTransaction` and nothing else.
 */
describe('EnqueuerService fan-out', () => {
  let findPolicies: jest.Mock;
  let findWindows: jest.Mock;
  let createMany: jest.Mock;
  let errorSpy: jest.SpyInstance;
  let service: EnqueuerService;

  const enqueue = async (
    policies: ReturnType<typeof policy>[],
    windows: Window[],
  ) => {
    findPolicies.mockResolvedValue(policies);
    findWindows.mockResolvedValue(windows);
    await service.writeToSettlementRun();
  };

  /** The rows the tick tried to insert, as `merchantId:method`. */
  const enqueuedMethods = (): string[] =>
    createMany.mock.calls.flatMap(([{ data }]) =>
      (data as { merchantId: number; paymentMethodName: string }[]).map(
        (row) => `${row.merchantId}:${row.paymentMethodName}`,
      ),
    );

  beforeEach(() => {
    findPolicies = jest.fn();
    findWindows = jest.fn();
    createMany = jest.fn().mockResolvedValue({ count: 1 });

    errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);

    service = new EnqueuerService({
      merchantSettlementPolicy: { findMany: findPolicies },
      upstreamSettlementWindow: { findMany: findWindows },
      settlementRun: { createMany },
    } as never);
  });

  afterEach(() => jest.restoreAllMocks());

  it('enqueues the purchase methods with a window, and no payout rail', async () => {
    await enqueue([policy()], SEEDED_WINDOWS);

    expect(enqueuedMethods().sort()).toEqual([
      `${MERCHANT_ID}:${PaymentMethodNameEnum.QRIS}`,
      `${MERCHANT_ID}:${PaymentMethodNameEnum.VIRTUALACCOUNT}`,
    ]);
  });

  it("no longer logs TRANSFERBANK's two batches as an error on every tick", async () => {
    await enqueue([policy(), policy({ id: 2 })], SEEDED_WINDOWS);

    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('enqueues a boundary that has already passed, for each target', async () => {
    const before = Date.now();
    await enqueue([policy()], SEEDED_WINDOWS);

    const [{ data }] = createMany.mock.calls[0] as [
      { data: { dueAt: Date }[] },
    ];
    for (const row of data) {
      expect(row.dueAt.getTime()).toBeLessThanOrEqual(before);
    }
  });

  it('enqueues nothing when only payout rails have windows', async () => {
    await enqueue(
      [policy()],
      SEEDED_WINDOWS.filter(
        (w) => !isPurchasePaymentMethod(w.paymentMethodName),
      ),
    );

    expect(createMany).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('still refuses two windows on one purchase method', async () => {
    await enqueue(
      [policy()],
      [
        window(PaymentMethodNameEnum.QRIS, '13:00'),
        window(PaymentMethodNameEnum.QRIS, '19:00'),
      ],
    );

    expect(createMany).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0][0]).toMatchObject({
      msg: 'several upstream windows for one method; cannot derive one boundary',
      paymentMethodName: PaymentMethodNameEnum.QRIS,
    });
  });

  /**
   * B26 is the fan-out only. Whether a policy may name a payout rail at all is
   * B27, still open, so a policy that does is enqueued exactly as before.
   */
  it('leaves a policy that names a method itself as it was', async () => {
    await enqueue(
      [
        policy({
          paymentMethodName: PaymentMethodNameEnum.TRANSFEREWALLET_DANA,
        }),
      ],
      SEEDED_WINDOWS,
    );

    expect(enqueuedMethods()).toEqual([
      `${MERCHANT_ID}:${PaymentMethodNameEnum.TRANSFEREWALLET_DANA}`,
    ]);
  });

  it("leaves a '*' policy in another mode as one '*' run", async () => {
    await enqueue(
      [
        policy({
          mode: SettlementModeEnum.FIXED_DELAY,
          delayDays: 1,
          releaseTimes: ['06:00'],
        }),
      ],
      SEEDED_WINDOWS,
    );

    expect(enqueuedMethods()).toEqual([`${MERCHANT_ID}:*`]);
  });
});

describe('isPurchasePaymentMethod', () => {
  it.each(PURCHASE_PAYMENT_METHOD_NAMES)('%s carries a purchase', (name) => {
    expect(isPurchasePaymentMethod(name)).toBe(true);
  });

  it.each(
    Object.values(PaymentMethodNameEnum).filter(
      (name) =>
        !(PURCHASE_PAYMENT_METHOD_NAMES as readonly string[]).includes(name),
    ),
  )('%s is a payout rail', (name) => {
    expect(isPurchasePaymentMethod(name)).toBe(false);
  });

  it("is false for '*' and for USDT", () => {
    expect(isPurchasePaymentMethod('*')).toBe(false);
    expect(isPurchasePaymentMethod('USDT')).toBe(false);
  });
});
