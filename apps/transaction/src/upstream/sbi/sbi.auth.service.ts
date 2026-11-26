import { SbiConfig } from '@app/configuration';
import { HttpMethodEnum, ProviderNameEnum } from '@app/microservice';
import { UpstreamException } from '@app/upstream';
import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { AxiosError, AxiosRequestConfig } from 'axios';
import { createHash } from 'crypto';
import { firstValueFrom } from 'rxjs';

/** The literal prefix SBI's formula starts with. Their product, their spelling. */
const SIGNATURE_PREFIX = 'R-ONE';

/**
 * Credentials and transport for SBI.
 *
 * **There is no session to manage**, unlike Jatelindo and MotionPay: SBI has no
 * login, no token and no expiry. Every request carries its own signature, so
 * this service is a signer and an HTTP client and nothing else. It is still
 * called `auth` to match the other two providers' layout.
 */
@Injectable()
export class SbiAuthService {
  private readonly logger = new Logger(SbiAuthService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly sbiConfig: SbiConfig,
  ) {}

  getMemberID(): string {
    return this.sbiConfig.MEMBER_ID;
  }

  /**
   * The signature, per DOKUMEN TEKNIS SMARTBILLER v2 p. 4.
   *
   *     base64url(sha1('R-ONE|memberId|product|dest|refID|pin|password'))
   *
   * url-safe and unpadded - 20 raw bytes become 27 characters, which is what
   * their samples are. `digest('base64url')` would do the same thing in one
   * call; the explicit replaces are kept because they are what the document
   * literally says, and this is the one function nobody can debug from a log.
   *
   * **The amount is not in here.** On a fixed-denom product that is harmless,
   * but open-denom wallet payouts carry the rupiah amount in `qty` (see
   * `SBI_PRODUCT_CODE`), so the single field that decides how much money moves
   * is outside the signature. HTTPS covers the wire; nothing covers replay with
   * a different `qty`. Worth raising with them.
   *
   * Never log `canonical`, and never put it in an exception context - it
   * contains the PIN and the password in clear.
   */
  buildSignature(dto: {
    product: string;
    dest: string;
    refID: string;
  }): string {
    const canonical = [
      SIGNATURE_PREFIX,
      this.sbiConfig.MEMBER_ID,
      dto.product,
      dto.dest,
      dto.refID,
      this.sbiConfig.PIN,
      this.sbiConfig.PASSWORD,
    ].join('|');

    return createHash('sha1')
      .update(canonical, 'utf8')
      .digest('base64')
      .replace(/=+$/, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  }

  /**
   * The signature for the balance endpoint, which takes no product, destination
   * or reference.
   *
   * **Unverified.** SBI publishes exactly one formula and it has slots for all
   * three, so this fills them with empty strings and signs
   * `R-ONE|memberId||||pin|password`. Their own Postman collection is no help:
   * every request in it carries the same placeholder `sign`, so the balance
   * entry proves nothing about the real shape.
   *
   * Isolated in its own method rather than folded into `buildSignature` so that
   * when they answer, the fix is one place and the transaction path cannot be
   * disturbed by it. If balance comes back `RC:93 Invalid signature`, this
   * assumption is why.
   */
  buildBalanceSignature(): string {
    return this.buildSignature({ product: '', dest: '', refID: '' });
  }

  /**
   * Call SBI and hand back the reply **as text**.
   *
   * Three things here are not boilerplate.
   *
   * **1. The response is never parsed.** SBI answers `200 text/plain`, and
   * axios' default `transformResponse` runs `JSON.parse` on whatever it gets and
   * keeps the result when it succeeds. `GAGAL, RC:91 ...` throws and survives as
   * a string by luck - but the balance endpoint replies with a bare `-283695`,
   * which parses cleanly into a **number**, and any future all-numeric reply
   * would do the same. The identity transform below is what keeps the contract
   * honest: this method returns a string, always, and `sbiMapperReply` is the
   * only thing allowed to interpret it.
   *
   * **2. A refusal is not an HTTP error.** `RC:91`, `RC:96`, `RC:93` all arrive
   * with status 200. So a throw out of here is almost always a genuine transport
   * failure, which is the opposite of Jatelindo - where the envelope carries the
   * refusal and a 200 can still mean no. The practical effect is that nearly
   * every exception from this method should leave a payout's outcome *unknown*,
   * and `isUpstreamTransportFailure` gets that right only because `status` is
   * absent when there was no answer. Do not add a placeholder status.
   *
   * **3. The base URL is not validated here.** `SbiConfig.BASE_URL` uses
   * `getOrThrow`, which accepts an empty string - and `.env.example` ships
   * `SBI_BASE_URL=""`. A blank value therefore reaches axios, fails inside the
   * try, and is wrapped below as a transport failure: `status` absent,
   * `outcomeUnknown` true, payout held PENDING for ever on account of a missing
   * environment variable. Validating it belongs in `SbiConfig`, where it fails
   * once at startup rather than silently per payout.
   */
  async request(context: string, config: AxiosRequestConfig): Promise<string> {
    const baseURL = this.sbiConfig.BASE_URL.trim();

    const configRequest: AxiosRequestConfig = {
      method: HttpMethodEnum.GET,
      timeout: this.sbiConfig.TIMEOUT_MS,
      ...config,
      baseURL,
      headers: { ...config.headers },
      responseType: 'text',
      transformResponse: [(data: unknown) => data],
    };

    this.logger.log({
      msg: 'Sbi request',
      context,
      method: configRequest.method,
      url: configRequest.url,
      // Redacted rather than omitted: which product and destination went out is
      // the first thing anyone asks when a payout is disputed, and the
      // signature is reproducible from the row, so printing it buys nothing and
      // puts a credential-derived value in the log pipeline.
      params: this.redact(configRequest.params),
    });

    try {
      const response = await firstValueFrom(
        this.httpService.request<unknown>(configRequest),
      );

      // Empty rather than a throw: a body we could not read is a reply, and
      // `sbiMapperReply` already treats it as unresolved. Throwing would turn it
      // into a transport failure and lose the HTTP status that proves SBI did
      // answer.
      //
      // The non-string branch should be unreachable given the identity transform
      // above, which is exactly why it is handled rather than cast: `String()`
      // on an object yields `[object Object]`, a plausible-looking reply that
      // matches no keyword and no code, and the evidence would be gone. Encoding
      // it keeps the evidence and still lands on PENDING.
      const body: unknown = response.data;
      const text =
        typeof body === 'string'
          ? body
          : body === null || body === undefined
            ? ''
            : JSON.stringify(body);

      if (typeof body !== 'string' && body !== null && body !== undefined) {
        this.logger.warn({
          msg: 'Sbi replied with a non-text body; the transform did not hold',
          context,
          type: typeof body,
        });
      }

      this.logger.log({
        msg: 'Sbi reply',
        context,
        status: response.status,
        reply: text,
      });

      return text;
    } catch (error) {
      if (error instanceof UpstreamException) throw error;

      const axiosError = error as AxiosError;

      this.logger.error({
        msg: 'Sbi request failed',
        context,
        status: axiosError.response?.status,
        code: axiosError.code,
      });

      throw new UpstreamException(ProviderNameEnum.SBI, `${context} failed`, {
        // Present only when SBI actually answered. Its absence is the signal
        // that the outcome is unknown - see the note above.
        status: axiosError.response?.status,
        response: axiosError.response?.data,
        code: axiosError.code,
      });
    }
  }

  /** Keep `sign` out of the logs; everything else in the query is safe. */
  private redact(params: unknown): unknown {
    if (!params || typeof params !== 'object') return params;

    const copy = { ...(params as Record<string, unknown>) };
    for (const key of ['sign', 'pin', 'password']) {
      if (key in copy) copy[key] = '[redacted]';
    }
    return copy;
  }
}
