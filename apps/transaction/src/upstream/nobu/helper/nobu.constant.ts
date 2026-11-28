import { TokenContext } from '@app/redis';

export const NOBU_TIMEZONE = 'Asia/Jakarta';

export const NOBU_ASYMMETRIC_ALGO = 'RSA-SHA256';

export const NOBU_SYMMETRIC_ALGO = 'SHA512'; // HMAC-SHA512

export const NOBU_BODY_HASH_ALGO = 'SHA256';

export const NOBU_TOKEN_CONTEXT = TokenContext.QRIS;

export const NOBU_RESPONSE_CODE_PATTERN = /^(\d{3})(\d{2})(\d{2})/;

export const NOBU_QRIS_ENDPOINT = {
  TOKEN: '/v2.0/access-token/b2b/ ',
} as const;
