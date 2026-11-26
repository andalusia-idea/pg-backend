import { ProviderNameEnum } from '@app/microservice';
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Query,
  Req,
  Res,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Value } from '@sinclair/typebox/value';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { DisbursementWebhookService } from '../api-v1/disbursement';
import {
  SbiCallbackDto,
  SbiCallbackSchema,
  SbiCallbackService,
} from '../upstream/sbi';
import { ProviderPrincipalInterceptor } from './provider-principal.interceptor';

/**
 * SBI's payout callback.
 *
 * **A GET, not a POST**, which is the one structural difference from the other
 * two callback controllers. SBI's HTTP-GET integration mode calls partners back
 * over a query string; their `API SIGN` mode posts JSON instead, and if they
 * turn out to use that shape against us this needs a second handler rather than
 * an edit - the two payloads share no field names.
 *
 * Everything else follows the Jatelindo controller: validate the shape, let the
 * provider's own service translate it, hand the result to the shared
 * `DisbursementWebhookService`, and answer 200 unless a retry would genuinely
 * help.
 */
@ApiTags('Upstream Callback')
@Controller('callback/sbi')
@UseInterceptors(new ProviderPrincipalInterceptor(ProviderNameEnum.SBI))
export class SbiCallbackController {
  private readonly logger = new Logger(SbiCallbackController.name);

  constructor(
    private readonly disbursementWebhookService: DisbursementWebhookService,

    private readonly sbiCallbackService: SbiCallbackService,
  ) {}

  @Get('transfer')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'SBI open-denom wallet payout callback' })
  async transfer(
    @Query() query: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    if (!Value.Check(SbiCallbackSchema, query)) {
      this.logger.warn({
        msg: 'Malformed SBI callback',
        sourceIp: request.ip,
        errors: [...Value.Errors(SbiCallbackSchema, query)]
          .slice(0, 3)
          .map((error) => `${error.path} ${error.message}`),
      });
      // 200, like the sibling controllers: a retry would deliver the same
      // malformed query string again. Only `clientId` can fail this check, and
      // without it there is no transaction to attach the callback to.
      return { received: true };
    }

    const payload = query as SbiCallbackDto;
    const translation = this.sbiCallbackService.translate(payload, request.ip);

    if (!translation.accepted) return { received: true };

    const outcome = await this.disbursementWebhookService.handle(
      translation.webhook,
    );

    if (outcome.retry) {
      void reply.status(HttpStatus.INTERNAL_SERVER_ERROR);
      return { received: false };
    }

    return { received: true };
  }
}
