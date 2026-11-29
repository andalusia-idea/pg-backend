import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiMoneyProperty, IsMoney } from '../../../shared/decorator';

/**
 * Request body for `POST transactions/topup`.
 *
 * The merchant is the caller, from the token. The frontend also sends
 * `userId`; it is not declared here, so the validation pipe's `whitelist`
 * drops it, and it could not name another merchant if it tried.
 */
export class CreateTopupDto {
  /** The amount the merchant transferred to the house's account. */
  @ApiMoneyProperty()
  @IsMoney()
  nominal: string;

  /**
   * Proof of the transfer.
   *
   * A free label for now, stored as sent: there is no upload endpoint yet
   * (B13, deferred), so this cannot be a stored file's key. Optional, and
   * stored as an empty string when omitted.
   */
  @ApiProperty({ required: false, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  receiptImage?: string;
}
