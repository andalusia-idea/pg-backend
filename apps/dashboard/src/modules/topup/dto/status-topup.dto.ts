import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

/**
 * Request body for `POST transactions/topup/{approve,reject}`.
 *
 * `topupId` is the row's numeric `id`, as the listing returns it. A numeric
 * string is accepted too.
 */
export class StatusTopupDto {
  @ApiProperty({ example: 42 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  topupId: number;
}
