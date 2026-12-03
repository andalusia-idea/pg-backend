import Decimal from 'decimal.js';
import { buildPayinCaptured } from './balance.payin';

/** `PAYIN_CAPTURED`, shared by `apps/transaction` and the dashboard (B9). */
describe('buildPayinCaptured', () => {
  const fee = {
    merchantFee: { netNominal: '97900.00' },
    internalFee: { nominal: '1000.00' },
    agentFee: {
      agents: [
        { agentId: 5, nominal: '300.00' },
        { agentId: 6, nominal: '0.00' },
      ],
    },
  };

  const legsOf = (movement: ReturnType<typeof buildPayinCaptured>) =>
    movement.legs.map((leg) => [
      leg.holderType,
      leg.holderId,
      leg.bucket,
      leg.direction,
      new Decimal(leg.amount).toFixed(2),
    ]);

  it('credits each holder their share into PENDING, skipping a zero share', () => {
    const movement = buildPayinCaptured({
      purchaseId: 42,
      merchantId: 27,
      grossNominal: '100000',
      fee,
      createdBy: 2,
    });

    expect(movement).toMatchObject({
      reason: 'PAYIN_CAPTURED',
      sourceType: 'PURCHASE',
      sourceId: 42,
      createdBy: 2,
    });
    expect(legsOf(movement)).toEqual([
      ['MERCHANT', 27, 'PENDING', 'CREDIT', '97900.00'],
      ['INTERNAL', 0, 'PENDING', 'CREDIT', '1000.00'],
      ['AGENT', 5, 'PENDING', 'CREDIT', '300.00'],
    ]);
  });

  it('credits the merchant the gross when there is no fee split', () => {
    const movement = buildPayinCaptured({
      purchaseId: 42,
      merchantId: 27,
      grossNominal: '100000',
      fee: null,
      createdBy: 1,
    });

    expect(legsOf(movement)).toEqual([
      ['MERCHANT', 27, 'PENDING', 'CREDIT', '100000.00'],
    ]);
  });

  it('returns no legs when every share is zero, for the caller to decide', () => {
    const movement = buildPayinCaptured({
      purchaseId: 42,
      merchantId: 27,
      grossNominal: '1000',
      fee: {
        merchantFee: { netNominal: '0' },
        internalFee: { nominal: '0' },
        agentFee: { agents: [] },
      },
      createdBy: 1,
    });

    expect(movement.legs).toEqual([]);
  });
});
