import type { Prisma } from '@transaction/prisma';
import type {
  BalanceBucketEnum,
  BalanceDirectionEnum,
  BalanceHolderTypeEnum,
  BalanceReasonEnum,
  BalanceSourceTypeEnum,
} from './balance.enum';

/**
 * `apps/transaction`'s transaction-scoped client.
 *
 * `Prisma.TransactionClient` is `Omit<PrismaClient, ITXClientDenyList>` - the
 * same client minus `$connect`, `$extends` and the rest of the deny list. It is
 * exactly what `prisma.$transaction(async (tx) => ...)` hands the callback.
 *
 * Kept for the callers in `apps/transaction` and `apps/settlement`, which type
 * their own transaction parameters with it and use other delegates on the same
 * client (`tx.disbursementFeeDetail`, ...). `BalanceService` itself takes the
 * narrower {@link BalanceWriteTx}, which this satisfies.
 */
export type BalanceTx = Prisma.TransactionClient;

/** One `BalanceEntry` row as `BalanceService.post()` inserts it. */
export type BalanceEntryInsert = {
  holderType: BalanceHolderTypeEnum;
  holderId: number;
  bucket: BalanceBucketEnum;
  direction: BalanceDirectionEnum;
  /** Fixed to `MONEY_SCALE` places. */
  amount: string;
  reason: BalanceReasonEnum;
  sourceType: BalanceSourceTypeEnum;
  sourceId: number;
  batchId: number | null;
  /** NOT NULL on the table, so required here: no unattributed movement. */
  createdBy: number;
};

/**
 * The part of a transaction-scoped client that `BalanceService` uses, and
 * nothing more.
 *
 * **Why structural.** `apps/transaction` and `apps/dashboard` each generate
 * their own Prisma client over these same tables, and the two clients' types
 * are not assignable to each other - their delegates are generic over
 * different internal type maps. Typing `BalanceService` against either one
 * would lock the other out, and a second balance writer is the problem this
 * library exists to prevent. Both clients' transaction clients satisfy this
 * interface as generated, with no cast.
 *
 * It is still strict where it matters: `createdBy` is required on every entry,
 * and the enums are the library's own, so a malformed movement fails to
 * compile rather than at the database.
 *
 * Satisfying this type is not enough on its own: the client must also be a
 * *transaction* client. `assertTransactionClient()` checks that at runtime,
 * because the type cannot.
 */
export interface BalanceWriteTx {
  balanceEntry: {
    createManyAndReturn(args: {
      data: BalanceEntryInsert[];
      select: { id: true; holderType: true; holderId: true; bucket: true };
    }): PromiseLike<
      {
        id: bigint;
        holderType: BalanceHolderTypeEnum;
        holderId: number;
        bucket: BalanceBucketEnum;
      }[]
    >;
  };
  $queryRaw<T = unknown>(
    query: TemplateStringsArray,
    ...values: unknown[]
  ): PromiseLike<T>;
  $executeRaw(
    query: TemplateStringsArray,
    ...values: unknown[]
  ): PromiseLike<number>;
}
