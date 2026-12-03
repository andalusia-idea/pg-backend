import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { DtoHelper } from '../../../shared/helper';
import {
  AppliedCallbackDto,
  MerchantNotificationOutcomeDto,
} from '../../transaction-shared/dto/resend-callback.dto';
import { PurchaseTransactionDto } from './purchase-transaction.dto';

/**
 * Request body for `POST transactions/purchase/{resend-callback,refresh-status,notify-merchant}`
 * (`PurchaseCallbackAction` in the frontend's `transaction-purchase.type.ts`).
 *
 * `purchaseId` is the row's numeric `id`, as the listing returns it. The
 * frontend sends it as a string (`String(record.id)`); both forms are
 * accepted, as for `withdrawalId`.
 */
export class PurchaseCallbackActionDto {
  @ApiProperty({ example: 42 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  purchaseId: number;
}

/** What `POST transactions/purchase/resend-callback` answers (B9). */
export class ResendPurchaseCallbackResultDto {
  constructor(data: ResendPurchaseCallbackResultDto) {
    DtoHelper.assign(this, data);
  }

  /** The purchase as it is now, the same shape as the listing's rows. */
  @ApiProperty({ type: PurchaseTransactionDto })
  purchase: PurchaseTransactionDto;

  /** The stored callback that was re-applied. */
  @ApiProperty({ type: AppliedCallbackDto })
  callback: AppliedCallbackDto;

  /** Whether the merchant heard; null when the callback was not a payment, which isn't notified. */
  @ApiProperty({ type: MerchantNotificationOutcomeDto, nullable: true })
  merchantNotification: MerchantNotificationOutcomeDto | null;
}
