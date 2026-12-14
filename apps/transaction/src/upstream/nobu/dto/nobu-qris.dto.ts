import { Static, Type } from '@sinclair/typebox';

const MoneyType = Type.String({
  pattern: '^\\d+(\\.\\d{1,2})?$',
  minLength: 1,
  maxLength: 18,
});

const AmountType = Type.Object({
  value: MoneyType,
  currency: Type.Enum({ IDR: 'IDR' }),
});

/// CREATE_QRIS REQUEST
export const NobuCreateQrisRequestSchema = Type.Object(
  {
    partnerReferenceNo: Type.String({ maxLength: 25 }),
    amount: AmountType,
    merchantId: Type.String({ maxLength: 64 }),
    subMerchantId: Type.Union([Type.Null(), Type.String({ maxLength: 32 })]),
    storeId: Type.String({ maxLength: 64 }),
    terminalId: Type.String({ maxLength: 25 }),
    validityPeriod: Type.Union([Type.Null(), Type.Number({ maximum: 7 })]),
    additionalInfo: Type.Object({
      validTime: Type.String({ maxLength: 7 }),
      referenceNo: Type.Union([Type.Null(), Type.String({ maxLength: 64 })]),
      tip: Type.String({ maxLength: 10 }),
      qrType: Type.String({ maxLength: 2 }),
      promoId: Type.Union([Type.Null(), Type.String({ maxLength: 25 })]),
    }),
  },
  { additionalProperties: false },
);
export type NobuCreateQrisRequestDto = Static<
  typeof NobuCreateQrisRequestSchema
>;

/// CREATE_QRIS RESPONSE
export const NobuCreateQrisResponseSchema = Type.Object({
  responseCode: Type.String(),
  responseMessage: Type.String(),
  referenceNo: Type.String(),
  partnerReferenceNo: Type.String(),
  qrContent: Type.String(),
  qrUrl: Type.Union([Type.Null(), Type.String()]),
  qrImage: Type.Union([Type.Null(), Type.String()]),
  redirectUrl: Type.Union([Type.Null(), Type.String()]),
  merchantName: Type.String(),
  storeId: Type.String(),
  terminalId: Type.String(),
  additionalInfo: Type.Object({
    tip: Type.String(),
  }),
});
export type NobuCreateQrisResponseDto = Static<
  typeof NobuCreateQrisResponseSchema
>;

/// QUERY_PAYMENT REQUEST
export const NobuQrisStatusRequestSchema = Type.Object(
  {
    originalPartnerReferenceNo: Type.String({ maxLength: 25 }),
    originalReferenceNo: Type.String({ maxLength: 64 }),
    serviceCode: Type.String({ maxLength: 2 }),
    merchantId: Type.String({ maxLength: 64 }),
    subMerchantId: Type.Union([Type.Null(), Type.String({ maxLength: 32 })]),
    externalStoreId: Type.String({ maxLength: 64 }),
    additionalInfo: Type.Object({
      posId: Type.String({ maxLength: 25 }), /// terminalId
    }),
  },
  {
    additionalProperties: false,
  },
);
export type NobuQrisStatusRequestDto = Static<
  typeof NobuQrisStatusRequestSchema
>;

/// QUERY_PAYMENT RESPONSE
export const NobuQrisStatusResponseSchema = Type.Object({
  responseCode: Type.String(),
  responseMessage: Type.String(),
  originalReferenceNo: Type.String(),
  originalPartnerReferenceNo: Type.String(),
  latestTransactionStatus: Type.String(),
  transactionStatusDesc: Type.Union([Type.Null(), Type.String()]),
  paidTime: Type.String(),
  amount: AmountType,
  additionalInfo: Type.Object({
    issuerId: Type.Union([Type.Null(), Type.String()]),
    posId: Type.Union([Type.Null(), Type.String()]), /// terminalId
    retrievalReferenceNo: Type.String(),
    payerName: Type.Union([Type.Null(), Type.String()]),
    payerPhoneNumber: Type.Union([Type.Null(), Type.String()]),
    nettAmount: Type.Union([Type.Null(), Type.String()]),
    totalRefund: Type.String(),
    paymentReferenceNo: Type.String(),
  }),
});
export type NobuQrisStatusResponseDto = Static<
  typeof NobuQrisStatusResponseSchema
>;
