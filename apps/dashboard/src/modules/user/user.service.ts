import { PRISMA_MASTER_PROVIDER_KEY } from '@app/prisma';
import { PrismaClient } from '@dashboard/prisma';
import { Inject, Injectable } from '@nestjs/common';
import { AuthHelper } from '../../auth/auth.helper';
import { CreateAgentDto } from './dto/create-agent.dto';
import { CreateMerchantDto } from './dto/create-merchant.dto';
import {
  MerchantSignatureStatusEnum,
  ROLE_ID,
  SettlementModeEnum,
} from '@app/microservice';
import { generateClientId } from '@app/signature';
import { DateHelper } from '../../shared/helper';

@Injectable()
export class UserService {
  constructor(
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
  ) {}

  /**
   * Creates the auth-side user + merchant detail + signature, and the
   * config-side merchant row, in a single transaction.
   *
   * Legacy split this across two services: auth wrote its own tables, then made
   * a TCP call to config to create the merchant config row. That call happened
   * after the auth transaction committed, so a config failure left an orphaned
   * user with no merchant config. The dashboard spans both schemas, so the whole
   * thing is one atomic unit.
   *
   * No `AgentShareholder` row is created. That row used to go to the registering
   * agent at 0%, back when agents registered merchants; since D29 part 3 only
   * SUPER_ADMIN and ADMIN can (`MERCHANT_REGISTRAR_ROLES`), and an admin has no
   * agent row to give it to. Shareholders are added afterwards by an admin, on
   * the merchant's shareholder tab.
   */
  async registerMerchant(dto: CreateMerchantDto): Promise<void> {
    const hashedPassword = await AuthHelper.hashPassword(dto.password);

    await this.prismaMaster.$transaction(async (tx) => {
      // `ROLE_ID` rather than a lookup by name: the `machine_principals`
      // migration pins every role id and refuses to complete if they disagree,
      // so there is nothing left for a query to discover. See Step 7.2 of
      // docs/batch/settlement-batching-implementation.md.
      const user = await tx.user.create({
        data: {
          roleId: ROLE_ID.MERCHANT,
          email: dto.email,
          password: hashedPassword,
        },
        select: { id: true },
      });

      await tx.merchantDetail.create({
        data: {
          userId: user.id,
          ownerName: dto.ownerName,
          businessName: dto.businessName,
          brandName: dto.brandName,
          phoneNumber: dto.phoneNumber,
          nik: dto.nik,
          ktpImage: dto.ktpImage,
          npwp: dto.npwp,
          address: dto.address,
          province: dto.province,
          regency: dto.regency,
          district: dto.district,
          village: dto.village,
          postalCode: dto.postalCode,
          bankCode: dto.bankCode,
          bankName: dto.bankName,
          accountNumber: dto.accountNumber,
          accountHolderName: dto.accountHolderName,
          siupFile: dto.siupFile,
          coordinate: dto.coordinate,
        },
      });

      await tx.merchantSignature.create({
        data: {
          userId: user.id,
          clientId: generateClientId(),
          status: MerchantSignatureStatusEnum.ACTIVE,
        },
      });

      // config.Merchant shares the auth user's id as its primary key.
      await tx.merchant.create({
        data: {
          id: user.id,
        },
      });

      await tx.merchantSettlementPolicy.create({
        data: {
          merchantId: user.id,
          paymentMethodName: '*',
          mode: SettlementModeEnum.FOLLOW_UPSTREAM,
          // Whole seconds rather than `new Date()`. `effectiveFrom` is part of
          // this table's unique key and the API serves dates at second
          // precision, so a row written with milliseconds can never be
          // restated by a client - an admin correcting these terms would
          // supersede them instead, leaving a stub with a sub-second lifetime.
          // See DateHelper.nowAtApiPrecision for the measurement.
          effectiveFrom: DateHelper.nowAtApiPrecision(),
        },
      });
    });
  }

  /** Same atomicity note as registerMerchant: auth + config rows in one transaction. */
  async registerAgent(dto: CreateAgentDto): Promise<void> {
    const hashedPassword = await AuthHelper.hashPassword(dto.password);

    await this.prismaMaster.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          roleId: ROLE_ID.AGENT,
          email: dto.email,
          password: hashedPassword,
        },
        select: { id: true },
      });

      await tx.agentDetail.create({
        data: {
          userId: user.id,
          fullname: dto.fullname,
          address: dto.address,
          phone: dto.phone,
          bankCode: dto.bankCode,
          bankName: dto.bankName,
          accountNumber: dto.accountNumber,
          accountHolderName: dto.accountHolderName,
        },
      });

      // config.Agent shares the auth user's id as its primary key.
      await tx.agent.create({ data: { id: user.id } });
    });
  }
}
