import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class NobuConfig {
  constructor(private readonly configService: ConfigService) {}

  get BASE_URL(): string {
    return this.configService.getOrThrow<string>('NOBU_BASE_URL');
  }

  get TIMEOUT_MS(): number {
    return this.positiveIntOrDefault('NOBU_TIMEOUT_MS', 15_000);
  }

  get PUBLIC_KEY_PEM_DIR(): string {
    return this.configService.getOrThrow<string>('NOBU_PUBLIC_KEY_PEM_DIR');
  }

  get PRIVATE_KEY_PEM_DIR(): string {
    return this.configService.getOrThrow<string>('NOBU_PRIVATE_KEY_PEM_DIR');
  }

  get CLIENT_ID(): string {
    return this.configService.getOrThrow<string>('NOBU_CLIENT_ID');
  }

  get CLIENT_SECRET(): string {
    return this.configService.getOrThrow<string>('NOBU_CLIENT_SECRET');
  }

  get PARTNER_ID(): string {
    return this.configService.getOrThrow<string>('NOBU_PARTNER_ID');
  }

  get IP_ADDRESS(): string {
    return this.configService.getOrThrow<string>('NOBU_IP_ADDRESS');
  }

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
}
