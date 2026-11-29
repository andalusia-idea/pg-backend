import { ApiError, ApiErrorCode } from '../../shared/exception';
import { FeeSplit, FeeSplitError, FeeSplitInput, splitFee } from './fee-split';

/**
 * `splitFee`, with its refusals turned into the HTTP error each one is.
 *
 * - An amount the fees do not fit is the caller's to fix: a 422 on `nominal`,
 *   which the frontend shows against the field.
 * - Fee configuration that cannot be split (shares not totalling 100%, an
 *   agent fee with no shareholders) is an admin's to fix: a 422 with
 *   `FEE_NOT_CONFIGURED`, the same code as no configuration at all.
 */
export function splitFeeOrThrow(input: FeeSplitInput): FeeSplit {
  try {
    return splitFee(input);
  } catch (error) {
    if (!(error instanceof FeeSplitError)) throw error;

    if (error.field === 'nominal') {
      throw ApiError.validationFailed({ nominal: error.message });
    }
    throw ApiError.unprocessable(
      `${error.message}. An admin must correct the merchant's fee configuration.`,
      ApiErrorCode.FEE_NOT_CONFIGURED,
    );
  }
}
