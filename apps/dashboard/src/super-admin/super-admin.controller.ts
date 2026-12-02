import { Body, Controller, Get, Post } from '@nestjs/common';
import { SuperAdminService } from './super-admin.service';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ROLE, Roles } from '../auth';
import { ParseDtoArrayPipe, ResponseDto, ResponseStatus } from '../shared';
import {
  CreateAdminDto,
  ProviderDto,
  ProviderNameDto,
  ResetPasswordDto,
  RetireProviderDto,
  SettlementWindowDto,
  UpsertBaseFeeDto,
  UpsertProviderDto,
  UpsertSettlementWindowDto,
} from './dto';
import { BaseFeeDto } from '../modules/config-fee';

@Controller('super-admin')
@ApiBearerAuth()
@ApiTags('Super Admin')
@Roles(ROLE.SUPER_ADMIN)
export class SuperAdminController {
  constructor(private readonly service: SuperAdminService) {}

  @Post('register-admin')
  @ApiOperation({ summary: 'Register an admin with profile' })
  @ApiCreatedResponse({ type: ResponseDto })
  async registerAdmin(@Body() dto: CreateAdminDto) {
    await this.service.registerAdmin(dto);
    return new ResponseDto({ status: ResponseStatus.CREATED });
  }

  @Post('reset-password')
  @ApiOperation({ summary: 'Reseting Super Admin Account' })
  @ApiCreatedResponse({ type: ResponseDto })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.service.resetPassword(dto);
    return new ResponseDto({ status: ResponseStatus.CREATED });
  }

  @Post('base-fee')
  @ApiOperation({ summary: 'Upsert Base Fee Each Provider / Upstream' })
  @ApiCreatedResponse({ type: ResponseDto })
  async upsertBaseFee(
    @Body(ParseDtoArrayPipe(UpsertBaseFeeDto))
    body: UpsertBaseFeeDto[],
  ) {
    await this.service.upsertBaseFee(body);
    return new ResponseDto({ status: ResponseStatus.CREATED });
  }

  @Get('base-fee')
  @ApiOperation({
    summary: 'Base Fee, including inactive and soft-deleted rows',
    description:
      'The configuration view behind POST /super-admin/base-fee. GET /fee/config ' +
      'is the operational read and excludes soft-deleted rows.',
  })
  @ApiOkResponse({ type: BaseFeeDto, isArray: true })
  async findAllBaseFee(): Promise<BaseFeeDto[]> {
    return this.service.findAllBaseFee();
  }

  @Post('provider')
  @ApiOperation({
    summary: 'Activate upstream providers',
    description:
      'Brings a partner live. The migrations insert INTERNAL only - every ' +
      'other provider exists because a contract was signed - so until this is ' +
      'called for a partner, its base fees and its settlement windows are both ' +
      'refused and the provider dropdown is empty.',
  })
  @ApiBody({ type: UpsertProviderDto, isArray: true })
  @ApiCreatedResponse({ type: ResponseDto })
  async upsertProvider(
    @Body(ParseDtoArrayPipe(UpsertProviderDto))
    body: UpsertProviderDto[],
  ) {
    await this.service.upsertProvider(body);
    return new ResponseDto({ status: ResponseStatus.CREATED });
  }

  @Post('provider/retire')
  @ApiOperation({
    summary: 'Retire upstream providers',
    description:
      'Soft-deletes a provider, taking it out of the dropdowns. Refused while ' +
      'it still has an active base fee: nothing in the routing path reads this ' +
      'table, so retiring a provider with live fees would hide it from the UI ' +
      'and keep sending transactions to it. Deactivate its fees first. ' +
      'Also refused while it has a settlement window in force or upcoming: ' +
      'retiring would leave the window in force with no way to close it. ' +
      'Set its effectiveTo first. INTERNAL cannot be retired at all.',
  })
  @ApiBody({ type: RetireProviderDto, isArray: true })
  @ApiCreatedResponse({ type: ResponseDto })
  async retireProvider(
    @Body(ParseDtoArrayPipe(RetireProviderDto))
    body: RetireProviderDto[],
  ) {
    await this.service.retireProvider(body);
    return new ResponseDto({ status: ResponseStatus.CREATED });
  }

  @Get('provider')
  @ApiOperation({
    summary: 'Configured providers, retired ones included',
    description:
      'The configuration view behind POST /super-admin/provider. ' +
      'GET common/div?div=PROVIDER is the operational read: it excludes ' +
      'INTERNAL and filters retired rows.',
  })
  @ApiOkResponse({ type: ProviderDto, isArray: true })
  async findAllProvider(): Promise<ProviderDto[]> {
    return this.service.findAllProvider();
  }

  @Get('provider-names')
  @ApiOperation({
    summary: 'Every provider name the system has a client for',
    description:
      'Lists ProviderNameEnum, except INTERNAL, with configured (a row exists, ' +
      'active or retired), active, and integrated (false while the provider ' +
      'cannot carry real traffic: SBI and NOBU today). The source for Activate ' +
      'New Provider, so the screen needs no hand copy of the enum.',
  })
  @ApiOkResponse({ type: ProviderNameDto, isArray: true })
  async findAllProviderName(): Promise<ProviderNameDto[]> {
    return this.service.findAllProviderName();
  }

  @Post('settlement-window')
  @ApiOperation({
    summary: 'Upsert upstream settlement windows',
    description:
      'When each partner closes a transaction window and releases our money. ' +
      'Transcribe from the partner notice - these rows decide the payout time ' +
      'for every merchant on that rail.',
  })
  @ApiBody({ type: UpsertSettlementWindowDto, isArray: true })
  @ApiCreatedResponse({ type: ResponseDto })
  async upsertSettlementWindow(
    @Body(ParseDtoArrayPipe(UpsertSettlementWindowDto))
    body: UpsertSettlementWindowDto[],
  ) {
    await this.service.upsertSettlementWindow(body);
    return new ResponseDto({ status: ResponseStatus.CREATED });
  }

  @Get('settlement-window')
  @ApiOperation({
    summary: 'Upstream settlement windows, retired ones included',
    description:
      'Ordered newest schedule first per rail. A retired window is kept ' +
      'because effectiveFrom is part of the key: it is what an old payout was ' +
      'computed from.',
  })
  @ApiOkResponse({ type: SettlementWindowDto, isArray: true })
  async findAllSettlementWindow(): Promise<SettlementWindowDto[]> {
    return this.service.findAllSettlementWindow();
  }
}
