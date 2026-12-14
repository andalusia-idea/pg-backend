import { BalanceModule as BalanceLedgerModule } from '@app/balance';
import {
  PRISMA_MASTER_PROVIDER_KEY,
  PRISMA_SLAVE_PROVIDER_KEY,
} from '@app/prisma';
import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CallerScopeService } from '../auth/scope';
import { BalanceAdjustmentService } from './balance/balance-adjustment.service';
import { BalanceController } from './balance/balance.controller';
import { BalanceModule } from './balance/balance.module';
import { DisbursementController } from './disbursement/disbursement.controller';
import { DisbursementModule } from './disbursement/disbursement.module';
import { DisbursementService } from './disbursement/disbursement.service';
import { PurchaseController } from './purchase/purchase.controller';
import { PurchaseModule } from './purchase/purchase.module';
import { PurchaseService } from './purchase/purchase.service';
import { TopupController } from './topup/topup.controller';
import { TopupModule } from './topup/topup.module';
import { TopupService } from './topup/topup.service';
import { WithdrawController } from './withdraw/withdraw.controller';
import { WithdrawModule } from './withdraw/withdraw.module';
import { WithdrawService } from './withdraw/withdraw.service';

/** See topup.service.spec.ts: the generated client cannot load in a spec. */
jest.mock(
  '@dashboard/prisma',
  () => ({
    PrismaClient: class {},
    Prisma: {},
    TransactionStatusEnum: {},
    TransactionTypeEnumConfig: {},
    FeeTypeEnum: {},
  }),
  { virtual: true },
);

/** What the real app provides globally: the two pools and the caller scope. */
@Global()
@Module({
  providers: [
    { provide: PRISMA_MASTER_PROVIDER_KEY, useValue: {} },
    { provide: PRISMA_SLAVE_PROVIDER_KEY, useValue: {} },
    { provide: CallerScopeService, useValue: {} },
  ],
  exports: [
    PRISMA_MASTER_PROVIDER_KEY,
    PRISMA_SLAVE_PROVIDER_KEY,
    CallerScopeService,
  ],
})
class AppGlobalsStub {}

/**
 * The top-up and withdrawal modules resolve as the app wires them: the ledger
 * writer from `@app/balance`'s global module, the fee reader from their own
 * providers. A missing provider here is a boot failure in the real app.
 */
describe('top-up and withdrawal wiring', () => {
  it('resolves both services and controllers', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppGlobalsStub,
        BalanceLedgerModule,
        TopupModule,
        WithdrawModule,
      ],
    }).compile();

    expect(moduleRef.get(TopupService)).toBeInstanceOf(TopupService);
    expect(moduleRef.get(TopupController)).toBeInstanceOf(TopupController);
    expect(moduleRef.get(WithdrawService)).toBeInstanceOf(WithdrawService);
    expect(moduleRef.get(WithdrawController)).toBeInstanceOf(
      WithdrawController,
    );

    await moduleRef.close();
  });

  /**
   * B9: notify-merchant needs `HttpModule` and `MerchantNotificationService`
   * in both modules. B10: the disbursement module's resolve also needs the
   * ledger writer, from `@app/balance`'s global module as in the app. A
   * missing one only shows at boot, so it is checked here.
   */
  it('resolves the purchase and disbursement modules with notify-merchant and resolve', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppGlobalsStub,
        BalanceLedgerModule,
        PurchaseModule,
        DisbursementModule,
      ],
    }).compile();

    expect(moduleRef.get(PurchaseService)).toBeInstanceOf(PurchaseService);
    expect(moduleRef.get(PurchaseController)).toBeInstanceOf(
      PurchaseController,
    );
    expect(moduleRef.get(DisbursementService)).toBeInstanceOf(
      DisbursementService,
    );
    expect(moduleRef.get(DisbursementController)).toBeInstanceOf(
      DisbursementController,
    );

    await moduleRef.close();
  });

  /**
   * B12: the adjustment service takes the ledger writer from `@app/balance`'s
   * global module, next to the balance module's own read service.
   */
  it('resolves the balance module with manual adjustment', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppGlobalsStub, BalanceLedgerModule, BalanceModule],
    }).compile();

    expect(moduleRef.get(BalanceAdjustmentService)).toBeInstanceOf(
      BalanceAdjustmentService,
    );
    expect(moduleRef.get(BalanceController)).toBeInstanceOf(BalanceController);

    await moduleRef.close();
  });
});
