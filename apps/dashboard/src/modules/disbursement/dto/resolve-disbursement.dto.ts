import { TransactionStatusEnum } from '@app/microservice';
import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { DtoHelper } from '../../../shared/helper';
import {
  AppliedCallbackDto,
  MerchantNotificationOutcomeDto,
} from '../../transaction-shared/dto/resend-callback.dto';
import { DisbursementTransactionDto } from './disbursement-transaction.dto';

/** The two outcomes an admin can record for a stuck payout. */
export const DisbursementResolution = {
  SUCCESS: TransactionStatusEnum.SUCCESS,
  FAILED: TransactionStatusEnum.FAILED,
} as const;
export type DisbursementResolution =
  (typeof DisbursementResolution)[keyof typeof DisbursementResolution];

/** As wide as a balance adjustment's reason and evidence (B12). */
export const RESOLUTION_TEXT_MAX_LENGTH = 500;

/** How old a PENDING payout must be to count as stuck, unless asked. */
export const DEFAULT_STUCK_AFTER_HOURS = 24;

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Request body for `POST transactions/disbursement/resolve` (B10).
 *
 * The admin has checked with the provider, outside the system, what happened
 * to a payout that never got a final callback, and records it here.
 * `disbursementId` takes a number or a numeric string, as notify-merchant's
 * does.
 */
export class ResolveDisbursementDto {
  @ApiProperty({ example: 42 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  disbursementId: number;

  /** `SUCCESS` if the provider paid the beneficiary, `FAILED` if it did not. */
  @ApiProperty({ enum: Object.values(DisbursementResolution) })
  @IsIn(Object.values(DisbursementResolution))
  status: DisbursementResolution;

  /** What the provider said, and how it was checked. Mandatory. */
  @ApiProperty({ maxLength: RESOLUTION_TEXT_MAX_LENGTH })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(RESOLUTION_TEXT_MAX_LENGTH)
  reason: string;

  /** Where the proof is: a ticket, a provider portal screenshot, an email. */
  @ApiProperty({
    required: false,
    nullable: true,
    maxLength: RESOLUTION_TEXT_MAX_LENGTH,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(RESOLUTION_TEXT_MAX_LENGTH)
  evidence?: string | null;
}

// Shared with resend-callback (B9), which reports the same thing.
export { MerchantNotificationOutcomeDto } from '../../transaction-shared/dto/resend-callback.dto';

/** What `POST transactions/disbursement/resolve` answers. */
export class ResolveDisbursementResultDto {
  constructor(data: ResolveDisbursementResultDto) {
    DtoHelper.assign(this, data);
  }

  /** The payout as it is now, the same shape as the listing's rows. */
  @ApiProperty({ type: DisbursementTransactionDto })
  disbursement: DisbursementTransactionDto;

  /**
   * The resolve stands either way. A merchant that was not told can be told
   * later with notify-merchant.
   */
  @ApiProperty({ type: MerchantNotificationOutcomeDto })
  merchantNotification: MerchantNotificationOutcomeDto;
}

/** Query for `GET transactions/disbursement/stuck`. */
export class StuckDisbursementQueryDto {
  /** List payouts PENDING for longer than this. Defaults to 24. */
  @ApiProperty({ required: false, example: DEFAULT_STUCK_AFTER_HOURS })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24 * 365)
  olderThanHours?: number;
}

/** What `POST transactions/disbursement/resend-callback` answers (B9). */
export class ResendDisbursementCallbackResultDto {
  constructor(data: ResendDisbursementCallbackResultDto) {
    DtoHelper.assign(this, data);
  }

  /** The payout as it is now, the same shape as the listing's rows. */
  @ApiProperty({ type: DisbursementTransactionDto })
  disbursement: DisbursementTransactionDto;

  /** The stored callback that was re-applied. */
  @ApiProperty({ type: AppliedCallbackDto })
  callback: AppliedCallbackDto;

  @ApiProperty({ type: MerchantNotificationOutcomeDto })
  merchantNotification: MerchantNotificationOutcomeDto;
}
