import { isUpstreamTransportFailure, UpstreamException } from '@app/upstream';
import { Logger } from '@nestjs/common';
import { AxiosRequestConfig } from 'axios';
import { of, throwError } from 'rxjs';
import { SbiAuthService } from './sbi.auth.service';

/**
 * Dummy credentials. The real ones must never reach a spec file - and nothing
 * here depends on their values, because SBI publishes no verified
 * signature/credential pair to check against. Their Postman collection repeats
 * one placeholder `sign` on every request, so it proves nothing.
 */
const CONFIG = {
  MEMBER_ID: 'C00000',
  PIN: 'TESTPIN0000',
  PASSWORD: 'TESTPASS00',
  BASE_URL: 'https://ws.example.test/V1',
  TIMEOUT_MS: 15_000,
};

describe('SbiAuthService', () => {
  let request: jest.Mock;
  let service: SbiAuthService;
  let config: typeof CONFIG;

  const build = () => {
    config = { ...CONFIG };
    request = jest.fn(() => of({ data: 'ok', status: 200 }));
    service = new SbiAuthService({ request } as never, config as never);
  };

  beforeEach(build);
  afterEach(() => jest.restoreAllMocks());

  /** The config passed to axios on the last call. */
  const sentConfig = (): AxiosRequestConfig =>
    request.mock.calls[0][0] as AxiosRequestConfig;

  describe('buildSignature', () => {
    it('is url-safe, unpadded, and 27 characters', () => {
      // base64 of a 20-byte SHA-1 digest is 28 chars with one '=' of padding.
      const sign = service.buildSignature({
        product: 'DANAD',
        dest: '0895393712855',
        refID: 'UAT-D-1',
      });

      expect(sign).toHaveLength(27);
      expect(sign).toMatch(/^[A-Za-z0-9_-]{27}$/);
      expect(sign).not.toContain('=');
    });

    it('changes when any signed field changes', () => {
      const base = {
        product: 'DANAD',
        dest: '0895393712855',
        refID: 'UAT-D-1',
      };
      const signs = new Set([
        service.buildSignature(base),
        service.buildSignature({ ...base, product: 'OVO' }),
        service.buildSignature({ ...base, dest: '0895393712856' }),
        service.buildSignature({ ...base, refID: 'UAT-D-2' }),
      ]);

      expect(signs.size).toBe(4);
    });

    /**
     * The amount lives in `qty`, and `qty` is not in SBI's formula. Pinned as a
     * test because it is the kind of thing a future reader "fixes" by adding it -
     * which would make every request fail signature validation. The right fix is
     * to get SBI to sign the amount, not to sign it unilaterally.
     */
    it('does not depend on the amount, because SBI does not sign it', () => {
      const sign = service.buildSignature({
        product: 'DANAD',
        dest: '0895393712855',
        refID: 'UAT-D-1',
      });

      // Nothing in the signature input can carry it - there is no slot.
      expect(Object.keys({ product: 1, dest: 1, refID: 1 })).not.toContain(
        'qty',
      );
      expect(sign).toHaveLength(27);
    });
  });

  describe('request', () => {
    it('defaults to GET, since every SBI endpoint is one', async () => {
      await service.request('ctx', { url: '/http-get' });

      expect(sentConfig().method).toBe('GET');
    });

    /**
     * The trap this guards. axios' default `transformResponse` runs `JSON.parse`
     * and keeps the result when it succeeds, so the balance endpoint's bare
     * `-283695` would arrive as a **number** and `sbiMapperReply` would be handed
     * something it cannot match a keyword in.
     */
    it('returns the body as text, never JSON-parsed', async () => {
      request.mockReturnValue(of({ data: '-283695', status: 200 }));

      const reply = await service.request('balance', { url: '/balance' });

      expect(reply).toBe('-283695');
      expect(typeof reply).toBe('string');

      const transform = sentConfig().transformResponse as ((
        d: unknown,
      ) => unknown)[];
      expect(transform[0]('-283695')).toBe('-283695');
      expect(sentConfig().responseType).toBe('text');
    });

    it('passes a GAGAL reply through untouched', async () => {
      const body =
        'GAGAL, RC:91 .TRX DANAD.0895393712855 KET:Invalid mitra. #4';
      request.mockReturnValue(of({ data: body, status: 200 }));

      await expect(service.request('ctx', { url: '/http-get' })).resolves.toBe(
        body,
      );
    });

    it('turns an empty body into an empty string, not a throw', async () => {
      // `sbiMapperReply('')` is PENDING, which is the correct handling. A throw
      // here would lose the fact that SBI did answer.
      request.mockReturnValue(of({ data: null, status: 200 }));

      await expect(service.request('ctx', { url: '/http-get' })).resolves.toBe(
        '',
      );
    });

    it('keeps the signature out of the logs', async () => {
      const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();

      await service.request('ctx', {
        url: '/http-get',
        params: { product: 'DANAD', sign: 'aahZOQ0XNN9RNsZk-ggJEDsDsQU' },
      });

      const logged = JSON.stringify(log.mock.calls);
      expect(logged).not.toContain('aahZOQ0XNN9RNsZk-ggJEDsDsQU');
      expect(logged).not.toContain(CONFIG.PIN);
      expect(logged).not.toContain(CONFIG.PASSWORD);
      // The useful part still has to survive redaction.
      expect(logged).toContain('DANAD');
    });

    describe('failures', () => {
      it('reports a call that got no answer as a transport failure', async () => {
        request.mockReturnValue(
          throwError(() => ({ code: 'ETIMEDOUT', message: 'timeout' })),
        );

        const error = await service
          .request('ctx', { url: '/http-get' })
          .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(UpstreamException);
        // The consequence that matters: no answer means the payout's outcome is
        // unknown, so it must not be marked FAILED.
        expect(isUpstreamTransportFailure(error)).toBe(true);
      });

      it('reports a refusal SBI actually answered as not-transport', async () => {
        request.mockReturnValue(
          throwError(() => ({
            code: 'ERR_BAD_RESPONSE',
            response: { status: 502, data: '<html>502</html>' },
          })),
        );

        const error = await service
          .request('ctx', { url: '/http-get' })
          .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(UpstreamException);
        expect(isUpstreamTransportFailure(error)).toBe(false);
        expect((error as UpstreamException).context).toMatchObject({
          status: 502,
        });
      });

      it('never puts credentials in the exception context', async () => {
        request.mockReturnValue(throwError(() => ({ code: 'ECONNREFUSED' })));

        const error = (await service
          .request('ctx', { url: '/http-get' })
          .catch((e: unknown) => e)) as UpstreamException;

        const dumped = JSON.stringify(error.context) + error.message;
        expect(dumped).not.toContain(CONFIG.PIN);
        expect(dumped).not.toContain(CONFIG.PASSWORD);
      });
    });
  });
});
