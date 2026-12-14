import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsInt,
  Min,
} from 'class-validator';
import {
  ApiDateProperty,
  ToJakartaISONullable,
} from '../../../shared/decorator';
import { DtoHelper } from '../../../shared/helper';

/** At most this many purchases in one request: a page of the Unsettled tab, with room. */
export const SETTLE_MAX_IDS = 500;

/**
 * Request body for `POST settlement/settle` (B8), `SettleUnsettledBody` in the
 * frontend's `settlement.type.ts`: the purchases selected on the Unsettled tab.
 *
 * The ids are the rows' numeric `id`. The frontend sends them as strings; both
 * forms are accepted, as for the other action bodies.
 */
export class SettleUnsettledDto {
  @ApiProperty({ type: String, isArray: true, example: ['101', '102'] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(SETTLE_MAX_IDS)
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  ids: number[];
}

/** What a selected purchase will do once the queued runs have run. */
export const SettlePurchaseOutcome = {
  /** Ripe under its merchant's policy: its run settles it within about 2 minutes. */
  DUE: 'DUE',
  /** Not ripe yet: its policy releases it at `releaseAt`, and no run settles it sooner. */
  NOT_DUE_YET: 'NOT_DUE_YET',
  /** Settled already, by an earlier run. */
  ALREADY_SETTLED: 'ALREADY_SETTLED',
  /** Settlement can't take it at all; `detail` says why. */
  NOT_SETTLEABLE: 'NOT_SETTLEABLE',
  /** No such purchase. */
  NOT_FOUND: 'NOT_FOUND',
} as const;
export type SettlePurchaseOutcome =
  (typeof SettlePurchaseOutcome)[keyof typeof SettlePurchaseOutcome];

/** One selected purchase, and what happens to it. */
export class SettlePurchaseResultDto {
  constructor(data: SettlePurchaseResultDto) {
    DtoHelper.assign(this, data);
  }

  @ApiProperty()
  id: number;

  @ApiProperty({ enum: SettlePurchaseOutcome })
  outcome: SettlePurchaseOutcome;

  /** NOT_DUE_YET only: when its merchant's policy releases it. */
  @ApiDateProperty({ nullable: true })
  @ToJakartaISONullable()
  releaseAt: string | null;

  /** Why, for NOT_DUE_YET, NOT_SETTLEABLE and NOT_FOUND; null otherwise. */
  @ApiProperty({ type: String, nullable: true })
  detail: string | null;
}

/** One settlement run the request queued, or found already queued. */
export class SettleRunResultDto {
  constructor(data: SettleRunResultDto) {
    DtoHelper.assign(this, data);
  }

  /** `GET settlement/runs/:runId/batches` lists what it settled. */
  @ApiProperty()
  runId: number;

  @ApiProperty()
  merchantId: number;

  @ApiProperty({ example: 'QRIS' })
  paymentMethodName: string;

  /** True when an open run for this merchant and method was already waiting; none was added. */
  @ApiProperty()
  alreadyQueued: boolean;
}

/** What `POST settlement/settle` answers. */
export class SettleResultDto {
  constructor(data: SettleResultDto) {
    DtoHelper.assign(this, data);
  }

  @ApiProperty({ type: SettleRunResultDto, isArray: true })
  runs: SettleRunResultDto[];

  /** In the order the ids were sent. */
  @ApiProperty({ type: SettlePurchaseResultDto, isArray: true })
  purchases: SettlePurchaseResultDto[];
}
