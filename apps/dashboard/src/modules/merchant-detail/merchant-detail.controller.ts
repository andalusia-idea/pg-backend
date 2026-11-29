import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  DASHBOARD_ROLES,
  MERCHANT_ADMIN_ROLES,
} from '../../auth/auth.constant';
import { CheckPolicies, CurrentAuthInfo, Roles } from '../../auth/decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { CallerScopeService } from '../../auth/scope';
import { Page, Pagination } from '../../shared/pagination';
// `import type` is required: Pageable appears in a decorated signature and the
// build runs with isolatedModules + emitDecoratorMetadata.
import type { Pageable } from '../../shared/pagination';
import { ResponseDto, ResponseStatus } from '../../shared/response.dto';
import { FilterMerchantDetailDto } from './dto/filter-merchant-detail.dto';
import { MerchantDto, MerchantNameDto } from './dto/merchant.dto';
import { UpdateMerchantDetailDto } from './dto/update-merchant-detail.dto';
import { MerchantDetailService } from './merchant-detail.service';

@ApiTags('Merchant Detail')
@ApiBearerAuth()
@Controller('merchant-detail')
export class MerchantDetailController {
  constructor(
    private readonly merchantDetailService: MerchantDetailService,
    private readonly callerScope: CallerScopeService,
  ) {}

  /**
   * Every merchant, so admins only. A MERCHANT reads itself through `:userId`,
   * and an AGENT its merchants through `agent/:agentId/merchants`.
   */
  @Get()
  @Roles(...MERCHANT_ADMIN_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'List merchants (paginated)' })
  @ApiOkResponse({ type: MerchantDto, isArray: true })
  findAll(
    @Pagination() pageable: Pageable,
    @Query() filter: FilterMerchantDetailDto,
  ): Promise<Page<MerchantDto>> {
    return this.merchantDetailService.findAll(pageable, filter);
  }

  /**
   * Must precede `:userId` so Express doesn't match "dropdown" as an id.
   *
   * Admins only, like the list. The transaction pages build a non-admin's
   * merchant filter from the caller's own profile or `agent/:agentId/merchants`
   * instead.
   */
  @Get('dropdown')
  @Roles(...MERCHANT_ADMIN_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Merchant id + business name pairs for dropdowns' })
  @ApiOkResponse({ type: MerchantNameDto, isArray: true })
  findAllNames(): Promise<MerchantNameDto[]> {
    return this.merchantDetailService.findAllNames();
  }

  /** A MERCHANT may read itself, an AGENT the merchants it holds a share in. */
  @Get(':userId')
  @Roles(...DASHBOARD_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Merchant by userId' })
  @ApiOkResponse({ type: MerchantDto })
  async findOne(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Param('userId', ParseIntPipe) userId: number,
  ): Promise<MerchantDto> {
    await this.callerScope.assertCanReadMerchant(authInfo, userId);
    return this.merchantDetailService.findOneThrow(userId);
  }

  @Patch('update/:userId')
  @Roles(...MERCHANT_ADMIN_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Update merchant by userId' })
  @ApiBody({ type: UpdateMerchantDetailDto })
  async update(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: UpdateMerchantDetailDto,
  ): Promise<ResponseDto<null>> {
    await this.merchantDetailService.update(userId, dto);
    return new ResponseDto({ status: ResponseStatus.UPDATED });
  }
}
