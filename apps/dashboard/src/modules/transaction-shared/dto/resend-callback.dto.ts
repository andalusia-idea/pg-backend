import { ApiProperty } from '@nestjs/swagger';
import { ApiDateProperty, ToJakartaISO } from '../../../shared/decorator';
import { DtoHelper } from '../../../shared/helper';

/** Whether the merchant heard about the outcome just recorded. */
export class MerchantNotificationOutcomeDto {
  constructor(data: MerchantNotificationOutcomeDto) {
    DtoHelper.assign(this, data);
  }

  @ApiProperty()
  delivered: boolean;

  /** Why not, when it was not delivered; null when it was. */
  @ApiProperty({ type: String, nullable: true })
  detail: string | null;
}

/** The stored provider callback a resend-callback re-applied. */
export class AppliedCallbackDto {
  constructor(data: AppliedCallbackDto) {
    DtoHelper.assign(this, data);
  }

  /** The `WebhookLog` row it came from. */
  @ApiProperty()
  webhookLogId: number;

  /** When the provider sent it. */
  @ApiDateProperty()
  @ToJakartaISO()
  receivedAt: string;

  /** The status it carried, now the transaction's. */
  @ApiProperty({ example: 'SUCCESS' })
  status: string;
}
