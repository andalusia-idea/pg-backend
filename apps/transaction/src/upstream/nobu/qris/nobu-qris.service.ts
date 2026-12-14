import { Injectable, Logger } from '@nestjs/common';
import { NobuQrisAuthService } from './nobu-qris.auth.service';
import {
  assertUpstreamSchema,
  METADATA_KEY,
  UpstreamException,
  UpstreamQrisRequestDto,
  UpstreamQrisResponseDto,
  UpstreamQrisStatusRequestDto,
  UpstreamQrisStatusResponseDto,
} from '@app/upstream';
import {
  NobuCreateQrisRequestDto,
  NobuCreateQrisRequestSchema,
  NobuCreateQrisResponseDto,
  NobuQrisStatusRequestDto,
  NobuQrisStatusResponseDto,
  NobuQrisStatusResponseSchema,
} from '../dto';
import { AxiosError, AxiosRequestConfig } from 'axios';
import { ProviderNameEnum, TransactionStatusEnum } from '@app/microservice';
import {
  NOBU_QRIS_ENDPOINT,
  NOBU_SERVICE_CODE,
  NOBU_TRANSACTION_STATUS,
  NobuSignatureService,
} from '../helper';
import Decimal from 'decimal.js';

@Injectable()
export class NobuQrisService {
  private readonly logger = new Logger(NobuQrisService.name);

  constructor(
    private authService: NobuQrisAuthService,
    private signatureService: NobuSignatureService,
  ) {}

  static readonly systemReferenceMaxLength = 25;

  async createQris(params: UpstreamQrisRequestDto) {
    const context = this.createQris.name;

    const body: NobuCreateQrisRequestDto = {
      partnerReferenceNo: params.systemReference,
      amount: {
        value: params.amount.value,
        currency: params.amount.currency,
      },
      merchantId: 'TODO', /// TODO waiting aggrement
      subMerchantId: 'TODO', /// TODO waiting aggrement
      storeId: '',
      terminalId: '',
      validityPeriod: null,
      additionalInfo: {
        validTime: params.expireSeconds.toString(),
        referenceNo: params.merchantReference,
        tip: 'false',
        qrType: '03',
        promoId: null,
      },
    };

    const raw = await this.request(context, {
      method: 'POST',
      url: NOBU_QRIS_ENDPOINT.CREATE_QRIS,
      data: body,
    });
    const parsed = assertUpstreamSchema<NobuCreateQrisResponseDto>(
      ProviderNameEnum.NOBU,
      context,
      NobuCreateQrisRequestSchema,
      raw,
    );

    let status: TransactionStatusEnum = TransactionStatusEnum.PENDING;

    const { httpStatusCode, serviceCode, caseCode } =
      this.signatureService.parseResponseCode(parsed.responseCode);

    if (httpStatusCode === '403' && serviceCode === '47' && caseCode === '15') {
      status = TransactionStatusEnum.EXPIRED;
    } else if (httpStatusCode !== '200' && httpStatusCode !== '202') {
      status = TransactionStatusEnum.FAILED;
    }

    const expiresAt = new Date(
      Date.now() + params.expireSeconds * 1000,
    ).toISOString();

    const res: UpstreamQrisResponseDto = {
      providerReference: parsed.referenceNo,
      qrString: parsed.qrContent,
      nominal: new Decimal(params.amount.value).toFixed(2),
      expiresAt,
      status: status,
      message: parsed.responseMessage,
      metadata: {
        [METADATA_KEY.QRIS_CREATE]: parsed,
      },
    };
    return res;
  }

  async getQrisStatus(
    params: UpstreamQrisStatusRequestDto,
  ): Promise<UpstreamQrisStatusResponseDto> {
    const body: NobuQrisStatusRequestDto = {
      originalPartnerReferenceNo: params.systemReference,
      originalReferenceNo: params.providerReference,
      serviceCode: NOBU_SERVICE_CODE.API_GENERATE_QRIS,
      merchantId: 'TODO', /// TODO waiting aggrement
      subMerchantId: 'TODO', /// TODO waiting aggrement
      externalStoreId: 'TODO', /// TODO waiting aggrement
      additionalInfo: {
        posId: 'TODO', /// TODO waiting aggrement
      },
    };
    const raw = await this.request(this.getQrisStatus.name, {
      method: 'POST',
      url: NOBU_QRIS_ENDPOINT.QUERY_PAYMENT,
      data: body,
    });
    const parsed = assertUpstreamSchema<NobuQrisStatusResponseDto>(
      ProviderNameEnum.NOBU,
      this.getQrisStatus.name,
      NobuQrisStatusResponseSchema,
      raw,
    );

    const { httpStatusCode } = this.signatureService.parseResponseCode(
      parsed.responseCode,
    );
    if (httpStatusCode !== '200' && httpStatusCode !== '202') {
      throw new UpstreamException(
        ProviderNameEnum.NOBU,
        `${this.getQrisStatus.name} rejected: ${parsed.responseMessage}`,
        {
          responseCode: parsed.responseCode,
          responseMessage: parsed.responseMessage,
          status: parsed.transactionStatusDesc,
          transactionId: params.providerReference,
        },
      );
    }

    const res: UpstreamQrisStatusResponseDto = {
      systemReference: parsed.originalPartnerReferenceNo,
      providerReference: parsed.originalReferenceNo,
      status: NOBU_TRANSACTION_STATUS[parsed.latestTransactionStatus],
      nominal: new Decimal(parsed.amount.value).toFixed(2),
      paidAt: parsed.paidTime,
      expiresAt: null,
      metadata: {
        [METADATA_KEY.QRIS_STATUS]: parsed,
      },
    };
    return res;
  }

  private async request(
    context: string,
    config: AxiosRequestConfig,
  ): Promise<unknown> {
    try {
      return await this.authService.authorizedRequest<unknown>(config);
    } catch (error) {
      if (error instanceof UpstreamException) throw error;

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
  }
}
