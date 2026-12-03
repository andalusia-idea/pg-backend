import { SettlementRunStatusEnum } from '@app/microservice';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Min } from 'class-validator';
import {
  ApiDateProperty,
  ApiMoneyProperty,
  ToJakartaISO,
  ToJakartaISONullable,
  ToJsDateNullable,
  ToMoneyString,
} from '../../../shared/decorator';
import { DtoHelper, PrismaRowOf } from '../../../shared/helper';

/**
 * Why a run needs a person, or null when it doesn't. Derived from the run's
 * status, `attempts` and timestamps at the moment of the read, by the same
 * rules on every route, so the full list and the stuck view always agree.
 *
 * - `FAILED`: the sweeper gave up after `MAX_ATTEMPTS`. Terminal.
 * - `RETRIED`: claimed more than once, so a pod died or a batch failed and the
 *   sweeper put it back. This is the signature finding 10h had for days, while
 *   the documented checks saw nothing.
 * - `LEASE_EXPIRED`: still `RUNNING` on its first attempt, longer than the
 *   sweeper's `STALE_AFTER_MINUTES`. A live sweeper resets it within five
 *   minutes, so seeing it means the sweeper isn't running.
 * - `OVERDUE`: never claimed, and due more than an hour ago. The runner claims
 *   every two minutes, so this means the runner isn't running.
 */
export const SettlementRunAttention = {
  FAILED: 'FAILED',
  RETRIED: 'RETRIED',
  LEASE_EXPIRED: 'LEASE_EXPIRED',
  OVERDUE: 'OVERDUE',
} as const;
export type SettlementRunAttention =
  (typeof SettlementRunAttention)[keyof typeof SettlementRunAttention];

/** `'*'`, or an upper-case method name, as `SettlementRun` stores it. */
const RUN_METHOD_PATTERN = /^(\*|[A-Z][A-Z0-9_]{1,31})$/;

/** Filters for `GET settlement/runs`. Each one applies on its own. */
export class FilterSettlementRunDto {
  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  page?: string;

  @ApiPropertyOptional({ example: 15 })
  @IsOptional()
  size?: string;

  @ApiPropertyOptional({ type: Number })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  merchantId?: number;

  @ApiPropertyOptional({ enum: SettlementRunStatusEnum })
  @IsOptional()
  @IsIn(Object.values(SettlementRunStatusEnum))
  status?: SettlementRunStatusEnum;

  @ApiPropertyOptional({
    example: 'QRIS',
    description:
      "A method name, or '*' for runs of a merchant's default policy",
  })
  @IsOptional()
  @Matches(RUN_METHOD_PATTERN, {
    message: "paymentMethodName must be '*' or an upper-case method name",
  })
  paymentMethodName?: string;

  /** On `dueAt`, inclusive. Unlike `settlement/settled`, either end works alone. */
  @ApiDateProperty({ required: false, nullable: true })
  @IsOptional()
  @ToJsDateNullable()
  from?: Date | null;

  @ApiDateProperty({ required: false, nullable: true })
  @IsOptional()
  @ToJsDateNullable()
  to?: Date | null;
}

/** Filters for `GET settlement/runs/stuck`. */
export class FilterStuckSettlementRunDto {
  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  page?: string;

  @ApiPropertyOptional({ example: 15 })
  @IsOptional()
  size?: string;

  @ApiPropertyOptional({ type: Number })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  merchantId?: number;
}

/**
 * One settlement run: a merchant, a payment method (or `'*'`), and the boundary
 * it settles up to, with its batches' totals.
 *
 * **Don't compute durations from these timestamps.** Two clocks write them
 * (finding 10c): `claimedAt` comes from the database's `now()`, and
 * `finishedAt` and `createdAt` from the app's clock. For a run that settles
 * nothing, `finishedAt - claimedAt` is often negative. Compare a run's
 * timestamps only with the same column on other runs. Like every date the
 * dashboard sends, they are whole seconds, so a run that took no time can
 * also show `finishedAt` a second before `claimedAt`.
 */
export class SettlementRunDto {
  constructor(
    data: PrismaRowOf<
      SettlementRunDto,
      never,
      | 'dueAt'
      | 'claimedAt'
      | 'finishedAt'
      | 'createdAt'
      | 'grossAmount'
      | 'feeAmount'
      | 'netAmount'
    >,
  ) {
    DtoHelper.assign(this, data);
  }

  @ApiProperty()
  id: number;

  @ApiProperty()
  merchantId: number;

  /**
   * `'*'` is a run of the merchant's default policy: every method that has no
   * policy of its own (B14).
   */
  @ApiProperty({ example: 'QRIS' })
  paymentMethodName: string;

  /** The policy boundary this run settles up to. Not when it ran. */
  @ApiDateProperty()
  @ToJakartaISO()
  dueAt: string;

  @ApiProperty({ enum: SettlementRunStatusEnum })
  status: SettlementRunStatusEnum;

  /**
   * How many times a pod has claimed it, counted at the claim. More than 1
   * means it was swept and claimed again. The sweeper gives up at 3.
   */
  @ApiProperty()
  attempts: number;

  /** The pod that holds or last held it. Diagnostic: names change per deploy. */
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'settlement-7d9f-abcde',
  })
  claimedBy: string | null;

  /** Database clock. Cleared when the sweeper puts the run back to PENDING. */
  @ApiDateProperty({ nullable: true })
  @ToJakartaISONullable()
  claimedAt: string | null;

  /** App clock. */
  @ApiDateProperty({ nullable: true })
  @ToJakartaISONullable()
  finishedAt: string | null;

  /** The last failed attempt's error. Kept when a retry is under way or done. */
  @ApiProperty({ type: String, nullable: true })
  failureReason: string | null;

  /** When the run was enqueued, app clock. A late gap after `dueAt` means a stalled enqueuer. */
  @ApiDateProperty()
  @ToJakartaISO()
  createdAt: string;

  /** The principal that enqueued it: the settlement runner's machine id today. */
  @ApiProperty()
  createdBy: number;

  /**
   * How many batches it wrote. Count these rather than reading batch ids:
   * ids have gaps, because a run that claims nothing still consumes one
   * (finding 10f).
   */
  @ApiProperty()
  batchCount: number;

  /** Purchases settled, summed over its batches. */
  @ApiProperty()
  transactionCount: number;

  @ApiMoneyProperty()
  @ToMoneyString()
  grossAmount: string;

  @ApiMoneyProperty()
  @ToMoneyString()
  feeAmount: string;

  @ApiMoneyProperty()
  @ToMoneyString()
  netAmount: string;

  @ApiProperty({
    enum: SettlementRunAttention,
    nullable: true,
    description: 'Why the run needs a person, or null',
  })
  attention: SettlementRunAttention | null;
}

/**
 * One batch of a run: up to 100 purchases settled in one transaction (500
 * before `f562a5a`), with their totals.
 */
export class SettlementBatchDto {
  constructor(
    data: PrismaRowOf<
      SettlementBatchDto,
      never,
      | 'sweptFrom'
      | 'sweptTo'
      | 'postedAt'
      | 'grossAmount'
      | 'feeAmount'
      | 'netAmount'
    >,
  ) {
    DtoHelper.assign(this, data);
  }

  /** Has gaps; see `SettlementRunDto.batchCount`. Order by it, don't count by it. */
  @ApiProperty()
  id: number;

  @ApiProperty()
  runId: number;

  @ApiProperty()
  transactionCount: number;

  @ApiMoneyProperty()
  @ToMoneyString()
  grossAmount: string;

  /** Gross minus net: the provider's cut plus the fees, as one figure. */
  @ApiMoneyProperty()
  @ToMoneyString()
  feeAmount: string;

  @ApiMoneyProperty()
  @ToMoneyString()
  netAmount: string;

  /**
   * The earliest and latest `paidAt` among its purchases. Descriptive only:
   * the claim never selected by a time window.
   */
  @ApiDateProperty({ nullable: true })
  @ToJakartaISONullable()
  sweptFrom: string | null;

  @ApiDateProperty({ nullable: true })
  @ToJakartaISONullable()
  sweptTo: string | null;

  /** App clock. */
  @ApiDateProperty()
  @ToJakartaISO()
  postedAt: string;
}
