import Decimal from 'decimal.js';
import { FeeTypeEnum } from './microservice.enum';
import { calculatePurchaseFee, purchaseFeeDetailRows } from './purchase-fee';

/**
 * The purchase fee split, shared by `apps/config` (a live QRIS callback) and the
 * dashboard (an admin re-applying a stored callback, B9). The figures below are
 * worked by hand from `apps/config`'s arithmetic as it was before the move.
 */
describe('calculatePurchaseFee', () => {
  const config = {
    merchantId: 27,
    providerName: 'MOTIONPAY',
    nominal: '100000',
    baseFee: { feeProviderFixed: '0', feeProviderPercentage: '0.8' },
    merchantFee: {
      feeInternalFixed: '600',
      feeInternalPercentage: '0.4',
      feeAgentFixed: '100',
      feeAgentPercentage: '0.2',
    },
    shareholders: [
      { agentId: 5, percentagePerAgent: '10' },
      { agentId: 6, percentagePerAgent: '60' },
      { agentId: 7, percentagePerAgent: '30' },
    ],
  };

  it('splits a purchase between the provider, the house, the agents and the merchant', () => {
    expect(calculatePurchaseFee(config)).toEqual({
      providerFee: {
        name: 'MOTIONPAY',
        nominal: '800.00',
        feeFixed: '0.00',
        feePercentage: '0.80',
      },
      internalFee: {
        nominal: '1000.00',
        feeFixed: '600.00',
        feePercentage: '0.40',
      },
      agentFee: {
        nominal: '300.00',
        feeFixed: '100.00',
        feePercentage: '0.20',
        agents: [
          { agentId: 5, nominal: '30.00', feePercentage: '10.00' },
          { agentId: 6, nominal: '180.00', feePercentage: '60.00' },
          { agentId: 7, nominal: '90.00', feePercentage: '30.00' },
        ],
      },
      merchantFee: {
        merchantId: 27,
        nominal: '100000.00',
        netNominal: '97900.00',
        feePercentage: '97.90',
      },
    });
  });

  it('pays no agent when the merchant fee has no agent cut, whatever shareholders exist', () => {
    const fee = calculatePurchaseFee({
      ...config,
      merchantFee: {
        ...config.merchantFee,
        feeAgentFixed: '0',
        feeAgentPercentage: '0',
      },
    });

    expect(fee.agentFee.agents).toEqual([]);
    expect(fee.merchantFee.netNominal).toBe('98200.00');
  });

  it('rounds each figure only in the answer, half up, from unrounded cuts', () => {
    const fee = calculatePurchaseFee({
      ...config,
      nominal: '10001',
      baseFee: { feeProviderFixed: '0', feeProviderPercentage: '0.7' },
      merchantFee: {
        feeInternalFixed: '0',
        feeInternalPercentage: '0.35',
        feeAgentFixed: '0',
        feeAgentPercentage: '0',
      },
    });

    // 70.007 and 35.0035 round to 70.01 and 35.00; the net is
    // 10001 - 70.007 - 35.0035 = 9895.9895, which rounds to 9895.99.
    expect(fee.providerFee.nominal).toBe('70.01');
    expect(fee.internalFee.nominal).toBe('35.00');
    expect(fee.merchantFee.netNominal).toBe('9895.99');
  });

  it('accepts Decimal and Prisma-style values as well as strings', () => {
    const fromDecimals = calculatePurchaseFee({
      ...config,
      nominal: new Decimal('100000'),
      baseFee: {
        feeProviderFixed: { toString: () => '0' },
        feeProviderPercentage: new Decimal('0.8'),
      },
    });

    expect(fromDecimals).toEqual(calculatePurchaseFee(config));
  });
});

describe('purchaseFeeDetailRows', () => {
  it('writes one row per party, agents itemised, with the gross on the MERCHANT row', () => {
    const rows = purchaseFeeDetailRows(
      calculatePurchaseFee({
        merchantId: 27,
        providerName: 'MOTIONPAY',
        nominal: '100000',
        baseFee: { feeProviderFixed: '0', feeProviderPercentage: '0.8' },
        merchantFee: {
          feeInternalFixed: '600',
          feeInternalPercentage: '0.4',
          feeAgentFixed: '100',
          feeAgentPercentage: '0.2',
        },
        shareholders: [{ agentId: 5, percentagePerAgent: '100' }],
      }),
      2,
    );

    expect(
      rows.map((row) => [
        row.type,
        row.agentId ?? null,
        row.nominal.toFixed(2),
        row.createdBy,
      ]),
    ).toEqual([
      [FeeTypeEnum.MERCHANT, null, '100000.00', 2],
      [FeeTypeEnum.PROVIDER, null, '800.00', 2],
      [FeeTypeEnum.INTERNAL, null, '1000.00', 2],
      [FeeTypeEnum.AGENT, 5, '300.00', 2],
    ]);
    expect(rows[0].feePercentage.toFixed(2)).toBe('97.90');
  });
});
