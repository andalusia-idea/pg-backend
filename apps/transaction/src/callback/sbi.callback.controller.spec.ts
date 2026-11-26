import { HttpStatus } from '@nestjs/common';
import { SbiCallbackController } from './sbi.callback.controller';

/**
 * Importing the controller pulls the whole `api-v1/disbursement` barrel, and
 * with it the generated Prisma client - emitted as ESM reading
 * `import.meta.url`, behind a tsconfig path alias the root jest config has no
 * mapper for. Same virtual mock as `disbursement.webhook.service.spec.ts`, and
 * the reason neither existing callback controller has a spec at all.
 *
 * `Prisma` is the only binding used as a value; `PrismaClient` appears in type
 * position only, so it is erased before this ever runs.
 */
jest.mock('@transaction/prisma', () => ({ Prisma: {} }), { virtual: true });

/**
 * The controller's own job is narrow: refuse what it cannot read, pass on what
 * it can, and answer 200 unless a retry would actually help. The outcome mapping
 * is `SbiCallbackService`'s, and tested there.
 */
describe('SbiCallbackController.transfer', () => {
  const QUERY = {
    clientId: 'UAT-D-1',
    serverId: '2408140700099132',
    message: 'TRX DANAD.0895393712855 SUKSES, HRG:10000',
  };

  let handle: jest.Mock;
  let translate: jest.Mock;
  let status: jest.Mock;
  let controller: SbiCallbackController;

  const request = { ip: '103.177.144.188' } as never;
  const reply = () => ({ status }) as never;

  beforeEach(() => {
    handle = jest.fn().mockResolvedValue({ retry: false, reason: 'settled' });
    translate = jest.fn().mockReturnValue({
      accepted: true,
      webhook: { systemReference: 'UAT-D-1' },
    });
    status = jest.fn();

    controller = new SbiCallbackController(
      { handle } as never,
      {
        translate,
      } as never,
    );
  });

  it('hands a well-formed callback to the webhook service', async () => {
    await expect(controller.transfer(QUERY, request, reply())).resolves.toEqual(
      { received: true },
    );

    expect(translate).toHaveBeenCalledWith(QUERY, '103.177.144.188');
    expect(handle).toHaveBeenCalledWith({ systemReference: 'UAT-D-1' });
  });

  /**
   * `clientId` is the only required field, because it is the only one without
   * which there is no transaction to attach the callback to. Answered 200: a
   * retry would deliver the same unusable query string again.
   */
  it.each([
    ['a missing clientId', { serverId: 'x', message: 'SUKSES' }],
    ['a blank clientId', { clientId: '', message: 'SUKSES' }],
    ['nothing at all', {}],
  ])('refuses %s without calling the webhook', async (_label, query) => {
    await expect(controller.transfer(query, request, reply())).resolves.toEqual(
      {
        received: true,
      },
    );

    expect(handle).not.toHaveBeenCalled();
  });

  it('tolerates the optional fields being absent', async () => {
    await controller.transfer({ clientId: 'UAT-D-1' }, request, reply());

    // A callback dropped over a missing informational field is a merchant's
    // reservation left held, so only `clientId` is fatal.
    expect(handle).toHaveBeenCalled();
  });

  it('drops a callback the service refused on origin', async () => {
    translate.mockReturnValue({
      accepted: false,
      reason: 'origin not allowed',
    });

    await expect(controller.transfer(QUERY, request, reply())).resolves.toEqual(
      { received: true },
    );

    expect(handle).not.toHaveBeenCalled();
  });

  it('asks SBI to retry only when the webhook says so', async () => {
    handle.mockResolvedValue({ retry: true, reason: 'lookup failed' });

    await expect(controller.transfer(QUERY, request, reply())).resolves.toEqual(
      {
        received: false,
      },
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
  });

  it('does not touch the status code on the normal path', async () => {
    await controller.transfer(QUERY, request, reply());

    expect(status).not.toHaveBeenCalled();
  });
});
