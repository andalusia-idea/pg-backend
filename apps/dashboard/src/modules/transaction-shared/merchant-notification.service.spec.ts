import { HttpService } from '@nestjs/axios';
import axios from 'axios';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { NEVER } from 'rxjs';
import { InvalidRequestException } from '../../shared/exception/invalid-request.exception';
import { ResponseException } from '../../shared/exception/response.exception';
import {
  MerchantNotification,
  MerchantNotificationService,
  MerchantWebhookKind,
  NOTIFY_MERCHANT_AUDIT_SOURCE,
} from './merchant-notification.service';

/** See topup.service.spec.ts: the generated client cannot load in a spec. */
jest.mock('@dashboard/prisma', () => ({ PrismaClient: class {}, Prisma: {} }), {
  virtual: true,
});

/**
 * The re-send behind notify-merchant (B9), against a real HTTP server standing
 * in for the merchant, through the real axios-backed `HttpService`.
 */
describe('MerchantNotificationService', () => {
  const MERCHANT_ID = 27;

  type Received = { path: string; contentType?: string; body: unknown };
  let received: Received[];
  let answerWith: number;
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    server = http.createServer((request, response) => {
      let raw = '';
      request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')));
      request.on('end', () => {
        received.push({
          path: request.url ?? '',
          contentType: request.headers['content-type'],
          body: JSON.parse(raw) as unknown,
        });
        response.statusCode = answerWith;
        response.end('{"received":true}');
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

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

  let prisma: {
    merchantSignature: { findUnique: jest.Mock };
    transactionAudit: { create: jest.Mock };
  };

  const serviceWith = (
    urls: { payinUrl: string | null; payoutUrl: string | null } | null,
    httpService: HttpService = new HttpService(axios.create()),
  ) => {
    prisma = {
      merchantSignature: { findUnique: jest.fn().mockResolvedValue(urls) },
      transactionAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    return new MerchantNotificationService(prisma as never, httpService);
  };

  const payin: MerchantNotification = {
    kind: MerchantWebhookKind.PAYIN,
    transactionType: 'PURCHASE',
    transactionId: 101,
    merchantId: MERCHANT_ID,
    status: 'SUCCESS',
    body: {
      transactionId: 'PG-101',
      merchantReference: 'INV-101',
      amount: { value: '100000.00', currency: 'IDR' },
      netAmount: { value: '98000.00', currency: 'IDR' },
      fee: { value: '2000.00', currency: 'IDR' },
      status: 'SUCCESS',
      paidAt: '2026-12-01T03:00:00.000Z',
    },
  };

  const payout: MerchantNotification = {
    ...payin,
    kind: MerchantWebhookKind.PAYOUT,
    transactionType: 'DISBURSEMENT',
    transactionId: 202,
    status: 'FAILED',
  };

  beforeEach(() => {
    received = [];
    answerWith = 200;
  });

  it('POSTs the body as JSON to the payin URL and records the delivery', async () => {
    const service = serviceWith({
      payinUrl: `${base}/webhook/payin`,
      payoutUrl: `${base}/webhook/payout`,
    });

    await service.send(payin);

    expect(received).toEqual([
      {
        path: '/webhook/payin',
        contentType: expect.stringContaining('application/json') as unknown,
        body: payin.body,
      },
    ]);
    expect(prisma.merchantSignature.findUnique).toHaveBeenCalledWith({
      where: { userId: MERCHANT_ID },
      select: { payinUrl: true, payoutUrl: true },
    });
    expect(prisma.transactionAudit.create).toHaveBeenCalledWith({
      data: {
        transactionId: 101,
        transactionType: 'PURCHASE',
        oldStatus: 'SUCCESS',
        newStatus: 'SUCCESS',
        source: NOTIFY_MERCHANT_AUDIT_SOURCE.DELIVERED,
      },
    });
  });

  it('sends a payout to the payout URL', async () => {
    const service = serviceWith({
      payinUrl: `${base}/webhook/payin`,
      payoutUrl: `${base}/webhook/payout`,
    });

    await service.send(payout);

    expect(received.map((r) => r.path)).toEqual(['/webhook/payout']);
  });

  it('answers 502 naming the HTTP status when the merchant refuses, and records the failure', async () => {
    answerWith = 500;
    const service = serviceWith({
      payinUrl: `${base}/webhook/payin`,
      payoutUrl: null,
    });

    expect(await failureOf(service.send(payin))).toEqual({
      statusCode: 502,
      code: 'MERCHANT_WEBHOOK_FAILED',
      message:
        "The merchant's payin webhook did not accept the notification: it answered HTTP 500",
    });
    expect(prisma.transactionAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        source: NOTIFY_MERCHANT_AUDIT_SOURCE.FAILED,
      }) as unknown,
    });
  });

  it('answers 502 when nothing listens at the URL', async () => {
    const closed = http.createServer();
    await new Promise<void>((resolve) =>
      closed.listen(0, '127.0.0.1', resolve),
    );
    const port = (closed.address() as AddressInfo).port;
    await new Promise<void>((resolve) => closed.close(() => resolve()));

    const service = serviceWith({
      payinUrl: `http://127.0.0.1:${port}/webhook/payin`,
      payoutUrl: null,
    });

    expect(await failureOf(service.send(payin))).toMatchObject({
      statusCode: 502,
      code: 'MERCHANT_WEBHOOK_FAILED',
      message: expect.stringContaining('could not be reached') as unknown,
    });
  });

  it('gives up after 10 seconds without an answer', async () => {
    jest.useFakeTimers();
    try {
      const silent = { post: jest.fn().mockReturnValue(NEVER) };
      const service = serviceWith(
        { payinUrl: 'https://merchant.example/payin', payoutUrl: null },
        silent as unknown as HttpService,
      );

      const outcome = failureOf(service.send(payin));
      await jest.advanceTimersByTimeAsync(10_000);

      expect(await outcome).toMatchObject({
        statusCode: 502,
        message:
          "The merchant's payin webhook did not accept the notification: no answer within 10 seconds",
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ['no signature row at all', null],
    ['a payout URL but no payin URL', { payinUrl: null, payoutUrl: 'x' }],
    ['an empty payin URL', { payinUrl: '', payoutUrl: null }],
  ])(
    'answers 422 WEBHOOK_URL_NOT_SET for %s, sending and recording nothing',
    async (_, urls) => {
      const post = jest.fn();
      const service = serviceWith(urls, { post } as unknown as HttpService);

      expect(await failureOf(service.send(payin))).toEqual({
        statusCode: 422,
        code: 'WEBHOOK_URL_NOT_SET',
        message: `Merchant ${MERCHANT_ID} has no payin webhook URL registered`,
      });
      expect(post).not.toHaveBeenCalled();
      expect(prisma.transactionAudit.create).not.toHaveBeenCalled();
    },
  );
});
