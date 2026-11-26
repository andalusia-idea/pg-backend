import { TransactionStatusEnum } from '@app/microservice';
import { METADATA_KEY, UpstreamException } from '@app/upstream';
import { SBI_STATUS_METADATA_KEY, SbiOtherService } from './sbi.other.service';

/**
 * Fixtures are verbatim SBI replies - from their Postman collection, from
 * DOKUMEN TEKNIS SMARTBILLER v2 p. 10, and from the live reply this account got
 * on 26 Oct 2026. They are quoted exactly, including the inconsistent spacing
 * around `RC:`, because the parsing is the whole risk here: there is no schema
 * to validate against, only a sentence.
 */
const REPLY = {
  /** Doc p. 10, prepaid success. Note the serial contains periods of its own. */
  SUCCESS:
    'TRX T25.0895352090205 SUKSES, HRG:24493 SN: R240814.1900.210036. SALDO:640555995 REFID:703674299.',
  /** Postman, TOPUP GAGAL. */
  INSUFFICIENT: 'TRX T1.089652137194 GAGAL. MSG:  Saldo tidak cukup . RC : 96 ',
  /** Live reply, 26 Oct 2026. */
  INVALID_PARTNER:
    'GAGAL, RC:91 .TRX DANAD.0895393712855 KET:Invalid mitra. #4',
  /** Doc p. 10, wrong destination. */
  WRONG_DEST:
    'GAGAL, RC:14. TRX TP15.082236929165 KET:Nomor tujuan salah. SALDO:641093543 REFID:703674211.',
  /** Postman, CEK STATUS. */
  STATUS:
    'PAY PLN.555787686865 SUKSES, DATA:R1 /1300 HRG:302750 SN:SNKU REFID:55559898.',
};

describe('SbiOtherService.transactionStatus', () => {
  const SYSTEM_REFERENCE = 'UAT-D-1';
  const METADATA = {
    [SBI_STATUS_METADATA_KEY.PRODUCT]: 'DANAD',
    [SBI_STATUS_METADATA_KEY.DEST]: '0895393712855',
  };

  let request: jest.Mock;
  let service: SbiOtherService;

  // Two helpers rather than a default parameter: `dtoWith(undefined)` has to
  // mean "no metadata at all", and a default would silently substitute the good
  // one for exactly the case under test.
  const dtoWith = (metadata: Record<string, unknown> | undefined) => ({
    systemReference: SYSTEM_REFERENCE,
    providerReference: null,
    metadata,
  });
  const dto = () => dtoWith(METADATA);

  beforeEach(() => {
    request = jest.fn().mockResolvedValue(REPLY.SUCCESS);
    service = new SbiOtherService({
      request,
      getMemberID: () => 'C00000',
      buildSignature: () => 'aahZOQ0XNN9RNsZk-ggJEDsDsQU',
    } as never);
  });

  /**
   * SBI keys its status check by product + dest + refID, so our own reference is
   * not enough to ask the question. A missing value would otherwise stringify
   * into the signature as "undefined" and come back `RC:93`, sending whoever
   * reads the log after a signature bug that is not there.
   */
  it.each([
    ['no metadata at all', undefined],
    ['an empty metadata object', {}],
    ['a missing product', { dest: '0895393712855' }],
    ['a missing dest', { product: 'DANAD' }],
    ['a blank product', { product: '', dest: '0895393712855' }],
  ])('refuses %s before calling SBI', async (_label, metadata) => {
    await expect(
      service.transactionStatus(dtoWith(metadata) as never),
    ).rejects.toBeInstanceOf(UpstreamException);

    expect(request).not.toHaveBeenCalled();
  });

  it('asks the transaction endpoint by GET with the original refID', async () => {
    await service.transactionStatus(dto() as never);

    const [, config] = request.mock.calls[0];
    expect(config.method).toBe('GET');
    expect(config.url).toBe('/http-get');
    expect(config.params).toMatchObject({
      product: 'DANAD',
      dest: '0895393712855',
      refID: SYSTEM_REFERENCE,
      memberID: 'C00000',
    });
  });

  /**
   * The parameter that is *absent* is the one that matters: `qty` is what makes
   * the same URL a top-up instead of an enquiry. Pinned so a well-meaning
   * refactor cannot add it and turn every status check into a payment.
   */
  it('never sends qty on a status check', async () => {
    await service.transactionStatus(dto() as never);

    expect(request.mock.calls[0][1].params).not.toHaveProperty('qty');
  });

  it('normalises a success, taking the serial as the provider reference', async () => {
    const result = await service.transactionStatus(dto() as never);

    expect(result.status).toBe(TransactionStatusEnum.SUCCESS);
    expect(result.systemReference).toBe(SYSTEM_REFERENCE);
    // `SN: R240814.1900.210036.` - the periods inside the value are the reason
    // fields cannot be read as "up to the next period".
    expect(result.providerReference).toBe('R240814.1900.210036');
    expect(result.metadata[METADATA_KEY.TRANSFER_STATUS]).toBe(REPLY.SUCCESS);
  });

  it('keeps the whole reply as the message, for the record', async () => {
    const result = await service.transactionStatus(dto() as never);

    expect(result.message).toBe(REPLY.SUCCESS);
  });

  it.each([
    ['96', REPLY.INSUFFICIENT, true],
    ['91', REPLY.INVALID_PARTNER, true],
    ['14', REPLY.WRONG_DEST, false],
  ])(
    'reads RC:%s as a verified failure',
    async (code, reply, integrationFault) => {
      request.mockResolvedValue(reply);

      const result = await service.transactionStatus(dto() as never);

      expect(result.status).toBe(TransactionStatusEnum.FAILED);
      expect(result.metadata).toMatchObject({
        responseCode: code,
        integrationFault,
      });
    },
  );

  it('holds the reservation when the reply cannot be read', async () => {
    request.mockResolvedValue('');

    const result = await service.transactionStatus(dto() as never);

    expect(result.status).toBe(TransactionStatusEnum.PENDING);
    expect(result.message).toBeNull();
  });

  it('keeps a provider reference we already had rather than blanking it', async () => {
    // A failure reply carries no SN and no Serverid. Overwriting a known
    // reference with '' would lose the only handle on the upstream record.
    request.mockResolvedValue(REPLY.INVALID_PARTNER);

    const result = await service.transactionStatus({
      ...dto(),
      providerReference: 'KNOWN-REF',
    } as never);

    expect(result.providerReference).toBe('KNOWN-REF');
  });
});

describe('SbiOtherService.balanceInquiry', () => {
  let request: jest.Mock;
  let service: SbiOtherService;

  beforeEach(() => {
    request = jest.fn().mockResolvedValue('-283695');
    service = new SbiOtherService({
      request,
      getMemberID: () => 'C00000',
      buildSignature: () => 'sig',
      buildBalanceSignature: () => 'balancesig',
    } as never);
  });

  /** SBI's own sample is negative - they run a credit line, not a float. */
  it('reads a negative balance as a number, not a parse failure', async () => {
    const result = await service.balanceInquiry();

    expect(result).toEqual({ balance: -283695, raw: '-283695' });
  });

  it('uses the balance endpoint and its own signature', async () => {
    await service.balanceInquiry();

    const [, config] = request.mock.calls[0];
    expect(config.url).toBe('/http-get/balance');
    expect(config.params.sign).toBe('balancesig');
    expect(config.params).not.toHaveProperty('product');
  });

  it('gives null, not zero, when the reply is not a number', async () => {
    // Zero would read as "no float", which is indistinguishable from the thing
    // that actually causes RC:96 - and would make a pre-flight check refuse
    // every payout.
    request.mockResolvedValue('GAGAL, RC:93. Invalid signature');

    await expect(service.balanceInquiry()).resolves.toEqual({
      balance: null,
      raw: 'GAGAL, RC:93. Invalid signature',
    });
  });
});
