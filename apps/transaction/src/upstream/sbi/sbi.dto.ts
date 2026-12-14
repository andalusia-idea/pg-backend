import { Static, Type } from '@sinclair/typebox';

/// Dompet Digital Open Denom
export const SbiDenomBebasRequestSchema = Type.Object({
  product: Type.String(),
  dest: Type.String(),
  refID: Type.String(),
  memberID: Type.String(),
  qty: Type.String(),
  sign: Type.String(),
});
export type SbiDenomBebasRequestDto = Static<typeof SbiDenomBebasRequestSchema>;

/// Check Status / Transaction Status
export const SbiCheckStatusRequestSchema = Type.Object({
  product: Type.String(),
  dest: Type.String(),
  refID: Type.String(),
  memberID: Type.String(),
  sign: Type.String(),
});
export type SbiCheckStatusRequestDto = Static<
  typeof SbiCheckStatusRequestSchema
>;

/**
 * SBI's callback, which is a **GET query string**, not a JSON body.
 *
 * Shape from their Postman collection, `HTTP-GET SIGN / CALLBACK`:
 *
 *     ?product=&dest=&memberID=&qty=1&clientId=&serverId=&message=
 *
 * Two things to know before reading the fields.
 *
 * **There is no status field.** The outcome exists only as prose inside
 * `message`, so `sbiMapperReply` is the only thing that can decide it. The JSON
 * callback under their `API SIGN` folder does carry `status` and
 * `status_label` - but that is the other integration mode, and we are on
 * HTTP-GET.
 *
 * **Only `clientId` is required.** Everything else is optional on purpose: this
 * arrives from a third party over a query string, and a callback dropped for a
 * missing informational field is a merchant's reservation left held. Without
 * `clientId` there is no transaction to match, so that one is fatal; a missing
 * `message` simply reads as unresolved, which is the safe answer.
 */
export const SbiCallbackSchema = Type.Object({
  /** Our `refID` - the `systemReference` we sent. Their name for it, not ours. */
  clientId: Type.String({ minLength: 1 }),
  /** SBI's own transaction id. */
  serverId: Type.Optional(Type.String()),
  /** The reply sentence. The only place the outcome appears. */
  message: Type.Optional(Type.String()),
  /** Echoes of what we sent, useful as corroboration and as evidence. */
  product: Type.Optional(Type.String()),
  dest: Type.Optional(Type.String()),
  memberID: Type.Optional(Type.String()),
  /** Rupiah on an open-denom product, a count on a fixed-denom one. */
  qty: Type.Optional(Type.String()),
});
export type SbiCallbackDto = Static<typeof SbiCallbackSchema>;
