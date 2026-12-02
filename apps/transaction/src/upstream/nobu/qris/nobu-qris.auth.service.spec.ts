import { ProviderNameEnum } from '@app/microservice';
import { Logger } from '@nestjs/common';
import { AxiosError, AxiosHeaders } from 'axios';
import { of, throwError } from 'rxjs';
import { NOBU_TOKEN_CONTEXT } from '../helper';
import { NobuQrisAuthService } from './nobu-qris.auth.service';

/**
 * Nobu's token is shared through `TokenRedis` under one provider-and-context
 * key. The normal read and the 401 refresh must use the same one: the read used
 * to say SBI while the refresh said NOBU, so a token refreshed after a 401 went
 * where the next read never looked.
 */
describe('NobuQrisAuthService token key', () => {
  const FUTURE = Math.floor(Date.now() / 1_000) + 3_600;

  let getOrRefresh: jest.Mock;
  let refreshIfUnchanged: jest.Mock;
  let request: jest.Mock;
  let service: NobuQrisAuthService;

  const unauthorized = () => {
    const config = { headers: new AxiosHeaders() };
    return new AxiosError('Unauthorized', '401', config, null, {
      status: 401,
      statusText: 'Unauthorized',
      headers: {},
      config,
      data: { responseCode: '4017301', responseMessage: 'Invalid token' },
    });
  };

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);

    getOrRefresh = jest
      .fn()
      .mockResolvedValue({ token: 'first', expiresAtSeconds: FUTURE });
    refreshIfUnchanged = jest
      .fn()
      .mockResolvedValue({ token: 'second', expiresAtSeconds: FUTURE });
    request = jest.fn().mockReturnValue(of({ data: { ok: true } }));

    service = new NobuQrisAuthService(
      { request } as never,
      { BASE_URL: 'http://nobu.test', TIMEOUT_MS: 1_000 } as never,
      { getOrRefresh, refreshIfUnchanged } as never,
      {
        now: () => '2026-12-03T10:00:00+07:00',
        buildSymmetric: () => 'signature',
        generateExternalId: () => 'external-id',
        parseResponseCode: () => ({ httpStatusCode: '401', caseCode: '01' }),
      } as never,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('reads the shared token under NOBU', async () => {
    await expect(service.getToken()).resolves.toBe('first');

    expect(getOrRefresh).toHaveBeenCalledWith(
      expect.objectContaining({
        providerName: ProviderNameEnum.NOBU,
        context: NOBU_TOKEN_CONTEXT,
      }),
    );
  });

  it('refreshes after a 401 under the same key it read from', async () => {
    request
      .mockReturnValueOnce(throwError(() => unauthorized()))
      .mockReturnValueOnce(of({ data: { ok: true } }));

    await expect(
      service.authorizedRequest({ method: 'POST', url: '/qris' }),
    ).resolves.toEqual({ ok: true });

    const [read] = getOrRefresh.mock.calls[0] as [
      { providerName: string; context: string },
    ];
    const [refresh] = refreshIfUnchanged.mock.calls[0] as [
      { providerName: string; context: string; staleToken: string },
    ];
    expect(refresh.providerName).toBe(read.providerName);
    expect(refresh.context).toBe(read.context);
    expect(refresh.staleToken).toBe('first');

    const retried = request.mock.calls[1][0] as {
      headers: Record<string, string>;
    };
    expect(retried.headers.Authorization).toBe('Bearer second');
  });
});
