import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class SbiConfig {
  constructor(private readonly configService: ConfigService) {}

  private positiveIntOrDefault(key: string, fallback: number): number {
    const value = this.configService.get<string>(key);
    if (value === undefined || value === '') return fallback;

    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new Error(
        `key [${key}] value [${value}] must be a positive integer`,
      );
    }
    return parsed;
  }

  get MEMBER_ID(): string {
    return this.configService.getOrThrow<string>('SBI_MEMBER_ID');
  }

  get PIN(): string {
    return this.configService.getOrThrow<string>('SBI_PIN');
  }

  get PASSWORD(): string {
    return this.configService.getOrThrow<string>('SBI_PASSWORD');
  }

  get BASE_URL(): string {
    return this.configService.getOrThrow<string>('SBI_BASE_URL');
  }

  get TIMEOUT_MS(): number {
    return this.positiveIntOrDefault('SBI_TIMEOUT_MS', 15_000);
  }

  /**
   * Who may post an SBI callback.
   *
   * **This is the only authentication the callback has.** SBI's callback is a
   * plain GET with no signature and no shared secret - unlike the pay-in rails,
   * there is nothing in the request to verify. The origin is all there is.
   *
   * Unlike the other two providers, SBI publishes a single address for it:
   * `103.177.144.188`, DOKUMEN TEKNIS SMARTBILLER v2 p. 4. So this one can
   * actually be filled in, and should be before SBI carries real money.
   *
   * Empty means allow-any, matching `isIpAllowed` and the sibling providers -
   * and `SbiCallbackService` warns on every callback while it stays that way.
   */
  get CALLBACK_ALLOWED_IPS(): string[] {
    const raw =
      this.configService.get<string>('SBI_CALLBACK_ALLOWED_IPS') ?? '';
    return raw
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
  }
}
