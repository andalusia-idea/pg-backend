import { ProviderNameEnum, ROLE } from '@app/microservice';
import { ROLES_KEY } from '../auth/decorator/roles.decorator';
import { InvalidRequestException } from '../shared/exception/invalid-request.exception';
import { SuperAdminController } from './super-admin.controller';
import { SuperAdminService } from './super-admin.service';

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

type StoredProvider = { name: string; deletedAt: Date | null };
type LiveWindow = {
  providerName: string;
  paymentMethodName: string;
  label: string;
  effectiveFrom: Date;
};

describe('SuperAdminService', () => {
  let providerFindMany: jest.Mock;
  let providerUpdate: jest.Mock;
  let baseFeeFindMany: jest.Mock;
  let windowFindMany: jest.Mock;
  let transaction: jest.Mock;
  let service: SuperAdminService;

  const stored = (name: string, retired = false): StoredProvider => ({
    name,
    deletedAt: retired ? new Date('2026-11-01T00:00:00Z') : null,
  });

  beforeEach(() => {
    providerFindMany = jest.fn().mockResolvedValue([]);
    providerUpdate = jest.fn((args: unknown) => args);
    baseFeeFindMany = jest.fn().mockResolvedValue([]);
    windowFindMany = jest.fn().mockResolvedValue([]);
    transaction = jest.fn((ops: unknown[]) => Promise.resolve(ops));

    service = new SuperAdminService({
      provider: { findMany: providerFindMany, update: providerUpdate },
      baseFee: { findMany: baseFeeFindMany },
      upstreamSettlementWindow: { findMany: windowFindMany },
      $transaction: transaction,
    } as never);
  });

  /** The 422's field messages, or a failure if it answered something else. */
  const fieldsOf = async (
    promise: Promise<unknown>,
  ): Promise<Record<string, string>> => {
    try {
      await promise;
    } catch (error) {
      if (!(error instanceof InvalidRequestException)) throw error;
      const body = error.getResponseDto() as unknown as {
        statusCode: number;
        error: { code: string; fields: Record<string, string> };
      };
      expect(body.statusCode).toBe(422);
      expect(body.error.code).toBe('VALIDATION_FAILED');
      return body.error.fields;
    }
    throw new Error('expected a 422');
  };

  /**
   * B25. Settlement reads windows by method with no provider filter, and the
   * window upsert refuses a retired provider, so a window left in force when
   * its provider is retired could never be closed.
   */
  describe('retireProvider and settlement windows (B25)', () => {
    const inForce = (label: string): LiveWindow => ({
      providerName: ProviderNameEnum.JATELINDO,
      paymentMethodName: 'TRANSFERBANK',
      label,
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    });

    it('refuses a provider with a window in force, naming it, and changes nothing', async () => {
      providerFindMany.mockResolvedValue([stored(ProviderNameEnum.JATELINDO)]);
      windowFindMany.mockResolvedValue([
        inForce('BATCH_1'),
        inForce('BATCH_2'),
      ]);

      const fields = await fieldsOf(
        service.retireProvider([{ name: ProviderNameEnum.JATELINDO }]),
      );

      expect(fields['[0].name']).toBe(
        'still has 2 settlement windows in force or upcoming ' +
          '(TRANSFERBANK BATCH_1, TRANSFERBANK BATCH_2) - close those first by ' +
          'setting their effectiveTo, because retiring leaves them in force and ' +
          'the window upsert refuses a retired provider',
      );
      expect(transaction).not.toHaveBeenCalled();
      expect(providerUpdate).not.toHaveBeenCalled();
    });

    it('refuses an upcoming window too, with the date it starts', async () => {
      const from = new Date(Date.now() + 7 * 24 * 3_600_000);
      providerFindMany.mockResolvedValue([stored(ProviderNameEnum.MOTIONPAY)]);
      windowFindMany.mockResolvedValue([
        {
          providerName: ProviderNameEnum.MOTIONPAY,
          paymentMethodName: 'QRIS',
          label: 'DAILY',
          effectiveFrom: from,
        },
      ]);

      const fields = await fieldsOf(
        service.retireProvider([{ name: ProviderNameEnum.MOTIONPAY }]),
      );

      expect(fields['[0].name']).toContain(
        `1 settlement window in force or upcoming (QRIS DAILY from ${from.toISOString()})`,
      );
    });

    it('asks only for windows that have not ended, of the providers named', async () => {
      providerFindMany.mockResolvedValue([stored(ProviderNameEnum.TELEANJAR)]);

      const before = Date.now();
      await service.retireProvider([{ name: ProviderNameEnum.TELEANJAR }]);

      const [{ where }] = windowFindMany.mock.calls[0] as [
        {
          where: {
            providerName: { in: string[] };
            deletedAt: null;
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: Date } }];
          };
        },
      ];
      expect(where.providerName).toEqual({ in: [ProviderNameEnum.TELEANJAR] });
      expect(where.deletedAt).toBeNull();
      expect(where.OR[0]).toEqual({ effectiveTo: null });
      expect(where.OR[1].effectiveTo.gt.getTime()).toBeGreaterThanOrEqual(
        before,
      );
    });

    it('retires a provider whose windows have all ended', async () => {
      // The query leaves ended and retired windows out, so none come back.
      providerFindMany.mockResolvedValue([stored(ProviderNameEnum.TELEANJAR)]);

      await service.retireProvider([{ name: ProviderNameEnum.TELEANJAR }]);

      expect(providerUpdate).toHaveBeenCalledTimes(1);
      expect(providerUpdate.mock.calls[0][0]).toMatchObject({
        where: { name: ProviderNameEnum.TELEANJAR },
      });
    });

    it('names an active base fee and a window in one message', async () => {
      providerFindMany.mockResolvedValue([stored(ProviderNameEnum.JATELINDO)]);
      baseFeeFindMany.mockResolvedValue([
        {
          providerName: ProviderNameEnum.JATELINDO,
          paymentMethodName: 'TRANSFERBANK',
          transactionType: 'DISBURSEMENT',
        },
      ]);
      windowFindMany.mockResolvedValue([inForce('BATCH_1')]);

      const fields = await fieldsOf(
        service.retireProvider([{ name: ProviderNameEnum.JATELINDO }]),
      );

      const [fees, windows] = fields['[0].name'].split('; ');
      expect(fees).toContain(
        '1 active base fee (JATELINDO_TRANSFERBANK_DISBURSEMENT)',
      );
      expect(windows).toContain('1 settlement window in force or upcoming');
    });

    it('tells an already-retired provider with a live window how to recover', async () => {
      providerFindMany.mockResolvedValue([
        stored(ProviderNameEnum.JATELINDO, true),
      ]);
      windowFindMany.mockResolvedValue([inForce('BATCH_1')]);

      const fields = await fieldsOf(
        service.retireProvider([{ name: ProviderNameEnum.JATELINDO }]),
      );

      expect(fields['[0].name']).toContain(
        'it is already retired, so re-activate it, close those by setting ' +
          'their effectiveTo, and retire it again',
      );
    });

    it('reports each provider against its own index', async () => {
      providerFindMany.mockResolvedValue([
        stored(ProviderNameEnum.TELEANJAR),
        stored(ProviderNameEnum.JATELINDO),
      ]);
      windowFindMany.mockResolvedValue([inForce('BATCH_1')]);

      const fields = await fieldsOf(
        service.retireProvider([
          { name: ProviderNameEnum.TELEANJAR },
          { name: ProviderNameEnum.JATELINDO },
        ]),
      );

      expect(Object.keys(fields)).toEqual(['[1].name']);
    });
  });

  /** B24. The enum, served, so the frontend needs no hand copy. */
  describe('findAllProviderName (B24)', () => {
    it('lists every enum name but INTERNAL, in enum order, with where each stands', async () => {
      providerFindMany.mockResolvedValue([
        stored(ProviderNameEnum.INTERNAL),
        stored(ProviderNameEnum.MOTIONPAY),
        stored(ProviderNameEnum.JATELINDO, true),
        stored(ProviderNameEnum.SBI),
      ]);

      const names = await service.findAllProviderName();

      expect(names.map((row) => ({ ...row }))).toEqual([
        { name: 'MOTIONPAY', configured: true, active: true, integrated: true },
        {
          name: 'TELEANJAR',
          configured: false,
          active: false,
          integrated: true,
        },
        {
          name: 'JATELINDO',
          configured: true,
          active: false,
          integrated: true,
        },
        { name: 'SBI', configured: true, active: true, integrated: false },
        { name: 'NOBU', configured: false, active: false, integrated: false },
      ]);
    });

    it('follows the enum, so a new name appears without a code change here', async () => {
      const names = await service.findAllProviderName();

      expect(names.map((row) => row.name)).toEqual(
        Object.values(ProviderNameEnum).filter(
          (name) => name !== ProviderNameEnum.INTERNAL,
        ),
      );
    });

    it('is SUPER_ADMIN only, through the controller', () => {
      const handler = Reflect.get(
        SuperAdminController.prototype,
        'findAllProviderName',
      ) as object;

      expect(
        Reflect.getMetadata(ROLES_KEY, handler) ??
          Reflect.getMetadata(ROLES_KEY, SuperAdminController),
      ).toEqual([ROLE.SUPER_ADMIN]);
    });
  });
});
