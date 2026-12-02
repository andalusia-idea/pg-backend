import {
  BalanceBucketEnum,
  BalanceDirectionEnum,
  BalanceHolderTypeEnum,
} from '@app/balance';
import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ApiDateProperty,
  ApiMoneyProperty,
  IsMoney,
  ToJakartaISO,
  ToMoneyString,
} from '../../../shared/decorator';
import { DtoHelper } from '../../../shared/helper';

/** One leg per bucket, and a holder has three buckets. */
export const MAX_ADJUSTMENT_LEGS = 3;

/** `BalanceAdjustment.reason` and `.evidence` are both `VarChar(500)`. */
export const ADJUSTMENT_TEXT_MAX_LENGTH = 500;

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** One bucket of the holder, moved one way. */
export class BalanceAdjustmentLegDto {
  @ApiProperty({ enum: BalanceBucketEnum })
  @IsIn(Object.values(BalanceBucketEnum))
  bucket: BalanceBucketEnum;

  @ApiProperty({ enum: BalanceDirectionEnum })
  @IsIn(Object.values(BalanceDirectionEnum))
  direction: BalanceDirectionEnum;

  /** Always positive; `direction` carries the sign. */
  @ApiMoneyProperty()
  @IsMoney()
  amount: string;
}

/**
 * Request body for `POST balance/adjustment` (B12).
 *
 * One holder per request, with one to three legs, each on a different bucket.
 * Each leg is saved as its own `BalanceAdjustment` row with its own ledger
 * entry, and all of them commit together or not at all. Moving money between
 * two buckets, such as a stranded reservation back to AVAILABLE, is therefore
 * one request with two legs, and cannot half-happen.
 */
export class CreateBalanceAdjustmentDto {
  @ApiProperty({ enum: BalanceHolderTypeEnum })
  @IsIn(Object.values(BalanceHolderTypeEnum))
  holderType: BalanceHolderTypeEnum;

  /**
   * The merchant's or agent's user id. The INTERNAL holder, the house, is
   * always 0.
   */
  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  holderId: number;

  @ApiProperty({ type: [BalanceAdjustmentLegDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ADJUSTMENT_LEGS)
  @ValidateNested({ each: true })
  @Type(() => BalanceAdjustmentLegDto)
  legs: BalanceAdjustmentLegDto[];

  /** Why the balance is wrong, in words someone can check later. Mandatory. */
  @ApiProperty({ maxLength: ADJUSTMENT_TEXT_MAX_LENGTH })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(ADJUSTMENT_TEXT_MAX_LENGTH)
  reason: string;

  /** Where the proof is: a ticket, a chat thread, a provider export's name. */
  @ApiProperty({
    required: false,
    nullable: true,
    maxLength: ADJUSTMENT_TEXT_MAX_LENGTH,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(ADJUSTMENT_TEXT_MAX_LENGTH)
  evidence?: string | null;
}

/**
 * Query for `GET balance/adjustment`. Give both fields for one holder's
 * history, or neither for every holder's.
 */
export class FilterBalanceAdjustmentDto {
  @ApiProperty({ enum: BalanceHolderTypeEnum, required: false })
  @IsOptional()
  @IsIn(Object.values(BalanceHolderTypeEnum))
  holderType?: BalanceHolderTypeEnum;

  @ApiProperty({ required: false })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  holderId?: number;
}

/** One saved adjustment: one bucket of one holder, moved one way. */
export class BalanceAdjustmentDto {
  constructor(data: BalanceAdjustmentDto) {
    DtoHelper.assign(this, data);
  }

  @ApiProperty()
  id: number;

  /**
   * The `BalanceEntry` this adjustment posted. That id is a `BigInt` in the
   * database, which `JSON.stringify` cannot serialize, so it is sent as a
   * string.
   */
  @ApiProperty({ type: String, nullable: true, example: '1042' })
  entryId: string | null;

  @ApiProperty({ enum: BalanceHolderTypeEnum })
  holderType: BalanceHolderTypeEnum;

  @ApiProperty()
  holderId: number;

  @ApiProperty({ enum: BalanceBucketEnum })
  bucket: BalanceBucketEnum;

  @ApiProperty({ enum: BalanceDirectionEnum })
  direction: BalanceDirectionEnum;

  @ApiMoneyProperty()
  @ToMoneyString()
  amount: string;

  @ApiProperty()
  reason: string;

  @ApiProperty({ type: String, nullable: true })
  evidence: string | null;

  @ApiDateProperty()
  @ToJakartaISO()
  createdAt: string;

  /** The admin who made it. */
  @ApiProperty()
  createdBy: number;
}

/** A holder's three buckets, as `GET balance/merchant/:id` names them. */
export class HolderBalanceDto {
  constructor(data: HolderBalanceDto) {
    DtoHelper.assign(this, data);
  }

  @ApiProperty({ enum: BalanceHolderTypeEnum })
  holderType: BalanceHolderTypeEnum;

  @ApiProperty()
  holderId: number;

  @ApiMoneyProperty()
  @ToMoneyString()
  balanceActive: string;

  @ApiMoneyProperty()
  @ToMoneyString()
  balancePending: string;

  @ApiMoneyProperty()
  @ToMoneyString()
  balanceReserved: string;
}

/** What `POST balance/adjustment` answers: what was saved, and the result. */
export class BalanceAdjustmentResultDto {
  constructor(data: BalanceAdjustmentResultDto) {
    DtoHelper.assign(this, data);
  }

  @ApiProperty({ type: [BalanceAdjustmentDto] })
  adjustments: BalanceAdjustmentDto[];

  /** The holder's balance after the adjustment, read in the same transaction. */
  @ApiProperty({ type: HolderBalanceDto })
  balance: HolderBalanceDto;
}
