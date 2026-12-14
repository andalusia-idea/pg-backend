import { Static, Type } from '@sinclair/typebox';

/// REQUEST
export const NobuTokenRequestSchema = Type.Object(
  {
    grantType: Type.String({ maxLength: 20 }),
    additionalInfo: Type.Object({
      partnerId: Type.String({ maxLength: 64 }),
    }),
  },
  { additionalProperties: false },
);
export type NobuTokenRequestDto = Static<typeof NobuTokenRequestSchema>;

/// RESPONSE
export const NobuTokenResponseSchema = Type.Object({
  responseCode: Type.String(),
  responseMessage: Type.String(),
  accessToken: Type.String(),
  tokenType: Type.String(),
  expiresIn: Type.String(),
  additionalInfo: Type.Object({}),
});
export type NobuTokenResponseDto = Static<typeof NobuTokenResponseSchema>;
