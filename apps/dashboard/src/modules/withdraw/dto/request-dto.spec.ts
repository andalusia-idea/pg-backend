import { ArgumentMetadata } from '@nestjs/common';
import { InvalidRequestException } from '../../../shared/exception/invalid-request.exception';
import { CustomValidationPipe } from '../../../shared/pipe';
import { CreateTopupDto } from '../../topup/dto/create-topup.dto';
import { StatusTopupDto } from '../../topup/dto/status-topup.dto';
import { CreateWithdrawalDto } from './create-withdrawal.dto';
import {
  ApproveWithdrawalDto,
  StatusWithdrawalDto,
} from './status-withdrawal.dto';

/**
 * The top-up and withdrawal request bodies, through the app's real
 * validation pipe - the contract D21 settled.
 */
describe('top-up and withdrawal request bodies', () => {
  const pipe = new CustomValidationPipe();

  const parse = (metatype: ArgumentMetadata['metatype'], body: unknown) =>
    pipe.transform(body, { type: 'body', metatype });

  /** The `fields` map of the 422, or `undefined` when the body passed. */
  const fieldsOf = async (
    metatype: ArgumentMetadata['metatype'],
    body: unknown,
  ) => {
    try {
      await parse(metatype, body);
      return undefined;
    } catch (error) {
      if (!(error instanceof InvalidRequestException)) throw error;
      return error.getResponseDto().error?.fields as Record<string, string>;
    }
  };

  describe('CreateWithdrawalDto', () => {
    it('accepts a bank withdrawal, dropping the userId the frontend sends', async () => {
      const dto = (await parse(CreateWithdrawalDto, {
        userId: 99,
        nominal: '50000.00',
        paymentMethodName: 'TRANSFERBANK',
        bankCode: '014',
        accountNumber: '1234567890',
      })) as CreateWithdrawalDto & { userId?: number };

      expect(dto).toBeInstanceOf(CreateWithdrawalDto);
      expect(dto.userId).toBeUndefined();
    });

    it('accepts a USDT withdrawal with no destination', async () => {
      expect(
        await fieldsOf(CreateWithdrawalDto, {
          nominal: '20000',
          paymentMethodName: 'USDT',
        }),
      ).toBeUndefined();
    });

    it('requires a bank code and an 8-17 digit account for a bank withdrawal', async () => {
      const fields = await fieldsOf(CreateWithdrawalDto, {
        nominal: '50000',
        paymentMethodName: 'TRANSFERBANK',
        accountNumber: '12-34',
      });

      expect(Object.keys(fields ?? {}).sort()).toEqual([
        'accountNumber',
        'bankCode',
      ]);
    });

    it("refuses the frontend's pre-D21 body, naming the fields to change", async () => {
      const fields = await fieldsOf(CreateWithdrawalDto, {
        userId: 27,
        nominal: 50000,
        withdrawMethod: 'BANK',
        bankName: 'BANK CENTRAL ASIA',
        accountNumber: '1234567890',
      });

      // A number for money, and no paymentMethodName. `bankCode` is only
      // checked once paymentMethodName says TRANSFERBANK, so it is reported
      // on the next attempt, not this one.
      expect(Object.keys(fields ?? {}).sort()).toEqual([
        'nominal',
        'paymentMethodName',
      ]);
    });
  });

  describe('status bodies', () => {
    it('reads the withdrawal id the frontend sends as a string', async () => {
      const dto = (await parse(ApproveWithdrawalDto, {
        withdrawalId: '42',
        approvalMethod: 'MANUAL',
      })) as ApproveWithdrawalDto;

      expect(dto.withdrawalId).toBe(42);
    });

    it('requires an approval method on approve, but not on reject', async () => {
      expect(
        Object.keys(
          (await fieldsOf(ApproveWithdrawalDto, { withdrawalId: 42 })) ?? {},
        ),
      ).toEqual(['approvalMethod']);
      expect(
        await fieldsOf(StatusWithdrawalDto, { withdrawalId: 42 }),
      ).toBeUndefined();
    });

    it('refuses an id that is not a positive integer', async () => {
      expect(await fieldsOf(StatusTopupDto, { topupId: 'abc' })).toHaveProperty(
        'topupId',
      );
      expect(await fieldsOf(StatusTopupDto, { topupId: 0 })).toHaveProperty(
        'topupId',
      );
    });
  });

  describe('CreateTopupDto', () => {
    it('takes nominal as a decimal string, and receiptImage as optional', async () => {
      expect(
        await fieldsOf(CreateTopupDto, { userId: 27, nominal: '100000' }),
      ).toBeUndefined();
      expect(
        await fieldsOf(CreateTopupDto, { nominal: 100000 }),
      ).toHaveProperty('nominal');
    });
  });
});
