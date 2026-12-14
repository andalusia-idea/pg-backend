import { SettlementModeEnum } from '@app/microservice';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { INSTANT_SLOT_MINUTES } from 'apps/settlement/src/policy';
import { ActionEnum } from './config-merchant.constant';
import { ConfigMerchantController } from './config-merchant.controller';
import { ConfigMerchantService } from './config-merchant.service';
import { MerchantSettlementPolicyDto } from './dto/settlement-policy.dto';

/**
 * Same reason as the other dashboard specs: the generated Prisma client is ESM
 * and has no jest mapper. Only its types and enums are touched here. ts-jest
 * hoists this above the imports.
 */
jest.mock(
  '@dashboard/prisma',
  () =>
    new Proxy({ __esModule: true, PrismaClient: class {} } as never, {
      get: (target: Record<string, unknown>, key: string) =>
        key in target ? target[key] : {},
    }),
  { virtual: true },
);

const MERCHANT_ID = 27;

/**
 * B30, the fee cache. `apps/config` prices purchases and payouts from a Redis
 * copy of a merchant's fees and shareholders, so every write here has to drop
 * that copy - after the commit, or a fee calculation in between puts the old
 * row straight back for the whole TTL, and for deletes as well as writes.
 */
describe('ConfigMerchantService fee cache invalidation (B30)', () => {
  let events: string[];
  let failTransaction: boolean;
  let deleteMerchantFee: jest.Mock;
  let deleteAgentShareholder: jest.Mock;
  let service: ConfigMerchantService;

  beforeEach(() => {
    events = [];
    failTransaction = false;

    const tx = {
      merchantFee: {
        delete: jest.fn(({ where }) => {
          events.push(`db delete fee ${where.merchantId_baseFeeId.baseFeeId}`);
        }),
        upsert: jest.fn(({ where }) => {
          events.push(`db upsert fee ${where.merchantId_baseFeeId.baseFeeId}`);
        }),
      },
      agentShareholder: {
        delete: jest.fn(({ where }) => {
          events.push(
            `db delete shareholder ${where.agentId_merchantId.agentId}`,
          );
        }),
        upsert: jest.fn(({ where }) => {
          events.push(
            `db upsert shareholder ${where.agentId_merchantId.agentId}`,
          );
        }),
      },
    };

    // Prisma's interactive transaction commits when the callback resolves, and
    // only then resolves itself.
    const $transaction = jest.fn(
      async (work: (client: typeof tx) => unknown) => {
        await work(tx);
        if (failTransaction) {
          events.push('rollback');
          throw new Error('serialization failure');
        }
        events.push('commit');
      },
    );

    deleteMerchantFee = jest.fn((merchantId: number, baseFeeId: number) => {
      events.push(`cache delete fee ${merchantId}:${baseFeeId}`);
      return Promise.resolve(1);
    });
    deleteAgentShareholder = jest.fn((merchantId: number) => {
      events.push(`cache delete shareholders ${merchantId}`);
      return Promise.resolve(1);
    });

    service = new ConfigMerchantService(
      { $transaction } as never,
      {} as never,
      { deleteMerchantFee, deleteAgentShareholder } as never,
    );
  });

  const fee = (action: ActionEnum, baseFeeId: number) => ({
    action,
    baseFeeId,
    feeInternalFixed: '600',
    feeInternalPercentage: '0.4',
    feeAgentFixed: '0',
    feeAgentPercentage: '0',
  });

  it('drops the cached fee for every row, deletes included, after the commit', async () => {
    await service.upsertProvider(MERCHANT_ID, [
      fee(ActionEnum.U, 11),
      fee(ActionEnum.D, 12),
      fee(ActionEnum.I, 13),
    ]);

    expect(events).toEqual([
      'db upsert fee 11',
      'db delete fee 12',
      'db upsert fee 13',
      'commit',
      `cache delete fee ${MERCHANT_ID}:11`,
      `cache delete fee ${MERCHANT_ID}:12`,
      `cache delete fee ${MERCHANT_ID}:13`,
    ]);
  });

  it('drops a delete-only batch from the cache too', async () => {
    await service.upsertProvider(MERCHANT_ID, [fee(ActionEnum.D, 12)]);

    expect(deleteMerchantFee).toHaveBeenCalledWith(MERCHANT_ID, 12);
  });

  it('drops each fee once, even when a batch names it twice', async () => {
    await service.upsertProvider(MERCHANT_ID, [
      fee(ActionEnum.U, 11),
      fee(ActionEnum.U, 11),
    ]);

    expect(deleteMerchantFee).toHaveBeenCalledTimes(1);
  });

  it('leaves the cache alone when the transaction rolls back', async () => {
    failTransaction = true;

    await expect(
      service.upsertProvider(MERCHANT_ID, [fee(ActionEnum.U, 11)]),
    ).rejects.toThrow('serialization failure');
    expect(deleteMerchantFee).not.toHaveBeenCalled();
  });

  it('drops the cached shareholders once, after the commit, deletes included', async () => {
    await service.upsertAgentShareholder(MERCHANT_ID, [
      { action: ActionEnum.U, agentId: 5, percentagePerAgent: '60' },
      { action: ActionEnum.U, agentId: 6, percentagePerAgent: '40' },
      { action: ActionEnum.D, agentId: 7, percentagePerAgent: '0' },
    ]);

    expect(events).toEqual([
      'db upsert shareholder 5',
      'db upsert shareholder 6',
      'db delete shareholder 7',
      'commit',
      `cache delete shareholders ${MERCHANT_ID}`,
    ]);
  });
});

/** B30, the `INSTANT` wording. A ten-minute slot, not "immediately". */
describe('MerchantSettlementPolicyDto.releases (B30)', () => {
  const policy = (mode: SettlementModeEnum) =>
    new MerchantSettlementPolicyDto({
      id: 1,
      merchantId: MERCHANT_ID,
      paymentMethodName: '*',
      mode,
      delayDays: null,
      releaseTimes: [],
      businessDaysOnly: false,
      effectiveFrom: new Date('2026-12-01T00:00:00Z'),
      effectiveTo: null,
      deletedAt: null,
    } as never);

  it('describes INSTANT as the settlement slot it is', () => {
    expect(policy(SettlementModeEnum.INSTANT).releases).toBe(
      `within about ${INSTANT_SLOT_MINUTES} minutes of capture`,
    );
    expect(INSTANT_SLOT_MINUTES).toBe(10);
  });

  it('leaves the other modes as they were', () => {
    expect(policy(SettlementModeEnum.FOLLOW_UPSTREAM).releases).toBe(
      'when the upstream settles',
    );
  });
});

/** B30, the leftover route. Nothing called it, and it returned only `{ userId }`. */
describe('GET merchant/:merchantId/interval (B30)', () => {
  it('is gone', () => {
    const paths = Object.getOwnPropertyNames(ConfigMerchantController.prototype)
      .map(
        (name) =>
          Reflect.get(ConfigMerchantController.prototype, name) as object,
      )
      .filter(
        (handler) =>
          Reflect.getMetadata(METHOD_METADATA, handler) !== undefined,
      )
      .map((handler) => Reflect.getMetadata(PATH_METADATA, handler) as string);

    expect(paths).toContain(':merchantId/config');
    expect(paths.filter((path) => path.includes('interval'))).toEqual([]);
  });
});
