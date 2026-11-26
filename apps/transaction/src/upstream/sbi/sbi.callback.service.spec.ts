import { ProviderNameEnum, TransactionStatusEnum } from '@app/microservice';
import { METADATA_KEY } from '@app/upstream';
import { Logger } from '@nestjs/common';
import { SbiCallbackService } from './sbi.callback.service';
import { SbiCallbackDto } from './sbi.dto';

/**
 * The callback carries **no status field** - the outcome exists only as prose in
 * `message` - and no signature, so the origin check is the whole of its
 * authentication. Those two facts are what these tests are about.
 */
describe('SbiCallbackService.translate', () => {
  const SYSTEM_REFERENCE = 'UAT-D-1';
  const SERVER_ID = '2408140700099132';
  const ALLOWED_IP = '103.177.144.188';

  const MESSAGE = {
    /** Doc p. 10, the reply SBI quotes for a successful prepaid top-up. */
    SUCCESS:
      'TRX DANAD.0895393712855 SUKSES, HRG:10000 SN: R240814.1900.210036. SALDO:640555995 REFID:UAT-D-1.',
    /** Doc p. 10. */
    REJECTED:
      'GAGAL, RC:14. TRX DANAD.0895393712855 KET:Nomor tujuan salah. SALDO:641093543 REFID:UAT-D-1.',
    /** `Need check` territory - SBI calls 08 GAGAL, we hold it. */
    SUSPECT: 'GAGAL, RC:08 .TRX DANAD.0895393712855 KET:Timeout dari biller.',
  };

  let allowedIps: string[];
  let service: SbiCallbackService;

  const callback = (over: Partial<SbiCallbackDto> = {}): SbiCallbackDto => ({
    clientId: SYSTEM_REFERENCE,
    serverId: SERVER_ID,
    message: MESSAGE.SUCCESS,
    product: 'DANAD',
    dest: '0895393712855',
    memberID: 'C00000',
    qty: '10000',
    ...over,
  });

  beforeEach(() => {
    allowedIps = [ALLOWED_IP];
    service = new SbiCallbackService({
      get CALLBACK_ALLOWED_IPS() {
        return allowedIps;
      },
    } as never);
  });

  afterEach(() => jest.restoreAllMocks());

  const accepted = (payload = callback(), ip: string | null = ALLOWED_IP) => {
    const translation = service.translate(payload, ip);
    if (!translation.accepted)
      throw new Error(`rejected: ${translation.reason}`);
    return translation.webhook;
  };

  describe('the outcome, which only exists in prose', () => {
    it('reads a success', () => {
      const webhook = accepted();

      expect(webhook.status).toBe(TransactionStatusEnum.SUCCESS);
      expect(webhook.providerName).toBe(ProviderNameEnum.SBI);
      expect(webhook.systemReference).toBe(SYSTEM_REFERENCE);
    });

    it('reads a verified rejection', () => {
      const webhook = accepted(callback({ message: MESSAGE.REJECTED }));

      expect(webhook.status).toBe(TransactionStatusEnum.FAILED);
      expect(webhook.metadata).toMatchObject({ responseCode: '14' });
    });

    /**
     * `RC:08` is one of the three SBI calls GAGAL and we do not. A FAILED here
     * would release the reservation on a transfer whose outcome the provider has
     * said it does not know.
     */
    it('holds a suspect code rather than releasing it', () => {
      const webhook = accepted(callback({ message: MESSAGE.SUSPECT }));

      expect(webhook.status).toBe(TransactionStatusEnum.PENDING);
      expect(webhook.metadata).toMatchObject({ responseCode: '08' });
    });

    it.each([
      ['an absent message', undefined],
      ['an empty message', ''],
    ])('resolves %s to PENDING', (_label, message) => {
      const webhook = accepted(callback({ message }));

      // `DisbursementWebhookService` writes the status and leaves the
      // reservation held, which is the only safe reading of silence.
      expect(webhook.status).toBe(TransactionStatusEnum.PENDING);
      expect(webhook.message).toBeNull();
    });

    it('warns when the callback said nothing at all', () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();

      accepted(callback({ message: '' }));

      expect(JSON.stringify(warn.mock.calls)).toContain('no message');
    });

    it('flags an integration fault separately from a rejection', () => {
      const webhook = accepted(
        callback({ message: 'GAGAL, RC:91 .TRX KET:Invalid mitra. #4' }),
      );

      expect(webhook.status).toBe(TransactionStatusEnum.FAILED);
      expect(webhook.metadata).toMatchObject({
        responseCode: '91',
        integrationFault: true,
      });
    });
  });

  describe('the provider reference', () => {
    it("prefers SBI's own serverId", () => {
      expect(accepted().providerReference).toBe(SERVER_ID);
    });

    it('falls back to the serial in the message', () => {
      const webhook = accepted(callback({ serverId: undefined }));

      expect(webhook.providerReference).toBe('R240814.1900.210036');
    });

    /**
     * `DisbursementTransaction.providerReference` is `String? @unique`, and
     * Postgres treats `''` as a value - so an empty one would be taken by the
     * first SBI payout and collide on every one after.
     */
    it('falls back to our own reference, never an empty string', () => {
      const webhook = accepted(
        callback({
          serverId: undefined,
          message: 'TRX DANAD. SUKSES, HRG:10000',
        }),
      );

      expect(webhook.providerReference).toBe(SYSTEM_REFERENCE);
      expect(webhook.providerReference).not.toBe('');
    });
  });

  describe('the origin, which is the only authentication', () => {
    it('accepts the address SBI publishes', () => {
      expect(service.translate(callback(), ALLOWED_IP).accepted).toBe(true);
    });

    it('rejects anything else', () => {
      const translation = service.translate(callback(), '203.0.113.9');

      expect(translation).toEqual({
        accepted: false,
        reason: 'origin not allowed',
      });
    });

    it('rejects an unknown origin when an allowlist is set', () => {
      // The shape a misconfigured `trustProxy` takes; allowing it would disable
      // the control silently.
      expect(service.translate(callback(), null).accepted).toBe(false);
    });

    it('allows any origin when the allowlist is empty, and says so loudly', () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      allowedIps = [];

      expect(service.translate(callback(), '203.0.113.9').accepted).toBe(true);
      expect(JSON.stringify(warn.mock.calls)).toContain(
        'SBI_CALLBACK_ALLOWED_IPS is empty',
      );
    });
  });

  it('keeps the whole query string as evidence', () => {
    const payload = callback();
    const webhook = accepted(payload);

    expect(webhook.rawPayload).toBe(payload);
    expect(webhook.metadata[METADATA_KEY.TRANSFER_CALLBACK]).toBe(payload);
    // `qty` and `dest` are echoes of what we sent - more than either other
    // provider's callback gives us, and worth keeping even though nothing
    // currently corroborates against them.
    expect(webhook.rawPayload).toMatchObject({
      qty: '10000',
      dest: '0895393712855',
    });
  });
});
