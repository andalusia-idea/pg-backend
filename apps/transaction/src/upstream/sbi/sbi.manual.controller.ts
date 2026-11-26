import { AppConfig } from '@app/configuration';
import {
  EWalletEnum,
  isEwalletEnum,
  paymentMethodByBankCode,
  ProviderNameEnum,
} from '@app/microservice';
import {
  UpstreamException,
  type UpstreamTransferRequestDto,
} from '@app/upstream';
import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  Logger,
  Param,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { SBI_PRODUCT_CODE } from './sbi.constant';
import { SBI_STATUS_METADATA_KEY, SbiOtherService } from './sbi.other.service';
import { SbiService } from './sbi.service';

/** What `MoneyType` accepts, so a bad amount is a 400 and not a Decimal throw. */
const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/;

/**
 * Hand-driven SBI calls, for working out what their API actually does.
 *
 * **Everything goes through the real services**, deliberately. The point of
 * these endpoints is to exercise the signature, the `qty` conversion and the
 * reply parsing that production will use - a hand-rolled axios call here would
 * test a second implementation and prove nothing about the first. The earlier
 * version did exactly that, and sent `pin` and `password` as query parameters
 * while printing both to stdout.
 *
 * Disabled in production, like the Jatelindo equivalent: `opendenom` moves real
 * money.
 */
@ApiTags('Upstream - SBI (Manual test)')
@Controller('upstream/sbi')
export class SbiManualController {
  private readonly logger = new Logger(SbiManualController.name);

  constructor(
    private readonly appConfig: AppConfig,

    private readonly sbiService: SbiService,
    private readonly sbiOtherService: SbiOtherService,
  ) {}

  /**
   * Our float with SBI.
   *
   * **Also the cheapest credential check.** SBI has no login endpoint, so this
   * is the nearest equivalent to Jatelindo's - it is the one call that proves
   * the member ID, PIN and password are accepted without moving money. An
   * `RC:91 Invalid mitra` here is about the account; an `RC:93 Invalid
   * signature` is about the formula.
   *
   * Note the balance signature is an **assumption** - SBI publishes one formula
   * with slots for product, dest and refID, and this endpoint has none of them.
   * See `SbiAuthService.buildBalanceSignature`. If this is the only call that
   * returns `RC:93`, that assumption is why.
   */
  @Get('balance')
  @ApiOperation({ summary: 'Check Balance (and verify credentials)' })
  async balance() {
    this.assertNotProduction();

    return this.surfaceUpstreamErrors(async () => {
      const { balance, raw } = await this.sbiOtherService.balanceInquiry();

      return {
        balance,
        // Returned alongside, because `balance` is null whenever the reply was
        // not a number - and the reply is then the only thing that says why.
        raw,
        readable: balance !== null,
      };
    });
  }

  /**
   * Ask SBI what became of one transaction.
   *
   * `product` and `dest` are required because SBI keys its status check by
   * product + dest + refID rather than by the reference alone - the one provider
   * here where our own reference is not enough to ask the question.
   *
   * **This may not be a read.** SBI documents no HTTP-GET status format at all;
   * the shape here is the one from their Postman collection, which is a top-up
   * URL with `qty` omitted. If they default a missing `qty` rather than treating
   * the call as an enquiry, this sends a transaction. Use a `systemReference`
   * that has already been sent, so `RC:94 Duplicate Reff ID` stands between you
   * and a second payout, and read `SbiOtherService.transactionStatus` before
   * pointing this at anything that matters.
   */
  @Get('status/:systemReference')
  @ApiOperation({ summary: 'Transaction Status by SystemReference' })
  @ApiQuery({
    name: 'product',
    example: 'DANAD',
    description: "SBI's product code",
  })
  @ApiQuery({ name: 'dest', example: '0895393712855' })
  async transactionStatus(
    @Param('systemReference') systemReference: string,
    @Query('product') product: string,
    @Query('dest') dest: string,
  ) {
    this.assertNotProduction();

    this.require({ systemReference, product, dest });

    return this.surfaceUpstreamErrors(() =>
      this.sbiOtherService.transactionStatus({
        systemReference,
        providerReference: null,
        metadata: {
          [SBI_STATUS_METADATA_KEY.PRODUCT]: product,
          [SBI_STATUS_METADATA_KEY.DEST]: dest,
        },
      }),
    );
  }

  /**
   * Send a real open-denom wallet payout.
   *
   * `amount` is whole rupiah and goes out as `qty`, which is what open denom
   * overloads that parameter to mean. A fractional amount is refused before the
   * call - see `SbiService.toWholeRupiah`.
   *
   * `refID` is optional and worth setting by hand: it is what the status check
   * is keyed by, and re-sending one deliberately is how you see `RC:94`. Left
   * out, it is stamped `SBI-MANUAL-` so these are separable from real traffic in
   * SBI's own reports.
   */
  @Get('opendenom')
  @ApiOperation({ summary: 'Dompet Digital Bebas Denom (sends real money)' })
  @ApiQuery({ name: 'bankCode', enum: EWalletEnum, example: EWalletEnum.DANA })
  @ApiQuery({ name: 'dest', example: '0895393712855' })
  @ApiQuery({ name: 'amount', example: '10000', description: 'Whole rupiah' })
  @ApiQuery({ name: 'refID', required: false })
  async openDenom(
    @Query('bankCode') bankCode: string,
    @Query('dest') dest: string,
    @Query('amount') amount: string,
    @Query('refID') refID?: string,
  ) {
    this.assertNotProduction();

    this.require({ bankCode, dest, amount });

    if (!isEwalletEnum(bankCode)) {
      throw new BadRequestException(
        `bankCode must be one of ${Object.values(EWalletEnum).join(', ')}`,
      );
    }
    if (!(bankCode in SBI_PRODUCT_CODE)) {
      // GOPAY is absent from the map rather than empty, so it is refused here
      // instead of going out as `product=` and coming back RC:97.
      throw new BadRequestException(
        `SBI carries no product for ${bankCode}; route it to JATELINDO or MOTIONPAY`,
      );
    }
    if (!MONEY_PATTERN.test(amount)) {
      throw new BadRequestException(
        'amount must be digits, optionally with up to two decimal places',
      );
    }

    const systemReference = refID ?? `SBI-MANUAL-${Date.now()}`;

    const request: UpstreamTransferRequestDto = {
      systemReference,
      merchantReference: systemReference,
      providerName: ProviderNameEnum.SBI,
      paymentMethodName: paymentMethodByBankCode(bankCode),
      amount: { value: amount, currency: 'IDR' },
      bankCode,
      accountNumber: dest,
      accountHolderName: null,
      note: 'SBI manual test',
    };

    this.logger.warn({
      msg: 'Sending a real SBI payout from the manual endpoint',
      systemReference,
      bankCode,
      dest,
      amount,
    });

    return this.surfaceUpstreamErrors(() =>
      this.sbiService.createTransfer(request),
    );
  }

  /** Reject blank query parameters with a 400 rather than signing an empty one. */
  private require(values: Record<string, string | undefined>): void {
    const missing = Object.entries(values)
      .filter(([, value]) => value === undefined || value.trim() === '')
      .map(([key]) => key);

    if (missing.length > 0) {
      throw new BadRequestException(`missing required: ${missing.join(', ')}`);
    }
  }

  private async surfaceUpstreamErrors<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof UpstreamException) {
        this.logger.error({
          msg: 'SBI call failed',
          provider: error.provider,
          reason: error.message,
          context: error.context,
        });

        throw new HttpException(
          {
            provider: error.provider,
            message: error.message,
            context: error.context,
          },
          HttpStatus.BAD_GATEWAY,
        );
      }
      throw error;
    }
  }

  private assertNotProduction(): void {
    if (this.appConfig.IS_PRODUCTION) {
      throw new ForbiddenException(
        `${ProviderNameEnum.SBI} manual test endpoints are disabled in production`,
      );
    }
  }
}
