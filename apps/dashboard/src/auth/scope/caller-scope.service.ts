import { PRISMA_SLAVE_PROVIDER_KEY } from '@app/prisma';
import { PrismaClient } from '@dashboard/prisma';
import { Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../shared/exception';
import { ROLE } from '../auth.constant';
import { AuthInfoDto } from '../dto/auth-info.dto';

/**
 * Which merchants and agents the caller may see.
 *
 * `@Roles()` decides whether a role may call a route at all. This decides which
 * records it gets back. The frontend picks a merchant's or agent's own data by
 * sending their id, so without this a MERCHANT or AGENT could read anyone's
 * transactions, balance or details by changing one number.
 *
 * - SUPER_ADMIN and ADMIN see everything.
 * - A MERCHANT sees itself.
 * - An AGENT sees itself, and every merchant it holds a live `AgentShareholder`
 *   row in. Agent and merchant ids here are both auth user ids, as they are on
 *   `AgentShareholder`.
 * - Any other role sees nothing. `RolesGuard` should already have refused it.
 *
 * Every refusal is the same 403, whether or not the id exists, so the answer
 * says nothing about which merchants or agents there are.
 *
 * Controllers call this and pass the result into their services, which stay
 * unaware of who is asking.
 */
@Injectable()
export class CallerScopeService {
  constructor(
    @Inject(PRISMA_SLAVE_PROVIDER_KEY)
    private readonly prismaSlave: PrismaClient,
  ) {}

  isAdmin(authInfo: AuthInfoDto): boolean {
    return authInfo.role === ROLE.SUPER_ADMIN || authInfo.role === ROLE.ADMIN;
  }

  /**
   * The merchant ids a merchant-keyed list may return, narrowed by the
   * request's own `merchantId` filter.
   *
   * - `undefined` means no restriction: an admin who did not filter.
   * - An array must always be applied, even when empty. An agent with no
   *   merchants gets `[]`, and its list has to come back empty rather than
   *   unfiltered.
   *
   * A requested id outside the caller's set is a 403, not an empty list, so a
   * frontend bug shows up instead of looking like "no data".
   */
  async merchantIdsForList(
    authInfo: AuthInfoDto,
    requestedMerchantId?: number | null,
  ): Promise<number[] | undefined> {
    if (this.isAdmin(authInfo)) {
      return requestedMerchantId ? [requestedMerchantId] : undefined;
    }

    const visible = await this.visibleMerchantIds(authInfo);
    return this.narrow(visible, requestedMerchantId);
  }

  /**
   * The same, for `WithdrawTransaction`, whose holder is a `userId` rather than
   * a `merchantId`: a merchant, or an agent withdrawing its own share. So an
   * AGENT may also see its own withdrawals, not only its merchants'.
   */
  async withdrawHolderIdsForList(
    authInfo: AuthInfoDto,
    requestedHolderId?: number | null,
  ): Promise<number[] | undefined> {
    if (this.isAdmin(authInfo)) {
      return requestedHolderId ? [requestedHolderId] : undefined;
    }

    const visible = await this.visibleMerchantIds(authInfo);
    if (authInfo.role === ROLE.AGENT) visible.push(authInfo.userId);
    return this.narrow(visible, requestedHolderId);
  }

  /** Throws a 403 unless the caller may see this merchant. */
  async assertCanReadMerchant(
    authInfo: AuthInfoDto,
    merchantId: number,
  ): Promise<void> {
    if (this.isAdmin(authInfo)) return;

    const visible = await this.visibleMerchantIds(authInfo);
    if (!visible.includes(merchantId)) throw this.forbidden();
  }

  /** Throws a 403 unless the caller is an admin or this agent itself. */
  assertCanReadAgent(authInfo: AuthInfoDto, agentId: number): void {
    if (this.isAdmin(authInfo)) return;
    if (authInfo.role === ROLE.AGENT && authInfo.userId === agentId) return;
    throw this.forbidden();
  }

  /**
   * The agent ids `GET agent-detail/dropdown` may list, or `undefined` for all.
   *
   * The merchant detail page and the merchant config page both name a
   * merchant's shareholders from this dropdown, for every role that can open
   * them. So a MERCHANT sees the agents holding a share in it, and an AGENT
   * sees itself and the agents it shares its merchants with - enough to label
   * every row it can see, and no other agent.
   */
  async agentIdsForDropdown(
    authInfo: AuthInfoDto,
  ): Promise<number[] | undefined> {
    if (this.isAdmin(authInfo)) return undefined;

    const agentIds = new Set<number>();
    if (authInfo.role === ROLE.AGENT) agentIds.add(authInfo.userId);

    const merchantIds = await this.visibleMerchantIds(authInfo);
    if (merchantIds.length > 0) {
      const shareholders = await this.prismaSlave.agentShareholder.findMany({
        where: { merchantId: { in: merchantIds }, deletedAt: null },
        select: { agentId: true },
      });
      for (const { agentId } of shareholders) agentIds.add(agentId);
    }

    return [...agentIds];
  }

  /** The merchants a non-admin caller may see. Always a fresh array. */
  private async visibleMerchantIds(authInfo: AuthInfoDto): Promise<number[]> {
    switch (authInfo.role) {
      case ROLE.MERCHANT:
        return [authInfo.userId];

      case ROLE.AGENT: {
        const holdings = await this.prismaSlave.agentShareholder.findMany({
          where: { agentId: authInfo.userId, deletedAt: null },
          select: { merchantId: true },
        });
        return holdings.map((holding) => holding.merchantId);
      }

      default:
        return [];
    }
  }

  private narrow(visible: number[], requested?: number | null): number[] {
    if (!requested) return visible;
    if (!visible.includes(requested)) throw this.forbidden();
    return [requested];
  }

  private forbidden() {
    return ApiError.forbidden('You do not have access to this record');
  }
}
