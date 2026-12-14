import { NobuConfig } from '@app/configuration';
import { Injectable, Logger } from '@nestjs/common';
import {
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  createSign,
  createVerify,
  KeyObject,
  randomBytes,
  timingSafeEqual,
} from 'crypto';
import { readFileSync } from 'fs';
import { DateTime } from 'luxon';
import {
  NOBU_ASYMMETRIC_ALGO,
  NOBU_BODY_HASH_ALGO,
  NOBU_RESPONSE_CODE_PATTERN,
  NOBU_SYMMETRIC_ALGO,
  NOBU_TIMEZONE,
} from './nobu.constant';

@Injectable()
export class NobuSignatureService {
  private readonly logger = new Logger(NobuSignatureService.name);

  private privateKey: KeyObject;
  private publicKey: KeyObject;

  constructor(private readonly nobuConfig: NobuConfig) {
    this.privateKey = createPrivateKey(
      readFileSync(nobuConfig.PRIVATE_KEY_PEM_DIR),
    );
    this.publicKey = createPublicKey(
      readFileSync(nobuConfig.PUBLIC_KEY_PEM_DIR),
    );
  }

  parseResponseCode(responseCode: string) {
    const responseCodeMatch = responseCode.match(NOBU_RESPONSE_CODE_PATTERN);
    if (!responseCodeMatch) {
      throw Error(); /// TODO
    }
    const [, httpStatusCode, serviceCode, caseCode] = responseCodeMatch;
    return { httpStatusCode, serviceCode, caseCode };
  }

  generateExternalId(): string {
    return randomBytes(32).toString('base64url');
  }

  now(): string {
    return DateTime.now()
      .setZone(NOBU_TIMEZONE)
      .toISO({ suppressMilliseconds: true, extendedZone: true })!;
  }

  /// Asymmetric (SHA256WITHRSA) Builder
  buildAsymmetric(dto: { timestamp: string }): string {
    const stringToSign = this.nobuConfig.CLIENT_ID + '|' + dto.timestamp;
    const signature = createSign(NOBU_ASYMMETRIC_ALGO)
      .update(stringToSign, 'utf-8')
      .sign(this.privateKey, 'base64');
    return signature;
  }

  /// Asymmetric (SHA256WITHRSA) Verify
  verifyAsymmetric(dto: {
    signatureExpected: string;
    signatureReceived: string;
  }): boolean {
    return createVerify(NOBU_ASYMMETRIC_ALGO)
      .update(dto.signatureReceived)
      .verify(this.publicKey, dto.signatureExpected, 'base64');
  }

  /// Symmetric with B2B Access Token (HMAC_SHA512) Builder
  buildSymmetric(dto: {
    httpMethod: string;
    pathUrl: string;
    token: string;
    body: unknown;
    timestamp: string;
  }): string {
    const bodyHash = createHash(NOBU_BODY_HASH_ALGO)
      .update(JSON.stringify(dto.body))
      .digest('hex')
      .toLowerCase();
    const stringToSign = [
      dto.httpMethod,
      dto.pathUrl,
      dto.token,
      bodyHash,
      dto.timestamp,
    ].join(':');
    const signature = createHmac(
      NOBU_SYMMETRIC_ALGO,
      this.nobuConfig.CLIENT_SECRET,
    )
      .update(stringToSign)
      .digest('base64');
    return signature;
  }

  verifySymmetric(dto: {
    httpMethod: string;
    pathUrl: string;
    token: string;
    body: unknown;
    timestamp: string;
    signatureReceived: string;
  }): boolean {
    const signatureExpected = this.buildSymmetric(dto);

    const bufferSignatureExpected = Buffer.from(signatureExpected, 'base64');
    const bufferSignatureReceived = Buffer.from(
      dto.signatureReceived,
      'base64',
    );

    if (bufferSignatureExpected.length !== bufferSignatureReceived.length)
      return false;

    return timingSafeEqual(bufferSignatureExpected, bufferSignatureReceived);
  }
}
