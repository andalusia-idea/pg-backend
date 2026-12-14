import {
  buildPayinWebhookBody,
  buildPayoutWebhookBody,
  TransactionStatusEnum,
} from '@app/microservice';
import { Value } from '@sinclair/typebox/value';
import { WebhookPayoutSchema } from './disbursement/disbursement.dto';
import { WebhookPayinSchema } from './purchase/purchase.dto';

/**
 * The shared builders against the schemas this app documents for merchants.
 * The dashboard's notify-merchant (B9) sends the same bodies, so a builder
 * drifting from `WebhookPayinSchema` or `WebhookPayoutSchema` fails here.
 */
describe('merchant webhook bodies against the documented schemas', () => {
  it('a payin body is a WebhookPayinSchema', () => {
    const body = buildPayinWebhookBody({
      systemReference: 'PG-1',
      merchantReference: 'INV-1',
      nominal: '100000.00',
      netNominal: '98000.00',
      status: TransactionStatusEnum.SUCCESS,
      paidAt: new Date('2026-12-01T03:00:00Z'),
    });

    expect(Value.Check(WebhookPayinSchema, body)).toBe(true);
  });

  it('a payout body is a WebhookPayoutSchema, with or without paidAt', () => {
    for (const [status, paidAt] of [
      [TransactionStatusEnum.SUCCESS, new Date('2026-12-01T03:00:00Z')],
      [TransactionStatusEnum.FAILED, null],
    ] as const) {
      const body = buildPayoutWebhookBody({
        systemReference: 'PG-2',
        merchantReference: 'PAY-2',
        nominal: '50000.00',
        netNominal: '52500.00',
        status,
        bankCode: '014',
        accountNumber: '1234567890',
        accountHolderName: 'PT Contoh',
        paidAt,
      });

      expect(Value.Check(WebhookPayoutSchema, body)).toBe(true);
    }
  });
});
