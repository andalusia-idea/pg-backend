import {
  BalanceBucketEnum,
  BalanceHolderTypeEnum,
  BalanceService as BalanceLedgerService,
  BalanceReasonEnum,
  BalanceSourceTypeEnum,
  buildPayoutCompleted,
  buildPayoutFailed,
} from '@app/balance';
import {
  buildPayoutWebhookBody,
  TransactionStatusEnum,
  TransactionTypeEnum,
} from '@app/microservice';
import {
  PRISMA_MASTER_PROVIDER_KEY,
  PRISMA_SLAVE_PROVIDER_KEY,
} from '@app/prisma';
import { Prisma, PrismaClient } from '@dashboard/prisma';
import { Inject, Injectable, Logger } from '@nestjs/common';
import Decimal from 'decimal.js';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { ApiError, ResponseException } from '../../shared/exception';
import { Page, Pageable, paging } from '../../shared/pagination';
import {
  FilterTransactionDto,
  mapFeeDetails,
  MerchantNotification,
  MerchantNotificationService,
  MerchantWebhookKind,
  resolveDateRange,
} from '../transaction-shared';
import { DisbursementCallbackActionDto } from './dto/disbursement-callback-action.dto';
import { DisbursementTransactionDto } from './dto/disbursement-transaction.dto';
import {
  DEFAULT_STUCK_AFTER_HOURS,
  DisbursementResolution,
  MerchantNotificationOutcomeDto,
  ResolveDisbursementDto,
  ResolveDisbursementResultDto,
  StuckDisbursementQueryDto,
} from './dto/resolve-disbursement.dto';

/**
 * The statuses `apps/transaction` notifies the merchant of when a payout
 * settles: every final one, success or not. PENDING is never sent.
 */
const NOTIFIED_STATUSES: readonly string[] = [
  TransactionStatusEnum.SUCCESS,
  TransactionStatusEnum.FAILED,
  TransactionStatusEnum.EXPIRED,
  TransactionStatusEnum.CANCELLED,
];

/** `TransactionAudit.source` for a payout an admin resolved by hand (B10). */
export const AUDIT_SOURCE_RESOLVE = 'admin:resolve';

/** The `metadata` key the resolution is recorded under. */
export const RESOLUTION_METADATA_KEY = 'manualResolution';

const HOUR_MS = 60 * 60 * 1000;

/** What a payout notification is built from. */
const NOTIFICATION_SELECT = {
  id: true,
  merchantId: true,
  systemReference: true,
  merchantReference: true,
  status: true,
  nominal: true,
  netNominal: true,
  bankCode: true,
  accountNumber: true,
  accountHolderName: true,
  paidAt: true,
} as const;

type NotificationRow = Prisma.DisbursementTransactionGetPayload<{
  select: typeof NOTIFICATION_SELECT;
}>;

type DisbursementRow = Prisma.DisbursementTransactionGetPayload<{
  include: { feeDetails: true };
}>;

@Injectable()
export class DisbursementService {
  private readonly logger = new Logger(DisbursementService.name);

  constructor(
    @Inject(PRISMA_SLAVE_PROVIDER_KEY)
    private readonly prismaSlave: PrismaClient,
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
    private readonly merchantNotification: MerchantNotificationService,
    private readonly ledger: BalanceLedgerService,
  ) {}

  /**
   * @param merchantIds The caller's scope from
   *   `CallerScopeService.merchantIdsForList`, already narrowed by
   *   `filter.merchantId`. `undefined` means no restriction; an empty array
   *   means nothing, and still has to be applied.
   */
  async findAll(
    pageable: Pageable,
    filter: FilterTransactionDto,
    merchantIds?: number[],
  ): Promise<Page<DisbursementTransactionDto>> {
    const where: Prisma.DisbursementTransactionWhereInput = {
      deletedAt: null,
      createdAt: resolveDateRange(filter.from, filter.to),
    };

    if (merchantIds) where.merchantId = { in: merchantIds };
    if (filter.providerName) where.providerName = filter.providerName;
    if (filter.paymentMethodName) {
      where.paymentMethodName = filter.paymentMethodName;
    }
    if (filter.status) where.status = filter.status;

    const { skip, take } = paging(pageable);

    const [total, items] = await this.prismaSlave.$transaction([
      this.prismaSlave.disbursementTransaction.count({ where }),
      this.prismaSlave.disbursementTransaction.findMany({
        where,
        include: { feeDetails: { where: { deletedAt: null } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
    ]);

    const data = items.map((item) => toDto(item));

    return new Page<DisbursementTransactionDto>({ pageable, total, data });
  }

  /**
   * Payouts PENDING for longer than `olderThanHours` (24 by default), oldest
   * first: the ones a final callback may never come for (B10).
   *
   * Unlike the listing it has no date window, which would hide exactly the
   * oldest. Read from the primary, so a payout just resolved drops off at once.
   */
  async findStuck(
    pageable: Pageable,
    query: StuckDisbursementQueryDto,
  ): Promise<Page<DisbursementTransactionDto>> {
    const hours = query.olderThanHours ?? DEFAULT_STUCK_AFTER_HOURS;
    const where: Prisma.DisbursementTransactionWhereInput = {
      deletedAt: null,
      status: TransactionStatusEnum.PENDING,
      createdAt: { lt: new Date(Date.now() - hours * HOUR_MS) },
    };

    const { skip, take } = paging(pageable);

    const [total, items] = await this.prismaMaster.$transaction([
      this.prismaMaster.disbursementTransaction.count({ where }),
      this.prismaMaster.disbursementTransaction.findMany({
        where,
        include: { feeDetails: { where: { deletedAt: null } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip,
        take,
      }),
    ]);

    return new Page<DisbursementTransactionDto>({
      pageable,
      total,
      data: items.map((item) => toDto(item)),
    });
  }

  /**
   * Re-sends a settled payout's notification to the merchant (B9).
   *
   * **Final statuses only.** `apps/transaction` notifies the merchant once a
   * payout settles, whether it succeeded or not, and never while it is
   * PENDING. A re-send is the same notification again, so a PENDING payout is
   * a 409.
   *
   * The body is the one the callback sent: `netNominal` is the amount reserved
   * at create, and `paidAt` is what the callback stored, set only on success.
   *
   * Read from the primary, so a payout a callback has just settled is seen as
   * settled.
   */
  async notifyMerchant(dto: DisbursementCallbackActionDto): Promise<void> {
    const disbursement =
      await this.prismaMaster.disbursementTransaction.findFirst({
        where: { id: dto.disbursementId, deletedAt: null },
        select: NOTIFICATION_SELECT,
      });
    if (!disbursement) {
      throw ApiError.notFound(`Disbursement ${dto.disbursementId}`);
    }

    if (!NOTIFIED_STATUSES.includes(disbursement.status)) {
      throw ApiError.conflict(
        `Disbursement ${disbursement.id} is still ${disbursement.status}; ` +
          'the merchant is notified once it is final',
      );
    }

    await this.merchantNotification.send(notificationFor(disbursement));
  }

  /**
   * Resolve a PENDING payout by hand, as SUCCESS or FAILED (B10).
   *
   * For a payout whose final callback never came: the admin has asked the
   * provider what happened and records the answer, with a mandatory reason.
   * In one transaction it moves the row out of PENDING, posts the same
   * balance movement a provider callback would (`@app/balance`'s
   * `buildPayoutCompleted` or `buildPayoutFailed`, the builders
   * `apps/transaction` uses), writes the reason into `metadata` and adds a
   * `TransactionAudit` row.
   *
   * **Exactly once.** The status moves by an `updateMany` conditional on
   * PENDING, as `markFailed` in `apps/transaction` does, and the payout
   * callback's own write is conditional on PENDING too. So an admin and a
   * late callback cannot both settle it: whichever moves it first owns the
   * money, and the other changes nothing. A callback that later reports the
   * opposite outcome is logged as a warning by `apps/transaction`.
   *
   * **Then the merchant is told,** as the callback would, after the commit.
   * A notification that fails does not undo the resolve; the answer says so,
   * and notify-merchant can try again.
   */
  async resolve(
    authInfo: AuthInfoDto,
    dto: ResolveDisbursementDto,
  ): Promise<ResolveDisbursementResultDto> {
    const isPaid = dto.status === DisbursementResolution.SUCCESS;
    // The callback stamps `paidAt` when it confirms; this is that moment here.
    const resolvedAt = new Date();

    const row = await this.prismaMaster.$transaction(async (tx) => {
      const { count } = await tx.disbursementTransaction.updateMany({
        where: {
          id: dto.disbursementId,
          status: TransactionStatusEnum.PENDING,
          deletedAt: null,
        },
        data: { status: dto.status, paidAt: isPaid ? resolvedAt : null },
      });

      const claimed = await tx.disbursementTransaction.findFirst({
        where: { id: dto.disbursementId, deletedAt: null },
        select: {
          id: true,
          merchantId: true,
          status: true,
          netNominal: true,
          metadata: true,
        },
      });
      if (!claimed) {
        throw ApiError.notFound(`Disbursement ${dto.disbursementId}`);
      }
      if (count === 0) {
        throw ApiError.conflict(
          `Disbursement ${claimed.id} is ${claimed.status}; only a PENDING payout can be resolved`,
        );
      }

      await assertReserved(tx, claimed);

      const holder = {
        holderType: BalanceHolderTypeEnum.MERCHANT,
        holderId: claimed.merchantId,
      };
      // The row's figure: the exact amount `reserve()` moved into RESERVED.
      const netNominal = new Decimal(claimed.netNominal.toString());

      if (isPaid) {
        // The same read as `postPayoutOutcome`, so the fee legs match a
        // callback's to the cent.
        const feeDetails = await tx.disbursementFeeDetail.findMany({
          where: { disbursementId: claimed.id },
          select: { type: true, nominal: true, agentId: true },
        });
        await this.ledger.post(
          tx,
          buildPayoutCompleted({
            sourceType: BalanceSourceTypeEnum.DISBURSEMENT,
            sourceId: claimed.id,
            holder,
            netNominal,
            feeDetails,
            createdBy: authInfo.userId,
          }),
        );
      } else {
        await this.ledger.post(
          tx,
          buildPayoutFailed({
            sourceType: BalanceSourceTypeEnum.DISBURSEMENT,
            sourceId: claimed.id,
            holder,
            netNominal,
            createdBy: authInfo.userId,
          }),
        );
      }

      await tx.transactionAudit.create({
        data: {
          transactionId: claimed.id,
          transactionType: TransactionTypeEnum.DISBURSEMENT,
          oldStatus: TransactionStatusEnum.PENDING,
          newStatus: dto.status,
          source: AUDIT_SOURCE_RESOLVE,
        },
      });

      // `TransactionAudit` has no column for a reason, so it goes into
      // `metadata`, beside what the provider answered at create.
      return tx.disbursementTransaction.update({
        where: { id: claimed.id },
        data: {
          metadata: mergeMetadata(claimed.metadata, {
            [RESOLUTION_METADATA_KEY]: {
              status: dto.status,
              reason: dto.reason,
              evidence: dto.evidence ? dto.evidence : null,
              resolvedBy: authInfo.userId,
              resolvedAt: resolvedAt.toISOString(),
            },
          }),
        },
        include: { feeDetails: { where: { deletedAt: null } } },
      });
    });

    return new ResolveDisbursementResultDto({
      disbursement: toDto(row),
      merchantNotification: await this.notifyResolved(row),
    });
  }

  /** Notify the merchant of a payout just resolved, never throwing. */
  private async notifyResolved(
    row: NotificationRow,
  ): Promise<MerchantNotificationOutcomeDto> {
    try {
      await this.merchantNotification.send(notificationFor(row));
      return new MerchantNotificationOutcomeDto({
        delivered: true,
        detail: null,
      });
    } catch (error) {
      const detail =
        error instanceof ResponseException
          ? error.getResponseDto().message
          : 'The notification could not be sent';
      this.logger.warn({
        msg: 'Resolved payout; the merchant was not notified',
        disbursementId: row.id,
        merchantId: row.merchantId,
        detail,
        ...(error instanceof ResponseException ? {} : { error }),
      });
      return new MerchantNotificationOutcomeDto({ delivered: false, detail });
    }
  }
}

/** The payout notification, with the body the callback sends. */
function notificationFor(row: NotificationRow): MerchantNotification {
  return {
    kind: MerchantWebhookKind.PAYOUT,
    transactionType: TransactionTypeEnum.DISBURSEMENT,
    transactionId: row.id,
    merchantId: row.merchantId,
    status: row.status,
    body: buildPayoutWebhookBody({
      systemReference: row.systemReference,
      merchantReference: row.merchantReference,
      nominal: row.nominal,
      netNominal: row.netNominal,
      status: row.status,
      bankCode: row.bankCode,
      accountNumber: row.accountNumber,
      accountHolderName: row.accountHolderName,
      paidAt: row.paidAt,
    }),
  };
}

/**
 * Refuse to settle a payout whose money was never reserved.
 *
 * Every payout `apps/transaction` creates holds a reservation since
 * `ddb6778`. One that does not would have its completion take money out of
 * RESERVED that was never put there, or its failure hand back money that
 * never left AVAILABLE. Thrown inside the transaction, so the status change
 * rolls back with it.
 */
async function assertReserved(
  tx: Prisma.TransactionClient,
  row: { id: number; merchantId: number },
): Promise<void> {
  const reservation = await tx.balanceEntry.findFirst({
    where: {
      holderType: BalanceHolderTypeEnum.MERCHANT,
      holderId: row.merchantId,
      bucket: BalanceBucketEnum.RESERVED,
      reason: BalanceReasonEnum.PAYOUT_RESERVED,
      sourceType: BalanceSourceTypeEnum.DISBURSEMENT,
      sourceId: row.id,
    },
    select: { id: true },
  });

  if (!reservation) {
    throw ApiError.conflict(
      `Disbursement ${row.id} has no balance reservation, so resolving it here would move money that was never reserved. Nothing was changed.`,
    );
  }
}

/** Merge into `metadata` without discarding what the provider wrote there. */
function mergeMetadata(
  existing: Prisma.JsonValue,
  additions: Record<string, unknown>,
): Prisma.InputJsonValue {
  const base =
    existing && typeof existing === 'object' && !Array.isArray(existing)
      ? (existing as Record<string, unknown>)
      : {};

  return { ...base, ...additions } as Prisma.InputJsonValue;
}

/**
 * The row holds Prisma Decimal and Date values where the DTO declares string;
 * the ToMoneyString / ToJakartaISO transforms convert them during
 * serialization, so the cast bridges the pre-serialization shape.
 */
function toDto(item: DisbursementRow): DisbursementTransactionDto {
  const { feeDetails, totalFeeCut } = mapFeeDetails(item.feeDetails);

  return new DisbursementTransactionDto({
    ...item,
    metadata: item.metadata as Record<string, unknown> | null,
    totalFeeCut,
    feeDetails,
  } as unknown as DisbursementTransactionDto);
}
