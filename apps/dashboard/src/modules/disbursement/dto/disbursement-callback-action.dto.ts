import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

/**
 * Request body for `POST transactions/disbursement/{refresh-status,notify-merchant}`
 * (`DisbursementCallbackAction` in the frontend's
 * `transaction-disbursement.type.ts`).
 *
 * `disbursementId` is the row's numeric `id`, as the listing returns it. The
 * frontend sends it as a string (`String(record.id)`); both forms are
 * accepted, as for `withdrawalId`.
 */
export class DisbursementCallbackActionDto {
  @ApiProperty({ example: 42 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  disbursementId: number;
}
