import { ApiError, ApiErrorCode } from '../../shared/exception';
import type { ResponseException } from '../../shared/exception';

/**
 * The answer to `refresh-status` on purchases and disbursements, until it is
 * built: a 422 `NOT_IMPLEMENTED`, as approval by `API` answers until B31.
 *
 * Kept in the contract rather than removed, because the action is wanted. It
 * is not built yet because it needs two things the dashboard does not have:
 *
 * - **A status inquiry per provider.** It lives in `apps/transaction`'s
 *   adapters, behind the provider credentials, and B10 builds it for payouts.
 *   The webhook services' own re-read was removed in `503a602`, so there is no
 *   existing path to reuse.
 * - **A way to reach it.** The dashboard calls no other service, by its first
 *   ground rule (`dashboard-migration.md` §1), so this needs that rule changed
 *   or a request the transaction app picks up itself.
 */
export function refreshStatusNotBuilt(): ResponseException {
  return ApiError.unprocessable(
    'Refresh status is not available yet: checking a transaction with its provider is still to be built.',
    ApiErrorCode.NOT_IMPLEMENTED,
  );
}
