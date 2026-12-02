import { NobuConfig } from '@app/configuration';
import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';

import {
  NOBU_QRIS_ENDPOINT,
  NOBU_TOKEN_CONTEXT,
  NobuSignatureService,
} from '../helper';
import { TokenRedis, UpstreamToken } from '@app/redis';
import { ProviderNameEnum } from '@app/microservice';
import {
  NobuTokenRequestDto,
  NobuTokenRequestSchema,
  NobuTokenResponseDto,
} from '../dto';
import { firstValueFrom } from 'rxjs';
import { AxiosError, AxiosRequestConfig } from 'axios';
import { assertUpstreamSchema, UpstreamException } from '@app/upstream';

@Injectable()
export class NobuQrisAuthService {
  private readonly logger = new Logger(NobuQrisAuthService.name);

  private cachedToken: UpstreamToken | null = null;
  private inFlight: Promise<string> | null = null;

  constructor(
    private readonly httpService: HttpService,
    private readonly nobuConfig: NobuConfig,
    private readonly tokenRedis: TokenRedis,
    private readonly signatureService: NobuSignatureService,
  ) {}

  async authorizedRequest<T>(config: AxiosRequestConfig): Promise<T> {
    const token = await this.getToken();

    try {
      return await this.send<T>(config, token);
    } catch (error) {
      if (!this.isUnauthorized(error)) throw error;

      this.cachedToken = null;
      const replacement = await this.tokenRedis.refreshIfUnchanged({
        providerName: ProviderNameEnum.NOBU,
        context: NOBU_TOKEN_CONTEXT,
        staleToken: token,
        refresh: () => this.mintToken(),
      });
      this.cachedToken = replacement;

      return this.send<T>(config, replacement.token);
    }
  }

  private async send<T>(config: AxiosRequestConfig, token: string): Promise<T> {
    const now = this.signatureService.now();
    const signature = this.signatureService.buildSymmetric({
      httpMethod: config.method ?? 'POST',
      pathUrl: config.url ?? '',
      token: token,
      body: config.data ?? '',
      timestamp: now,
    });
    const configRequest: AxiosRequestConfig = {
      baseURL: this.nobuConfig.BASE_URL,
      timeout: this.nobuConfig.TIMEOUT_MS,
      ...config,
      headers: {
        'Content-Type': 'application/json',
        'X-EXTERNAL-ID': this.signatureService.generateExternalId(),
        'X-PARTNER-ID': this.nobuConfig.PARTNER_ID,
        'X-SIGNATURE': signature,
        'X-TIMESTAMP': now,
        Authorization: `Bearer ${token}`,
        'X-IP-ADDRESS': this.nobuConfig.IP_ADDRESS,
        // 'X-LATITUDE': '', /// Optional
        // 'X-LONGITUDE': '', /// Optional
        'CHANNEL-ID': '95221',
      },
    };

    this.logger.debug({
      msg: 'Nobu request',
      method: configRequest.method,
      url: configRequest.url,
    });

    const response = await firstValueFrom(
      this.httpService.request<T>(configRequest),
    );
    return response.data;
  }

  private isUnauthorized(error: unknown): boolean {
    if (error instanceof AxiosError) {
      if (error.response && error.response?.status === 401) {
        const responseCode: string = error.response.data.responseCode;
        try {
          const { httpStatusCode, caseCode } =
            this.signatureService.parseResponseCode(responseCode);

          if (httpStatusCode === '401' && caseCode === '01') return true;
        } catch {
          return false;
        }
      }
    }
    return false;
  }

  async getToken(): Promise<string> {
    const nowSeconds = Math.floor(Date.now() / 1_000);

    if (this.cachedToken && nowSeconds < this.cachedToken.expiresAtSeconds) {
      return this.cachedToken.token;
    }

    this.inFlight ??= this.resolveToken().finally(() => {
      this.inFlight = null;
    });

    return this.inFlight;
  }

  private async resolveToken(): Promise<string> {
    // The same key as the 401 path in `authorizedRequest`. This read used to
    // say SBI, so a token refreshed after a 401 went where it was never read.
    const shared = await this.tokenRedis.getOrRefresh({
      providerName: ProviderNameEnum.NOBU,
      context: NOBU_TOKEN_CONTEXT,
      refresh: () => this.mintToken(),
    });
    this.cachedToken = shared;
    return shared.token;
  }

  private async mintToken(): Promise<UpstreamToken> {
    const context = 'TOKEN';
    const body: NobuTokenRequestDto = {
      grantType: 'code',
      additionalInfo: {
        partnerId: this.nobuConfig.PARTNER_ID,
      },
    };
    let raw: unknown;
    try {
      const now = this.signatureService.now();
      const response = await firstValueFrom(
        this.httpService.post<unknown>(NOBU_QRIS_ENDPOINT.TOKEN, body, {
          baseURL: this.nobuConfig.BASE_URL,
          timeout: this.nobuConfig.TIMEOUT_MS,
          headers: {
            'Content-Type': 'application/json',
            'X-TIMESTAMP': now,
            'X-CLIENT-KEY': this.nobuConfig.CLIENT_ID,
            'X-SIGNATURE': this.signatureService.buildAsymmetric({
              timestamp: now,
            }),
            // 'X-DEVICE-ID': '', /// Optional
            'X-IP-ADDRESS': this.nobuConfig.IP_ADDRESS,
            'X-EXTERNAL-ID': this.signatureService.generateExternalId(),
            'CHANNEL-ID': '95221',
          },
        }),
      );
      raw = response.data;
    } catch (error) {
      const axiosError = error as AxiosError;
      const data = axiosError.response?.data as Record<string, unknown>;
      throw new UpstreamException(
        ProviderNameEnum.NOBU,
        `${context} request failed`,
        {
          responseCode: data.responseCode,
          responseMessage: data.responseMessage,
          status: axiosError.response?.status,
          response: axiosError.response?.data,
        },
      );
    }

    const parsed = assertUpstreamSchema<NobuTokenResponseDto>(
      ProviderNameEnum.NOBU,
      context,
      NobuTokenRequestSchema,
      raw,
    );

    if (!parsed.accessToken) {
      throw new UpstreamException(
        ProviderNameEnum.NOBU,
        `token request rejected: ${parsed.responseMessage}`,
        { ...parsed },
      );
    }

    const token: string = parsed.accessToken;
    const expiresAtSeconds = Number(parsed.expiresIn);

    this.logger.log({
      msg: 'Nobu token acquired',
      expiresAt: new Date(expiresAtSeconds * 1000).toISOString(),
    });

    return { token, expiresAtSeconds };
  }
}
