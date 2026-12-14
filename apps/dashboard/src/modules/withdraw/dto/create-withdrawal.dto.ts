import { ApiProperty } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ApiMoneyProperty, IsMoney } from '../../../shared/decorator';

/**
 * The two rails a withdrawal can take. The same values the listing returns as
 * `paymentMethodName`, so a request and the row it creates use one name.
 */
export const WithdrawPaymentMethod = {
  TRANSFERBANK: 'TRANSFERBANK',
  USDT: 'USDT',
} as const;
export type WithdrawPaymentMethod =
  (typeof WithdrawPaymentMethod)[keyof typeof WithdrawPaymentMethod];

/**
 * Digits only, 8 to 17 of them: the frontend's `BANK_ACCOUNT_NUMBER_REGEXP`,
 * chosen to span every major Indonesian bank.
 */
export const BANK_ACCOUNT_NUMBER_PATTERN = /^\d{8,17}$/;

const isBank = (dto: CreateWithdrawalDto) =>
  dto.paymentMethodName === WithdrawPaymentMethod.TRANSFERBANK;

/**
 * Request body for `POST transactions/withdraw` (D21, settled 2026-11-30).
 *
 * The holder is the caller, from the token. The frontend also sends `userId`;
 * it is not declared here, so the validation pipe's `whitelist` drops it.
 *
 * USDT takes no destination at all: the wallet address is exchanged with the
 * admin outside this system, and a USDT withdrawal is always approved by hand.
 */
export class CreateWithdrawalDto {
  /**
   * The amount to receive. Fees go on top: the holder's balance is charged
   * `netNominal`, which is `nominal` plus fees.
   */
  @ApiMoneyProperty()
  @IsMoney()
  nominal: string;

  @ApiProperty({ enum: WithdrawPaymentMethod })
  @IsIn(Object.values(WithdrawPaymentMethod))
  paymentMethodName: WithdrawPaymentMethod;

  /**
   * TRANSFERBANK only, and required there: a `config.Bank` code, the `name`
   * that `common/div?div=BANK` returns. Not the bank's display name, which
   * changes when a bank is renamed.
   */
  @ApiProperty({ required: false, example: '014' })
  @ValidateIf(isBank)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  bankCode?: string;

  /** TRANSFERBANK only, and required there. */
  @ApiProperty({ required: false, example: '1234567890' })
  @ValidateIf(isBank)
  @IsString()
  @Matches(BANK_ACCOUNT_NUMBER_PATTERN, {
    message: 'accountNumber must be 8 to 17 digits',
  })
  accountNumber?: string;

  /**
   * TRANSFERBANK only, optional: the name on the destination account, for the
   * admin who pays it out. Not checked against the bank.
   */
  @ApiProperty({ required: false, maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  accountHolderName?: string;
}
