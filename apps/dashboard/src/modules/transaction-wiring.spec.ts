import { BalanceModule as BalanceLedgerModule } from '@app/balance';
import {
  PRISMA_MASTER_PROVIDER_KEY,
  PRISMA_SLAVE_PROVIDER_KEY,
} from '@app/prisma';
import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CallerScopeService } from '../auth/scope';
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
});
