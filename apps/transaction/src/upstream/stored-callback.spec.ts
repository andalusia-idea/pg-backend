import { METADATA_KEY } from '@app/upstream';
import { MotionPayBillerCallbackService } from './motionpay/biller/motionpay-biller.callback.service';
import { JatelindoTransferCallbackService } from './jatelindo/transfer/jatelindo-transfer.callback.service';
import { MotionPayQrisCallbackService } from './motionpay/qris/motionpay-qris.callback.service';
import { MotionPayTransferCallbackService } from './motionpay/transfer/motionpay-transfer.callback.service';
import { SbiCallbackService } from './sbi/sbi.callback.service';
import {
  mapStoredPayoutCallback,
  mapStoredPurchaseCallback,
} from './stored-callback';

/**
 * A stored callback mapped again (B9's resend-callback) must come out exactly
 * as the live callback did. Each case maps one payload both ways, through the
 * provider's live translator and through the stored-callback mapping, and
 * expects the same webhook.
 */
describe('stored provider callbacks (B9)', () => {
  const IP = '203.0.113.7';
  const config = { CALLBACK_ALLOWED_IPS: [IP] } as never;

  const qris = {
    transaction_id: 'FM-6b8eb98488dc52e299d53479384',
    external_id: 'SYS-PUR-42',
    amount: 100000,
    qris_type: 'QRIS_DYNAMIC',
    status: 'SUCCESS',
    description: 'Payment Received',
    created_at: '2026-12-01 10:00:00+07:00',
    paid_date: '2026-12-01 10:02:11+07:00',
    rrn: '123456789012',
  };

  const transfer = {
    data: {
      transaction_id: 'MP-TRF-991',
      external_id: 'SYS-PAY-42',
      id: '77',
      fm_user_reference_number: null,
    },
    status: { success: true, code: '0001', message: 'Success' },
  };

  const biller = {
    status: 200,
    message: 'Success',
    description: 'Transaksi berhasil',
    data: {
      external_id: 'SYS-PAY-43-P',
      transaction_id: 'MP-BIL-551',
      product_code: 'DANA10',
      product_name: 'DANA 10.000',
      customer_id: '0895393712855',
      amount: '10000',
      fee: '0',
      penalty: '0',
      total: '10000',
      customer_name: null,
      tarif_daya: null,
      jumlah_kwh: null,
      serial_number: 'SN-1',
    },
  };

  const jatelindo = (responseCode: string) => ({
    DisbursementResponse: [
      {
        transactionType: { name: 'TRANSFER' },
        traceNumber: 'SYS-PAY-44',
        sourceAccount: { fromName: 'PG', fromUsername: 'pg' },
        transactionNumber: 'TX-1',
        destinationAccount: {
          accountName: 'PT Contoh',
          accountNo: '1234567890',
          bankName: 'BCA',
        },
      },
    ],
    traceNumber: 'SYS-PAY-44',
    jpaReferenceNo: 'JPA-991',
    status: {
      responseCode,
      message: responseCode === 'A00' ? 'Success' : 'Failed',
      description: '',
    },
  });

  const sbi = (message: string) => ({
    clientId: 'SYS-PAY-45',
    serverId: 'SBI-778',
    message,
    product: 'DANAD',
    dest: '0895393712855',
    memberID: 'C00000',
    qty: '10000',
  });

  const SBI_SUCCESS =
    'TRX DANAD.0895393712855 SUKSES, HRG:10000 SN: R240814.1900.210036. SALDO:640555995 REFID:SYS-PAY-45.';
  const SBI_REJECTED =
    'GAGAL, RC:14. TRX DANAD.0895393712855 KET:Nomor tujuan salah. SALDO:641093543 REFID:SYS-PAY-45.';

  /** The live translator's webhook, which the stored mapping must equal. */
  const live = (translation: {
    accepted: boolean;
    webhook?: unknown;
  }): unknown => {
    expect(translation.accepted).toBe(true);
    return translation.webhook;
  };

  describe('purchases', () => {
    it('maps a MotionPay QRIS callback as the live callback does', () => {
      const stored = mapStoredPurchaseCallback('MOTIONPAY', qris);

      expect(stored.accepted).toBe(true);
      if (!stored.accepted) return;
      expect(stored.webhook).toEqual(
        live(new MotionPayQrisCallbackService(config).translate(qris, IP)),
      );
      expect(stored.webhook).toMatchObject({
        systemReference: 'SYS-PUR-42',
        providerReference: 'FM-6b8eb98488dc52e299d53479384',
        status: 'SUCCESS',
        // 10:02:11 WIB.
        paidAt: new Date('2026-12-01T03:02:11.000Z'),
      });
    });

    it('maps an expiry as EXPIRED with no payment time', () => {
      const expired = {
        ...qris,
        status: 'FAILED',
        description: 'Order expired',
        expired_date: '2026-12-01 10:15:00+07:00',
        paid_date: undefined,
      };
      const stored = mapStoredPurchaseCallback('MOTIONPAY', expired);

      expect(stored).toMatchObject({
        accepted: true,
        webhook: { status: 'EXPIRED', paidAt: null },
      });
    });

    it('refuses a provider with no payin callback, and a payload not in its shape', () => {
      expect(mapStoredPurchaseCallback('NOBU', qris)).toEqual({
        accepted: false,
        reason: 'NOBU has no payin callback this system reads',
      });
      expect(
        mapStoredPurchaseCallback('MOTIONPAY', { external_id: 'SYS-PUR-42' }),
      ).toEqual({
        accepted: false,
        reason:
          'the stored callback is not in the shape of a MotionPay QRIS callback',
      });
    });
  });

  describe('payouts', () => {
    it('maps a MotionPay Transfer callback on TRANSFERBANK as the live callback does', () => {
      const stored = mapStoredPayoutCallback(
        'MOTIONPAY',
        'TRANSFERBANK',
        transfer,
      );

      expect(stored).toEqual(
        new MotionPayTransferCallbackService(config).translate(transfer, IP),
      );
      expect(stored).toMatchObject({
        accepted: true,
        webhook: {
          systemReference: 'SYS-PAY-42',
          providerReference: 'MP-TRF-991',
          status: 'SUCCESS',
        },
      });
    });

    it('maps a MotionPay Biller callback on an e-wallet as the live callback does, stripping the payment suffix', () => {
      const stored = mapStoredPayoutCallback(
        'MOTIONPAY',
        'TRANSFEREWALLET_DANA',
        biller,
      );

      expect(stored).toEqual(
        new MotionPayBillerCallbackService(config).translate(biller, IP),
      );
      expect(stored).toMatchObject({
        accepted: true,
        webhook: { systemReference: 'SYS-PAY-43', status: 'SUCCESS' },
      });
    });

    it('picks the MotionPay rail by payment method, as the payout was sent', () => {
      expect(
        mapStoredPayoutCallback('MOTIONPAY', 'TRANSFERBANK', biller),
      ).toEqual({
        accepted: false,
        reason:
          'the stored callback is not in the shape of a MotionPay Transfer callback',
      });
      expect(
        mapStoredPayoutCallback('MOTIONPAY', 'TRANSFEREWALLET_DANA', transfer),
      ).toEqual({
        accepted: false,
        reason:
          'the stored callback is not in the shape of a MotionPay Biller callback',
      });
    });

    it('refuses a MotionPay callback missing a reference, as the live callback does', () => {
      const noExternalId = {
        ...transfer,
        data: { ...transfer.data, external_id: undefined },
      };

      expect(
        mapStoredPayoutCallback('MOTIONPAY', 'TRANSFERBANK', noExternalId),
      ).toEqual({ accepted: false, reason: 'no external_id' });
    });

    it.each([
      ['A00', 'SUCCESS'],
      ['T40', 'FAILED'],
      ['E18', 'PENDING'],
    ])(
      'maps a Jatelindo callback (%s) as the live callback does',
      (responseCode, status) => {
        const payload = jatelindo(responseCode);
        const stored = mapStoredPayoutCallback(
          'JATELINDO',
          'TRANSFERBANK',
          payload,
        );

        expect(stored).toEqual(
          new JatelindoTransferCallbackService(config).translate(payload, IP),
        );
        expect(stored).toMatchObject({
          accepted: true,
          webhook: {
            systemReference: 'SYS-PAY-44',
            providerReference: 'JPA-991',
            status,
          },
        });
      },
    );

    it.each([
      [SBI_SUCCESS, 'SUCCESS'],
      [SBI_REJECTED, 'FAILED'],
    ])(
      'maps an SBI callback as the live callback does: %s',
      (message, status) => {
        const payload = sbi(message);
        const stored = mapStoredPayoutCallback(
          'SBI',
          'TRANSFEREWALLET_DANA',
          payload,
        );

        expect(stored).toEqual(
          new SbiCallbackService(config).translate(payload, IP),
        );
        expect(stored).toMatchObject({
          accepted: true,
          webhook: { systemReference: 'SYS-PAY-45', status },
        });
        if (stored.accepted) {
          expect(stored.webhook.metadata[METADATA_KEY.TRANSFER_CALLBACK]).toBe(
            payload,
          );
        }
      },
    );

    it('refuses a provider with no payout callback, and a payload not in its shape', () => {
      expect(mapStoredPayoutCallback('NOBU', 'TRANSFERBANK', transfer)).toEqual(
        {
          accepted: false,
          reason: 'NOBU has no payout callback this system reads',
        },
      );
      expect(
        mapStoredPayoutCallback('JATELINDO', 'TRANSFERBANK', transfer),
      ).toEqual({
        accepted: false,
        reason:
          'the stored callback is not in the shape of a Jatelindo transfer callback',
      });
      expect(
        mapStoredPayoutCallback('SBI', 'TRANSFEREWALLET_DANA', {
          message: 'x',
        }),
      ).toEqual({
        accepted: false,
        reason: 'the stored callback is not in the shape of an SBI callback',
      });
    });
  });
});
