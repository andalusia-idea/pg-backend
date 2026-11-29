import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, Min } from 'class-validator';

/**
 * How an admin clears a withdrawal.
 *
 * - `MANUAL`: the admin paid it outside the system and is recording that.
 * - `API`: a provider pays it out. Not built yet, so it is refused (B7).
 */
export const WithdrawalApprovalMethod = {
  API: 'API',
  MANUAL: 'MANUAL',
} as const;
export type WithdrawalApprovalMethod =
  (typeof WithdrawalApprovalMethod)[keyof typeof WithdrawalApprovalMethod];

/**
 * Request body for `POST transactions/withdraw/reject`, and the base of
 * approve's.
 *
 * `withdrawalId` is the row's numeric `id`, as the listing returns it. The
 * frontend sends it as a string (`String(record.id)`); both forms are
 * accepted.
 */
export class StatusWithdrawalDto {
  @ApiProperty({ example: 42 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  withdrawalId: number;
}

/** Request body for `POST transactions/withdraw/approve`. */
export class ApproveWithdrawalDto extends StatusWithdrawalDto {
  @ApiProperty({ enum: WithdrawalApprovalMethod })
  @IsIn(Object.values(WithdrawalApprovalMethod))
  approvalMethod: WithdrawalApprovalMethod;
}
