import { PRISMA_MASTER_PROVIDER_KEY } from '@app/prisma';
import { PrismaClient, TransactionTypeEnumConfig } from '@dashboard/prisma';
import { Inject, Injectable } from '@nestjs/common';
import { ApiError, ApiErrorCode } from '../../shared/exception';
import { FeeRate, FeeShareholder } from './fee-split';

/** Everything `splitFee` needs for one merchant, one rail, one type. */
export type MerchantFeeConfig = {
  providerName: string;
  paymentMethodName: string;
  provider: FeeRate;
  internal: FeeRate;
  agent: FeeRate;
  shareholders: FeeShareholder[];
};

/**
 * Reads a merchant's fee configuration for the transactions the dashboard
 * itself creates.
 *
 * From the database directly, on the master. `apps/config` answers the same
 * question for `apps/transaction` from a Redis cache, but the dashboard has no
 * client to it (ground rules, §1) and the database is the source the cache is
 * filled from. The master, not a replica, because what is read here sets the
 * amount a write reserves a moment later.
 */
@Injectable()
export class TransactionFeeService {
  constructor(
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
  ) {}

  /**
   * The merchant's fee for one payment method and transaction type.
   *
   * With `providerName`, it is that provider's fee. Without it, the provider is
   * *routed*: the one the merchant has a fee configured for on this rail, as
   * `apps/config`'s `findProfileProvider` resolves a merchant's provider.
   *
   * - **None configured is a 422**, not a zero fee. A merchant with no fee row
   *   for a rail has not been set up for it, and guessing zero would let the
   *   house earn nothing without anyone deciding that.
   * - **More than one provider is a 422 too.** `findProfileProvider` takes the
   *   first row it finds. For a fee that is charged here, an answer that
   *   depends on row order is not one to give, so the admin is asked to keep one.
   *
   * Only live rows count: the merchant fee, its base fee (also `isActive`) and
   * the provider must all be undeleted.
   */
  async findMerchantFeeConfig(params: {
    merchantId: number;
    transactionType: TransactionTypeEnumConfig;
    paymentMethodName: string;
    providerName?: string;
  }): Promise<MerchantFeeConfig> {
    const { merchantId, transactionType, paymentMethodName, providerName } =
      params;

    const merchantFees = await this.prismaMaster.merchantFee.findMany({
      where: {
        merchantId,
        deletedAt: null,
        baseFee: {
          paymentMethodName,
          transactionType,
          isActive: true,
          deletedAt: null,
          provider: { deletedAt: null },
          ...(providerName ? { providerName } : {}),
        },
      },
      select: {
        feeInternalFixed: true,
        feeInternalPercentage: true,
        feeAgentFixed: true,
        feeAgentPercentage: true,
        baseFee: {
          select: {
            providerName: true,
            feeProviderFixed: true,
            feeProviderPercentage: true,
          },
        },
      },
      orderBy: { baseFeeId: 'asc' },
    });

    const rail = `${providerName ? `${providerName} ` : ''}${paymentMethodName} ${transactionType}`;

    if (merchantFees.length === 0) {
      throw ApiError.unprocessable(
        `No ${rail} fee is configured for this merchant. An admin sets it on the merchant's provider tab.`,
        ApiErrorCode.FEE_NOT_CONFIGURED,
      );
    }

    if (merchantFees.length > 1) {
      const providers = merchantFees.map((f) => f.baseFee.providerName);
      throw ApiError.unprocessable(
        `This merchant has a ${rail} fee configured for more than one provider (${providers.join(', ')}). An admin must keep only one.`,
        ApiErrorCode.FEE_NOT_CONFIGURED,
      );
    }

    const [fee] = merchantFees;

    const shareholders = await this.prismaMaster.agentShareholder.findMany({
      where: { merchantId, deletedAt: null },
      select: { agentId: true, percentagePerAgent: true },
      orderBy: { agentId: 'asc' },
    });

    return {
      providerName: fee.baseFee.providerName,
      paymentMethodName,
      provider: {
        fixed: fee.baseFee.feeProviderFixed.toString(),
        percentage: fee.baseFee.feeProviderPercentage.toString(),
      },
      internal: {
        fixed: fee.feeInternalFixed.toString(),
        percentage: fee.feeInternalPercentage.toString(),
      },
      agent: {
        fixed: fee.feeAgentFixed.toString(),
        percentage: fee.feeAgentPercentage.toString(),
      },
      shareholders: shareholders.map((s) => ({
        agentId: s.agentId,
        percentage: s.percentagePerAgent.toString(),
      })),
    };
  }
}
