import { ROLE } from '@app/microservice';
import { HttpStatus } from '@nestjs/common';
import { ResponseException } from '../../shared/exception/response.exception';
import { AuthInfoDto } from '../dto/auth-info.dto';
import { CallerScopeService } from './caller-scope.service';

/**
 * The generated Prisma client cannot be loaded from a spec - it is emitted as
 * ESM reading `import.meta.url`, and `@dashboard/prisma` is a tsconfig path
 * alias the root jest config has no mapper for. Only `PrismaClient` is needed,
 * as the constructor parameter's runtime type.
 */
jest.mock('@dashboard/prisma', () => ({ PrismaClient: class {} }), {
  virtual: true,
});

/**
 * Which records each role may see.
 *
 * Before this service, the dashboard trusted whatever merchant or agent id the
 * frontend sent, so any logged-in MERCHANT or AGENT could read anyone's data
 * by changing one number. These tests pin the rule for each role, and that a
 * refusal is a 403 rather than an empty list.
 */
describe('CallerScopeService', () => {
  const MERCHANT_ID = 27;
  const AGENT_ID = 40;
  const AGENT_MERCHANTS = [27, 31];
  const OTHER_MERCHANT = 99;

  let findMany: jest.Mock;
  let service: CallerScopeService;

  const as = (role: ROLE, userId: number) =>
    new AuthInfoDto({ userId, profileId: 1, role });

  const admin = as(ROLE.ADMIN, 2);
  const superAdmin = as(ROLE.SUPER_ADMIN, 21);
  const merchant = as(ROLE.MERCHANT, MERCHANT_ID);
  const agent = as(ROLE.AGENT, AGENT_ID);

  /** The HTTP status an `ApiError` carries, or `undefined` for anything else. */
  const statusOf = (error: unknown): number | undefined =>
    error instanceof ResponseException
      ? error.getResponseDto().statusCode
      : undefined;

  /** Asserts the promise rejects with the 403 `ApiError.forbidden` throws. */
  const expectForbidden = async (promise: Promise<unknown>) => {
    const error: unknown = await promise.then(
      () => undefined,
      (reason: unknown) => reason,
    );
    expect(statusOf(error)).toBe(HttpStatus.FORBIDDEN);
  };

  /** The same, for a synchronous call. */
  const expectForbiddenSync = (call: () => unknown) => {
    let error: unknown;
    try {
      call();
    } catch (thrown) {
      error = thrown;
    }
    expect(statusOf(error)).toBe(HttpStatus.FORBIDDEN);
  };

  beforeEach(() => {
    findMany = jest.fn(({ where }: { where: Record<string, unknown> }) => {
      // The agent's own holdings.
      if (where.agentId === AGENT_ID) {
        return Promise.resolve(
          AGENT_MERCHANTS.map((merchantId) => ({ merchantId })),
        );
      }
      // Shareholders of a set of merchants: this agent plus one co-shareholder.
      if (where.merchantId) {
        return Promise.resolve([{ agentId: AGENT_ID }, { agentId: 41 }]);
      }
      return Promise.resolve([]);
    });

    service = new CallerScopeService({
      agentShareholder: { findMany },
    } as never);
  });

  describe('merchantIdsForList', () => {
    it('leaves an unfiltered admin list unrestricted', async () => {
      await expect(service.merchantIdsForList(admin)).resolves.toBeUndefined();
      await expect(
        service.merchantIdsForList(superAdmin, null),
      ).resolves.toBeUndefined();
      expect(findMany).not.toHaveBeenCalled();
    });

    it("keeps an admin's own filter", async () => {
      await expect(
        service.merchantIdsForList(admin, OTHER_MERCHANT),
      ).resolves.toEqual([OTHER_MERCHANT]);
    });

    it('limits a merchant to itself, filtered or not', async () => {
      await expect(service.merchantIdsForList(merchant)).resolves.toEqual([
        MERCHANT_ID,
      ]);
      await expect(
        service.merchantIdsForList(merchant, MERCHANT_ID),
      ).resolves.toEqual([MERCHANT_ID]);
    });

    it("refuses a merchant asking for another merchant's rows", async () => {
      await expectForbidden(
        service.merchantIdsForList(merchant, OTHER_MERCHANT),
      );
    });

    it('limits an unfiltered agent to all of its merchants', async () => {
      await expect(service.merchantIdsForList(agent)).resolves.toEqual(
        AGENT_MERCHANTS,
      );
      expect(findMany).toHaveBeenCalledWith({
        where: { agentId: AGENT_ID, deletedAt: null },
        select: { merchantId: true },
      });
    });

    it('lets an agent narrow to one of its merchants, and no other', async () => {
      await expect(service.merchantIdsForList(agent, 31)).resolves.toEqual([
        31,
      ]);
      await expectForbidden(service.merchantIdsForList(agent, OTHER_MERCHANT));
    });

    it('gives an agent with no merchants an empty list, not "everything"', async () => {
      const loneAgent = as(ROLE.AGENT, 77);
      await expect(service.merchantIdsForList(loneAgent)).resolves.toEqual([]);
    });

    it('gives a machine principal nothing', async () => {
      await expect(
        service.merchantIdsForList(as(ROLE.SYSTEM, 1)),
      ).resolves.toEqual([]);
    });
  });

  describe('withdrawHolderIdsForList', () => {
    it("lets an agent see its own withdrawals as well as its merchants'", async () => {
      await expect(service.withdrawHolderIdsForList(agent)).resolves.toEqual([
        ...AGENT_MERCHANTS,
        AGENT_ID,
      ]);
      await expect(
        service.withdrawHolderIdsForList(agent, AGENT_ID),
      ).resolves.toEqual([AGENT_ID]);
    });

    it('does not let a merchant see an agent as a holder', async () => {
      await expectForbidden(
        service.withdrawHolderIdsForList(merchant, AGENT_ID),
      );
    });
  });

  describe('assertCanReadMerchant', () => {
    it('lets admins read any merchant', async () => {
      await expect(
        service.assertCanReadMerchant(admin, OTHER_MERCHANT),
      ).resolves.toBeUndefined();
    });

    it('lets a merchant read itself only', async () => {
      await expect(
        service.assertCanReadMerchant(merchant, MERCHANT_ID),
      ).resolves.toBeUndefined();
      await expectForbidden(
        service.assertCanReadMerchant(merchant, OTHER_MERCHANT),
      );
    });

    it('lets an agent read its merchants only', async () => {
      await expect(
        service.assertCanReadMerchant(agent, 31),
      ).resolves.toBeUndefined();
      await expectForbidden(
        service.assertCanReadMerchant(agent, OTHER_MERCHANT),
      );
    });
  });

  describe('assertCanReadAgent', () => {
    it('lets admins read any agent', () => {
      expect(() => service.assertCanReadAgent(admin, 5)).not.toThrow();
    });

    it('lets an agent read itself only', () => {
      expect(() => service.assertCanReadAgent(agent, AGENT_ID)).not.toThrow();
      expectForbiddenSync(() => service.assertCanReadAgent(agent, 41));
    });

    it('refuses a merchant, even for an agent that holds a share in it', () => {
      expectForbiddenSync(() => service.assertCanReadAgent(merchant, AGENT_ID));
    });
  });

  describe('agentIdsForDropdown', () => {
    it('lists every agent for an admin', async () => {
      await expect(service.agentIdsForDropdown(admin)).resolves.toBeUndefined();
    });

    it('lists the agents holding a share in a merchant', async () => {
      await expect(service.agentIdsForDropdown(merchant)).resolves.toEqual([
        AGENT_ID,
        41,
      ]);
      expect(findMany).toHaveBeenCalledWith({
        where: { merchantId: { in: [MERCHANT_ID] }, deletedAt: null },
        select: { agentId: true },
      });
    });

    it('lists an agent itself and its co-shareholders, once each', async () => {
      await expect(service.agentIdsForDropdown(agent)).resolves.toEqual([
        AGENT_ID,
        41,
      ]);
    });
  });
});
