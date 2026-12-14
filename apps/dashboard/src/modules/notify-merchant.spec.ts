import { ArgumentMetadata } from '@nestjs/common';
import { InvalidRequestException } from '../shared/exception/invalid-request.exception';
import { ResponseException } from '../shared/exception/response.exception';
import { CustomValidationPipe } from '../shared/pipe';
import { DisbursementController } from './disbursement/disbursement.controller';
import { DisbursementService } from './disbursement/disbursement.service';
import { DisbursementCallbackActionDto } from './disbursement/dto/disbursement-callback-action.dto';
import { PurchaseCallbackActionDto } from './purchase/dto/purchase-callback-action.dto';
import { PurchaseController } from './purchase/purchase.controller';
import { PurchaseService } from './purchase/purchase.service';
import { MerchantNotification } from './transaction-shared';

/**
 * See topup.service.spec.ts: the generated client cannot load in a spec. The
 * enums the controllers' DTOs read at load time are spelled out.
 */
jest.mock(
  '@dashboard/prisma',
  () => ({
    PrismaClient: class {},
    Prisma: {},
    TransactionStatusEnum: {
      PENDING: 'PENDING',
      SUCCESS: 'SUCCESS',
      FAILED: 'FAILED',
      EXPIRED: 'EXPIRED',
      CANCELLED: 'CANCELLED',
    },
    TransactionTypeEnumConfig: {
      WITHDRAW: 'WITHDRAW',
      TOPUP: 'TOPUP',
      DISBURSEMENT: 'DISBURSEMENT',
      PURCHASE: 'PURCHASE',
    },
    FeeTypeEnum: {
      AGENT: 'AGENT',
      INTERNAL: 'INTERNAL',
      PROVIDER: 'PROVIDER',
      MERCHANT: 'MERCHANT',
    },
  }),
  { virtual: true },
);

/** A Prisma Decimal as far as the builders are concerned. */
const money = (value: string) => ({ toString: () => value });

/**
 * B9's admin actions on purchases and disbursements: notify-merchant re-sends
 * the notification the callback sent, refresh-status refuses until B10.
 */
describe('notify-merchant and refresh-status (B9)', () => {
  const PAID_AT = new Date('2026-12-01T03:15:00.000Z');

  /** The status, code and message an `ApiError` carries. */
  const failureOf = async (promise: Promise<unknown>) => {
    const error: unknown = await promise.then(
      () => undefined,
      (e: unknown) => e,
    );
    if (
      error instanceof ResponseException ||
      error instanceof InvalidRequestException
    ) {
      const dto = error.getResponseDto();
      return {
        statusCode: dto.statusCode,
        code: dto.error?.code,
        message: dto.message,
      };
    }
    throw new Error(`expected an ApiError, got ${String(error)}`);
  };

  let send: jest.Mock<Promise<void>, [MerchantNotification]>;
  const sent = () => send.mock.calls.map(([notification]) => notification);

  beforeEach(() => {
    send = jest.fn().mockResolvedValue(undefined);
  });

  describe('PurchaseService.notifyMerchant', () => {
    const purchaseRow = (status: string) => ({
      id: 42,
      merchantId: 27,
      systemReference: 'PG-42',
      merchantReference: 'INV-42',
      status,
      nominal: money('100000.00'),
      netNominal: money('98250.50'),
      paidAt: status === 'SUCCESS' ? PAID_AT : null,
    });

    const serviceWith = (row: unknown, feeRows = 3) => {
      const master = {
        purchaseTransaction: { findFirst: jest.fn().mockResolvedValue(row) },
        purchaseFeeDetail: { count: jest.fn().mockResolvedValue(feeRows) },
      };
      const service = new PurchaseService(
        {} as never,
        master as never,
        {
          send,
        } as never,
        {} as never,
      );
      return { service, master };
    };

    it('re-sends a paid purchase as the callback did, to the payin URL', async () => {
      const { service, master } = serviceWith(purchaseRow('SUCCESS'));

      await service.notifyMerchant({ purchaseId: 42 });

      expect(master.purchaseTransaction.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 42, deletedAt: null } }),
      );
      expect(sent()).toEqual([
        {
          kind: 'payin',
          transactionType: 'PURCHASE',
          transactionId: 42,
          merchantId: 27,
          status: 'SUCCESS',
          body: {
            transactionId: 'PG-42',
            merchantReference: 'INV-42',
            amount: { value: '100000.00', currency: 'IDR' },
            netAmount: { value: '98250.50', currency: 'IDR' },
            fee: { value: '1749.50', currency: 'IDR' },
            status: 'SUCCESS',
            paidAt: '2026-12-01T03:15:00.000Z',
          },
        },
      ]);
    });

    it('reports the gross when the purchase settled with no fee breakdown, as the callback did', async () => {
      const { service } = serviceWith(purchaseRow('SUCCESS'), 0);

      await service.notifyMerchant({ purchaseId: 42 });

      expect(sent()[0].body).toMatchObject({
        netAmount: { value: '100000.00' },
        fee: { value: '0.00' },
      });
    });

    it.each(['PENDING', 'EXPIRED', 'FAILED', 'CANCELLED'])(
      'refuses a %s purchase with a 409, sending nothing',
      async (status) => {
        const { service } = serviceWith(purchaseRow(status));

        expect(
          await failureOf(service.notifyMerchant({ purchaseId: 42 })),
        ).toEqual({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Purchase 42 is ${status}; a merchant is only notified of a paid purchase`,
        });
        expect(send).not.toHaveBeenCalled();
      },
    );

    it('answers 404 for an unknown purchase', async () => {
      const { service } = serviceWith(null);

      expect(
        await failureOf(service.notifyMerchant({ purchaseId: 99 })),
      ).toMatchObject({ statusCode: 404, message: 'Purchase 99 not found' });
    });
  });

  describe('DisbursementService.notifyMerchant', () => {
    const disbursementRow = (status: string) => ({
      id: 7,
      merchantId: 27,
      systemReference: 'PG-7',
      merchantReference: 'PAY-7',
      status,
      nominal: money('50000.00'),
      netNominal: money('52500.00'),
      bankCode: '014',
      accountNumber: '1234567890',
      accountHolderName: 'PT Contoh',
      paidAt: status === 'SUCCESS' ? PAID_AT : null,
    });

    const serviceWith = (row: unknown) => {
      const master = {
        disbursementTransaction: {
          findFirst: jest.fn().mockResolvedValue(row),
        },
      };
      return new DisbursementService(
        {} as never,
        master as never,
        {
          send,
        } as never,
        {} as never,
      );
    };

    it.each(['SUCCESS', 'FAILED', 'EXPIRED', 'CANCELLED'])(
      're-sends a %s payout to the payout URL',
      async (status) => {
        await serviceWith(disbursementRow(status)).notifyMerchant({
          disbursementId: 7,
        });

        expect(sent()).toEqual([
          {
            kind: 'payout',
            transactionType: 'DISBURSEMENT',
            transactionId: 7,
            merchantId: 27,
            status,
            body: {
              transactionId: 'PG-7',
              merchantReference: 'PAY-7',
              amount: { value: '50000.00', currency: 'IDR' },
              netAmount: { value: '52500.00', currency: 'IDR' },
              fee: { value: '2500.00', currency: 'IDR' },
              status,
              beneficiary: {
                bankCode: '014',
                accountNumber: '1234567890',
                accountHolderName: 'PT Contoh',
              },
              paidAt: status === 'SUCCESS' ? '2026-12-01T03:15:00.000Z' : null,
            },
          },
        ]);
      },
    );

    it('refuses a PENDING payout with a 409, sending nothing', async () => {
      expect(
        await failureOf(
          serviceWith(disbursementRow('PENDING')).notifyMerchant({
            disbursementId: 7,
          }),
        ),
      ).toEqual({
        statusCode: 409,
        code: 'CONFLICT',
        message:
          'Disbursement 7 is still PENDING; the merchant is notified once it is final',
      });
      expect(send).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown disbursement', async () => {
      expect(
        await failureOf(
          serviceWith(null).notifyMerchant({ disbursementId: 8 }),
        ),
      ).toMatchObject({ statusCode: 404, message: 'Disbursement 8 not found' });
    });
  });

  describe('refresh-status', () => {
    it.each([
      [
        'purchase',
        () =>
          new PurchaseController({} as never, {} as never).refreshStatus({
            purchaseId: 1,
          }),
      ],
      [
        'disbursement',
        () =>
          new DisbursementController({} as never, {} as never).refreshStatus({
            disbursementId: 1,
          }),
      ],
    ])('answers 422 NOT_IMPLEMENTED on a %s', async (_, call) => {
      expect(
        await failureOf(
          new Promise((resolve) => {
            resolve(call());
          }),
        ),
      ).toEqual({
        statusCode: 422,
        code: 'NOT_IMPLEMENTED',
        message:
          'Refresh status is not available yet: checking a transaction with its provider is still to be built.',
      });
    });
  });

  describe('request bodies, through the app validation pipe', () => {
    const pipe = new CustomValidationPipe();

    const parse = async (
      metatype: ArgumentMetadata['metatype'],
      body: unknown,
    ) => {
      try {
        return {
          dto: (await pipe.transform(body, {
            type: 'body',
            metatype,
          })) as Record<string, unknown>,
        };
      } catch (error) {
        if (!(error instanceof InvalidRequestException)) throw error;
        return {
          fields: error.getResponseDto().error?.fields as Record<
            string,
            string
          >,
        };
      }
    };

    it('takes the numeric id as the frontend sends it, a string, or as a number', async () => {
      expect(
        (await parse(PurchaseCallbackActionDto, { purchaseId: '42' })).dto,
      ).toEqual({ purchaseId: 42 });
      expect(
        (await parse(DisbursementCallbackActionDto, { disbursementId: 7 })).dto,
      ).toEqual({ disbursementId: 7 });
    });

    it.each([['abc'], ['0'], ['1.5'], [undefined]])(
      'refuses %p as an id',
      async (purchaseId) => {
        expect(
          (await parse(PurchaseCallbackActionDto, { purchaseId })).fields,
        ).toHaveProperty('purchaseId');
      },
    );
  });
});
