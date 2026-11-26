import { EWalletEnum, TransactionStatusEnum } from '@app/microservice';
import {
  UpstreamException,
  UpstreamTransferException,
  UpstreamTransferStep,
} from '@app/upstream';
import { SbiService } from './sbi.service';

/**
 * Two defects, both in the one line that decides how much money moves.
 *
 * `qty` carries rupiah rather than a quantity on an open-denom product, and
 * `amount.value` is a `MoneyType` the disbursement layer builds with
 * `toFixed(2)` - so the unconverted value went out as `qty=10000.00`. The call
 * was also a POST at an endpoint that is only ever a GET.
 */
describe('SbiService.createTransfer', () => {
  let request: jest.Mock;
  let service: SbiService;

  const params = (value: string) =>
    ({
      systemReference: 'SYS-1',
      merchantReference: 'UAT-D-1',
      providerName: 'SBI',
      paymentMethodName: 'TRANSFEREWALLET',
      amount: { value, currency: 'IDR' },
      bankCode: EWalletEnum.DANA,
      accountNumber: '0895393712855',
      accountHolderName: null,
      note: '',
    }) as never;

  const sentParams = () =>
    (request.mock.calls[0][1] as { params: Record<string, string> }).params;

  beforeEach(() => {
    request = jest.fn().mockResolvedValue('TRX DANAD.0895393712855 SUKSES,');
    service = new SbiService(
      {} as never,
      {
        request,
        getMemberID: () => 'C00000',
        buildSignature: () => 'aahZOQ0XNN9RNsZk-ggJEDsDsQU',
      } as never,
    );
  });

  it('sends qty as whole rupiah, with no decimal point', async () => {
    await service.createTransfer(params('10000.00'));

    expect(sentParams().qty).toBe('10000');
  });

  it.each([
    ['10000.00', '10000'],
    ['10000', '10000'],
    ['50000.00', '50000'],
    ['1500000.00', '1500000'],
  ])('converts %s to qty=%s', async (value, expected) => {
    await service.createTransfer(params(value));

    expect(sentParams().qty).toBe(expected);
  });

  it('calls the transaction endpoint by GET', async () => {
    await service.createTransfer(params('10000.00'));

    const [, config] = request.mock.calls[0];
    expect(config.method).toBe('GET');
    expect(config.url).toBe('/http-get');
  });

  /**
   * `DisbursementService.route` now has an SBI branch, so a routing row is the
   * only thing standing between a merchant's payout and this service - and
   * routing is per-wallet data an admin enters, not code.
   */
  describe('a wallet SBI does not carry', () => {
    const toWallet = (bankCode: string) =>
      ({ ...(params('10000.00') as object), bankCode }) as never;

    it.each([
      // SBI's open-denom catalogue has no GOPAY product.
      [EWalletEnum.GOPAY],
      // The TRANSFERBANK rail reaching SBI at all is a misconfiguration;
      // `bankCode` is a bare `Type.String()`, so nothing rejects it earlier.
      ['014'],
      [''],
    ])('refuses %s without calling SBI', async (bankCode) => {
      await expect(
        service.createTransfer(toWallet(bankCode)),
      ).rejects.toBeInstanceOf(UpstreamTransferException);

      expect(request).not.toHaveBeenCalled();
    });

    it('names the bank code and what SBI does carry', async () => {
      const error = await service
        .createTransfer(toWallet(EWalletEnum.GOPAY))
        .catch((caught: UpstreamTransferException) => caught);

      expect(error).toMatchObject({
        message: expect.stringContaining(EWalletEnum.GOPAY),
        // Verifiably unsent, so `recordFailure` hands the reservation back.
        outcomeUnknown: false,
        context: { supported: ['DANA', 'SHOPEEPAY', 'OVO'] },
      });
    });

    it.each([EWalletEnum.DANA, EWalletEnum.OVO, EWalletEnum.SHOPEEPAY])(
      'still carries %s',
      async (bankCode) => {
        await service.createTransfer(toWallet(bankCode));

        expect(request).toHaveBeenCalled();
      },
    );
  });

  describe('an amount SBI cannot send', () => {
    /**
     * Rejected rather than rounded: the reservation was taken for `netNominal`,
     * and sending a rounded figure would move a different amount from the one
     * held with nothing in either system able to explain the gap afterwards.
     */
    it.each(['10000.50', '10000.01', '9999.99'])(
      'refuses the fractional amount %s',
      async (value) => {
        await expect(
          service.createTransfer(params(value)),
        ).rejects.toBeInstanceOf(UpstreamTransferException);

        expect(request).not.toHaveBeenCalled();
      },
    );

    it.each(['0', '0.00'])(
      'refuses the non-positive amount %s',
      async (value) => {
        await expect(
          service.createTransfer(params(value)),
        ).rejects.toBeInstanceOf(UpstreamTransferException);

        expect(request).not.toHaveBeenCalled();
      },
    );

    /**
     * The two fields `recordFailure` actually reads. `outcomeUnknown: false` is
     * what gives the merchant their reservation back - correct here, because the
     * request never left this process - and `step` only picks which metadata key
     * records the error.
     */
    it('reports a verified failure, so the reservation is released', async () => {
      const error = (await service
        .createTransfer(params('10000.50'))
        .catch((e: unknown) => e)) as UpstreamTransferException;

      expect(error.outcomeUnknown).toBe(false);
      // PAYMENT, not INQUIRY: SBI is a single call with no inquiry leg.
      expect(error.step).toBe(UpstreamTransferStep.PAYMENT);
    });

    it('says what the amount was, so the row can be explained', async () => {
      const error = (await service
        .createTransfer(params('10000.50'))
        .catch((e: unknown) => e)) as UpstreamTransferException;

      expect(error.message).toContain('10000.50');
      expect(error.context).toMatchObject({ systemReference: 'SYS-1' });
    });
  });
});

/**
 * How the reply is turned into an outcome, which is where a stuck reservation
 * would hide.
 *
 * The contract `DisbursementService` imposes: a refusal must **throw**, because
 * the reservation is released on the catch path only. A returned
 * `status: FAILED` goes through `recordUpstreamResult`, which writes the status
 * and leaves the money in RESERVED with nothing left to release it - the same
 * shape as the payout bug found on 18 Nov.
 */
describe('SbiService.createTransfer reply handling', () => {
  const REPLY = {
    SUCCESS:
      'TRX DANAD.0895393712855 SUKSES, HRG:10000 SN: R240814.1900.210036. SALDO:640555995 REFID:SYS-1.',
    SUCCESS_NO_SERIAL:
      'TRX DANAD.0895393712855 SUKSES, HRG:10000 SALDO:640555995.',
    PENDING: 'TRX DANAD.0895393712855 PENDING. RC:02',
    SUSPECT: 'GAGAL, RC:08 .TRX DANAD.0895393712855 KET:Timeout dari biller.',
    REJECTED:
      'GAGAL, RC:14. TRX DANAD.0895393712855 KET:Nomor tujuan salah. SALDO:641093543 REFID:SYS-1.',
  };

  let request: jest.Mock;
  let service: SbiService;

  const params = {
    systemReference: 'SYS-1',
    merchantReference: 'UAT-D-1',
    providerName: 'SBI',
    paymentMethodName: 'TRANSFEREWALLET',
    amount: { value: '10000.00', currency: 'IDR' },
    bankCode: EWalletEnum.DANA,
    accountNumber: '0895393712855',
    accountHolderName: 'BUDI SANTOSO',
    note: '',
  } as never;

  beforeEach(() => {
    request = jest.fn().mockResolvedValue(REPLY.SUCCESS);
    service = new SbiService(
      {} as never,
      {
        request,
        getMemberID: () => 'C00000',
        buildSignature: () => 'aahZOQ0XNN9RNsZk-ggJEDsDsQU',
      } as never,
    );
  });

  it('reads a success and takes the serial as the provider reference', async () => {
    const result = await service.createTransfer(params);

    expect(result.status).toBe(TransactionStatusEnum.SUCCESS);
    expect(result.providerReference).toBe('R240814.1900.210036');
    expect(result.message).toBe(REPLY.SUCCESS);
    expect(result.metadata).toMatchObject({ TRANSFER_PAYMENT: REPLY.SUCCESS });
  });

  /**
   * `providerReference` is `String? @unique` on the row, and Postgres treats the
   * empty string as a value - so `''` would be taken by the first SBI payout and
   * collide on every one after, inside a `recordUpstreamResult` that swallows
   * the error and leaves the row unmatched.
   */
  it('never returns an empty provider reference', async () => {
    request.mockResolvedValue(REPLY.SUCCESS_NO_SERIAL);

    const result = await service.createTransfer(params);

    expect(result.providerReference).not.toBe('');
    expect(result.providerReference).toBe('SYS-1');
  });

  /** `recordUpstreamResult` writes this onto the row, so `''` erases it. */
  it('echoes the merchant name rather than blanking it', async () => {
    const result = await service.createTransfer(params);

    expect(result.accountHolderName).toBe('BUDI SANTOSO');
  });

  it.each([
    ['an explicit RC:02', REPLY.PENDING],
    ['a suspect RC:08', REPLY.SUSPECT],
    ['a reply it cannot parse', ''],
  ])('returns %s as PENDING without throwing', async (_label, reply) => {
    request.mockResolvedValue(reply);

    const result = await service.createTransfer(params);

    // Returned, not thrown: the reservation must stay held while the outcome is
    // unresolved.
    expect(result.status).toBe(TransactionStatusEnum.PENDING);
  });

  describe('a refusal', () => {
    beforeEach(() => request.mockResolvedValue(REPLY.REJECTED));

    it('throws rather than returning FAILED', async () => {
      await expect(service.createTransfer(params)).rejects.toBeInstanceOf(
        UpstreamTransferException,
      );
    });

    it('reports it as verified, so the reservation is released', async () => {
      const error = (await service
        .createTransfer(params)
        .catch((e: unknown) => e)) as UpstreamTransferException;

      expect(error.outcomeUnknown).toBe(false);
      expect(error.step).toBe(UpstreamTransferStep.PAYMENT);
      expect(error.context).toMatchObject({ responseCode: '14' });
    });

    it("carries SBI's own reason as the message", async () => {
      const error = (await service
        .createTransfer(params)
        .catch((e: unknown) => e)) as UpstreamTransferException;

      expect(error.message).toContain('Nomor tujuan salah');
    });

    /**
     * SBI has no inquiry leg, so nothing about the destination was confirmed by
     * anyone. A beneficiary here would put an unverified wallet number on the
     * row as a verified one.
     */
    it('claims no confirmed beneficiary', async () => {
      const error = (await service
        .createTransfer(params)
        .catch((e: unknown) => e)) as UpstreamTransferException;

      expect(error.beneficiary).toBeNull();
    });
  });

  describe('a call that did not complete', () => {
    /**
     * The one that matters most. `recordFailure` defaults `outcomeUnknown` to
     * false for any error that is not an `UpstreamTransferException` - so a bare
     * `UpstreamException` escaping from the transport would mark a timed-out
     * payout FAILED and hand back a reservation while the money may already be
     * in the recipient's wallet.
     */
    it('leaves the outcome unknown when there was no answer', async () => {
      request.mockRejectedValue(
        new UpstreamException('SBI', 'createTransfer failed', {
          code: 'ETIMEDOUT',
        }),
      );

      const error = (await service
        .createTransfer(params)
        .catch((e: unknown) => e)) as UpstreamTransferException;

      expect(error).toBeInstanceOf(UpstreamTransferException);
      expect(error.outcomeUnknown).toBe(true);
    });

    it('calls it verified when SBI did answer', async () => {
      request.mockRejectedValue(
        new UpstreamException('SBI', 'createTransfer failed', { status: 502 }),
      );

      const error = (await service
        .createTransfer(params)
        .catch((e: unknown) => e)) as UpstreamTransferException;

      expect(error.outcomeUnknown).toBe(false);
    });
  });
});
