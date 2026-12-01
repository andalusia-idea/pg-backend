import Decimal from 'decimal.js';
import {
  buildPayinWebhookBody,
  buildPayoutWebhookBody,
  MERCHANT_WEBHOOK_TIMEOUT_MS,
} from './merchant-webhook';
import { TransactionStatusEnum } from './microservice.enum';

/**
 * The merchant-facing notification bodies, built once for `apps/transaction`
 * and the dashboard's notify-merchant (B9).
 *
 * The `before*` functions are the inline construction the two webhook
 * services had until 2026-12-01, copied verbatim. Pinning the builders to them
 * proves moving the construction here changed no byte a merchant receives.
 */
describe('merchant webhook bodies', () => {
  const beforePayin = (
    purchase: {
      systemReference: string;
      merchantReference: string;
      nominal: Decimal;
    },
    netNominal: Decimal,
    paidAt: Date | null,
    status: TransactionStatusEnum,
  ) => ({
    transactionId: purchase.systemReference,
    merchantReference: purchase.merchantReference,
    amount: { value: purchase.nominal.toFixed(2), currency: 'IDR' },
    netAmount: { value: netNominal.toFixed(2), currency: 'IDR' },
    fee: {
      value: purchase.nominal.minus(netNominal).toFixed(2),
      currency: 'IDR',
    },
    status: status,
    paidAt: paidAt ? paidAt.toISOString() : null,
  });

  const beforePayout = (
    disbursement: {
      systemReference: string;
      merchantReference: string;
      nominal: Decimal;
      bankCode: string;
      accountNumber: string;
      accountHolderName: string;
    },
    netNominal: Decimal,
    paidAt: Date | null,
    status: TransactionStatusEnum,
  ) => ({
    transactionId: disbursement.systemReference,
    merchantReference: disbursement.merchantReference,
    amount: { value: disbursement.nominal.toFixed(2), currency: 'IDR' },
    netAmount: { value: netNominal.toFixed(2), currency: 'IDR' },
    fee: {
      value: disbursement.nominal.minus(netNominal).abs().toFixed(2),
      currency: 'IDR',
    },
    status: status,
    beneficiary: {
      bankCode: disbursement.bankCode,
      accountNumber: disbursement.accountNumber,
      accountHolderName: disbursement.accountHolderName,
    },
    paidAt: paidAt ? paidAt.toISOString() : null,
  });

  const PAID_AT = new Date('2026-12-01T03:15:53.120Z');

  it('waits 10 seconds for a merchant endpoint, as both senders always have', () => {
    expect(MERCHANT_WEBHOOK_TIMEOUT_MS).toBe(10_000);
  });

  describe('buildPayinWebhookBody', () => {
    it.each([
      ['a paid purchase with fees', '100000.00', '98250.50', PAID_AT],
      ['a purchase settled with no fee breakdown', '50000', '50000', PAID_AT],
      ['a fee that swallows the whole amount', '1500.00', '0', PAID_AT],
      ['odd precision', '12345.675', '12000.005', null],
    ])('matches the pre-refactor body for %s', (_, nominal, net, paidAt) => {
      const purchase = {
        systemReference: 'PG-20261201-0001',
        merchantReference: 'INV-77',
        nominal: new Decimal(nominal),
      };
      const netNominal = new Decimal(net);

      expect(
        buildPayinWebhookBody({
          ...purchase,
          netNominal,
          status: TransactionStatusEnum.SUCCESS,
          paidAt,
        }),
      ).toEqual(
        beforePayin(
          purchase,
          netNominal,
          paidAt,
          TransactionStatusEnum.SUCCESS,
        ),
      );
    });

    it('reads Prisma-style Decimals and strings alike', () => {
      const prismaLike = (value: string) => ({ toString: () => value });

      const body = buildPayinWebhookBody({
        systemReference: 'PG-1',
        merchantReference: 'INV-1',
        nominal: prismaLike('100000'),
        netNominal: '98000.5',
        status: TransactionStatusEnum.SUCCESS,
        paidAt: PAID_AT,
      });

      expect(body).toEqual({
        transactionId: 'PG-1',
        merchantReference: 'INV-1',
        amount: { value: '100000.00', currency: 'IDR' },
        netAmount: { value: '98000.50', currency: 'IDR' },
        fee: { value: '1999.50', currency: 'IDR' },
        status: 'SUCCESS',
        paidAt: '2026-12-01T03:15:53.120Z',
      });
    });
  });

  describe('buildPayoutWebhookBody', () => {
    it.each([
      ['a completed payout', '50000.00', '52500.00', PAID_AT, 'SUCCESS'],
      ['a failed payout', '75000', '77500', null, 'FAILED'],
      ['net below nominal (abs)', '10000.00', '9000.00', null, 'EXPIRED'],
    ] as const)(
      'matches the pre-refactor body for %s',
      (_, nominal, net, paidAt, status) => {
        const disbursement = {
          systemReference: 'PG-20261201-0002',
          merchantReference: 'PAY-9',
          nominal: new Decimal(nominal),
          bankCode: '014',
          accountNumber: '1234567890',
          accountHolderName: 'PT Contoh',
        };
        const netNominal = new Decimal(net);

        expect(
          buildPayoutWebhookBody({
            ...disbursement,
            netNominal,
            status,
            paidAt,
          }),
        ).toEqual(beforePayout(disbursement, netNominal, paidAt, status));
      },
    );
  });
});
