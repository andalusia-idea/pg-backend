import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

/**
 * Request body for `POST transactions/purchase/{refresh-status,notify-merchant}`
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
