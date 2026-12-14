import { EWalletEnum, PaymentMethodNameEnum } from '@app/microservice';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { SbiManualController } from './sbi.manual.controller';

/**
 * The guards, not the pass-through. `opendenom` sends real money, so what is
 * worth testing here is everything that stops a call before it leaves.
 */
describe('SbiManualController', () => {
  let createTransfer: jest.Mock;
  let transactionStatus: jest.Mock;
  let balanceInquiry: jest.Mock;
  let appConfig: { IS_PRODUCTION: boolean };
  let controller: SbiManualController;

  beforeEach(() => {
    createTransfer = jest.fn().mockResolvedValue({ status: 'SUCCESS' });
    transactionStatus = jest.fn().mockResolvedValue({ status: 'PENDING' });
    balanceInquiry = jest
      .fn()
      .mockResolvedValue({ balance: -283695, raw: '-283695' });
    appConfig = { IS_PRODUCTION: false };

    controller = new SbiManualController(
      appConfig as never,
      { createTransfer } as never,
      { transactionStatus, balanceInquiry } as never,
    );
  });

  describe('in production', () => {
    beforeEach(() => {
      appConfig.IS_PRODUCTION = true;
    });

    it('refuses the balance check', async () => {
      await expect(controller.balance()).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(balanceInquiry).not.toHaveBeenCalled();
    });

    it('refuses the status check', async () => {
      await expect(
        controller.transactionStatus('SYS-1', 'DANAD', '0895393712855'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(transactionStatus).not.toHaveBeenCalled();
    });

    it('refuses to send money', async () => {
      await expect(
        controller.openDenom(EWalletEnum.DANA, '0895393712855', '10000'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(createTransfer).not.toHaveBeenCalled();
    });
  });

  describe('balance', () => {
    it('reports a negative balance as readable', async () => {
      await expect(controller.balance()).resolves.toEqual({
        balance: -283695,
        raw: '-283695',
        readable: true,
      });
    });

    /** `balance` is null whenever the reply was not a number, and then the raw
     * reply is the only thing that says why - an `RC:` line, usually. */
    it('hands back the raw reply when it could not be read', async () => {
      balanceInquiry.mockResolvedValue({
        balance: null,
        raw: 'GAGAL, RC:91 .Invalid mitra',
      });

      await expect(controller.balance()).resolves.toEqual({
        balance: null,
        raw: 'GAGAL, RC:91 .Invalid mitra',
        readable: false,
      });
    });
  });

  describe('status', () => {
    it('passes product and dest through as metadata', async () => {
      await controller.transactionStatus('SYS-1', 'DANAD', '0895393712855');

      expect(transactionStatus).toHaveBeenCalledWith({
        systemReference: 'SYS-1',
        providerReference: null,
        metadata: { product: 'DANAD', dest: '0895393712855' },
      });
    });

    it.each([
      ['product', '', '0895393712855'],
      ['dest', 'DANAD', ''],
      ['blank product', '   ', '0895393712855'],
    ])('refuses a missing %s', async (_label, product, dest) => {
      await expect(
        controller.transactionStatus('SYS-1', product, dest),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(transactionStatus).not.toHaveBeenCalled();
    });
  });

  describe('opendenom', () => {
    it('builds the per-wallet payment method from the bank code', async () => {
      await controller.openDenom(EWalletEnum.OVO, '0895393712855', '10000');

      expect(createTransfer).toHaveBeenCalledTimes(1);
      expect(createTransfer.mock.calls[0][0]).toMatchObject({
        providerName: 'SBI',
        paymentMethodName: PaymentMethodNameEnum.TRANSFEREWALLET_OVO,
        bankCode: EWalletEnum.OVO,
        accountNumber: '0895393712855',
        amount: { value: '10000', currency: 'IDR' },
        accountHolderName: null,
      });
    });

    it('honours a refID so a status check has something to ask about', async () => {
      await controller.openDenom(
        EWalletEnum.DANA,
        '0895393712855',
        '10000',
        'UAT-D-99',
      );

      expect(createTransfer.mock.calls[0][0]).toMatchObject({
        systemReference: 'UAT-D-99',
        merchantReference: 'UAT-D-99',
      });
    });

    it('stamps a generated reference so manual traffic is separable', async () => {
      await controller.openDenom(EWalletEnum.DANA, '0895393712855', '10000');

      expect(createTransfer.mock.calls[0][0].systemReference).toMatch(
        /^SBI-MANUAL-\d+$/,
      );
    });

    /**
     * GOPAY is absent from `SBI_PRODUCT_CODE` rather than empty, precisely so it
     * can be refused here instead of going out as `product=` and returning
     * `RC:97` as though SBI were at fault.
     */
    it('refuses GOPAY, which SBI does not carry', async () => {
      await expect(
        controller.openDenom(EWalletEnum.GOPAY, '0895393712855', '10000'),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(createTransfer).not.toHaveBeenCalled();
    });

    it('refuses a bank code that is not a wallet at all', async () => {
      await expect(
        controller.openDenom('014', '1234567890', '10000'),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(createTransfer).not.toHaveBeenCalled();
    });

    it.each(['', '  ', 'abc', '10.000', '1e4', '-10000', '10000.123'])(
      'refuses the amount %p before building a request',
      async (amount) => {
        await expect(
          controller.openDenom(EWalletEnum.DANA, '0895393712855', amount),
        ).rejects.toBeInstanceOf(BadRequestException);

        expect(createTransfer).not.toHaveBeenCalled();
      },
    );

    it('refuses a missing destination', async () => {
      await expect(
        controller.openDenom(EWalletEnum.DANA, '', '10000'),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(createTransfer).not.toHaveBeenCalled();
    });
  });
});
