import { TransactionStatusEnum } from '@app/microservice';
import { TokenContext } from '@app/redis';

export const NOBU_TIMEZONE = 'Asia/Jakarta';

export const NOBU_ASYMMETRIC_ALGO = 'RSA-SHA256';

export const NOBU_SYMMETRIC_ALGO = 'SHA512'; // HMAC-SHA512

export const NOBU_BODY_HASH_ALGO = 'SHA256';

export const NOBU_TOKEN_CONTEXT = TokenContext.QRIS;

export const NOBU_RESPONSE_CODE_PATTERN = /^(\d{3})(\d{2})(\d{2})/;

export const NOBU_TRANSACTION_STATUS = {
  '00': TransactionStatusEnum.SUCCESS,
  '01': TransactionStatusEnum.PENDING,
  '04': TransactionStatusEnum.SUCCESS,
  '06': TransactionStatusEnum.FAILED,
} as const satisfies Record<string, TransactionStatusEnum>;

export const NOBU_SERVICE_CODE = {
  API_GENERATE_QRIS: '47',
  API_QUERY_PAYMENT: '51',
  API_NOTIFY_PAYMENT: '52',
} as const;

export const NOBU_QRIS_ENDPOINT = {
  TOKEN: '/v2.0/access-token/b2b/',
  CREATE_QRIS: '/v1.2/qr/qr-mpm-generate/',
  QUERY_PAYMENT: '/v1.2/qr/qr-mpm-query/',
} as const;
