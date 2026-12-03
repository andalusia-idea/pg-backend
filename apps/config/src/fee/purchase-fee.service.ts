import {
  calculatePurchaseFee,
  FilterPurchaseFeeDto,
  FeeCalculationResultDto,
  ProviderNameEnum,
  PaymentMethodNameEnum,
} from '@app/microservice';
import {
  PRISMA_MASTER_PROVIDER_KEY,
  PRISMA_SLAVE_PROVIDER_KEY,
} from '@app/prisma';
import {
  AgentShareholderRedisDto,
  BaseFeeRedisDto,
  FeeRedis,
  MerchantFeeRedisDto,
} from '@app/redis';
import { PrismaClient, TransactionTypeEnum } from '@config/prisma';
import { Inject, Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';

@Injectable()
export class PurchaseFeeService {
  constructor(
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
    @Inject(PRISMA_SLAVE_PROVIDER_KEY)
    private readonly prismaSlave: PrismaClient,

    private readonly feeRedis: FeeRedis,
  ) {}

  private readonly transactionType = TransactionTypeEnum.PURCHASE;

  /**
   * The fee split for one purchase, from this merchant's configuration.
   *
   * The arithmetic is `calculatePurchaseFee` in `@app/microservice`, which the
   * dashboard also uses when an admin re-applies a stored callback (B9), so a
   * purchase gets the same figures whichever path settles it. This service
   * only looks the configuration up, through the Redis cache.
   *
   * Agents are read only when the merchant fee has an agent cut, as before.
   */
  async calculate(dto: FilterPurchaseFeeDto): Promise<FeeCalculationResultDto> {
    const { merchantId, nominal, providerName, paymentMethodName } = dto;

    const baseFee = await this.findBaseFee(providerName, paymentMethodName);
    const merchantFee = await this.findMerchantFee(merchantId, baseFee.id);

    const hasAgents =
      !new Decimal(merchantFee.feeAgentFixed.toString()).isZero() ||
      !new Decimal(merchantFee.feeAgentPercentage.toString()).isZero();
    const shareholders = hasAgents
      ? await this.findAgentShareholder(merchantId)
      : [];

    return calculatePurchaseFee({
      merchantId,
      providerName,
      nominal,
      baseFee,
      merchantFee,
      shareholders,
    });
  }

  private async findBaseFee(
    providerName: ProviderNameEnum,
    paymentMethodName: PaymentMethodNameEnum,
  ): Promise<BaseFeeRedisDto> {
    const cached = await this.feeRedis.getBaseFee(
      providerName,
      paymentMethodName,
      this.transactionType,
    );
    if (cached) return cached;
    const baseFee = await this.prismaMaster.baseFee.findFirstOrThrow({
      where: {
        providerName,
        paymentMethodName,
        transactionType: this.transactionType,
      },
      select: { id: true, feeProviderFixed: true, feeProviderPercentage: true },
    });

    await this.feeRedis.setBaseFee(
      providerName,
      paymentMethodName,
      this.transactionType,
      baseFee,
    );
    return baseFee;
  }

  private async findMerchantFee(
    merchantId: number,
    baseFeeId: number,
  ): Promise<MerchantFeeRedisDto> {
    const cached = await this.feeRedis.getMerchantFee(merchantId, baseFeeId);
    if (cached) return cached;

    const merchantFee = await this.prismaMaster.merchantFee.findUniqueOrThrow({
      where: {
        merchantId_baseFeeId: {
          merchantId,
          baseFeeId: baseFeeId,
        },
      },
      select: {
        feeInternalFixed: true,
        feeInternalPercentage: true,
        feeAgentFixed: true,
        feeAgentPercentage: true,
      },
    });
    await this.feeRedis.setMerchantFee(merchantId, baseFeeId, merchantFee);
    return merchantFee;
  }

  private async findAgentShareholder(
    merchantId: number,
  ): Promise<AgentShareholderRedisDto[]> {
    const cached = await this.feeRedis.getAgentShareholder(merchantId);
    if (cached) return cached;
    const shareholders = await this.prismaMaster.agentShareholder.findMany({
      where: { merchantId },
      select: { agentId: true, percentagePerAgent: true },
    });
    await this.feeRedis.setAgentShareholder(merchantId, shareholders);
    return shareholders;
  }
}
