import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { DASHBOARD_ROLES } from '../../auth/auth.constant';
import { CheckPolicies, CurrentAuthInfo, Roles } from '../../auth/decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { PermissionDto } from './dto/permission.dto';
import { PermissionService } from './permission.service';

/**
 * Open to every dashboard role, not just admins.
 *
 * `GET permissions/me` (B17) is what the frontend should build its CASL ability
 * and menu from: the caller's own role's rows. `GET permissions` still returns
 * every row to every role, because the frontend builds the menu from it today,
 * so restricting it now would leave agent and merchant sessions with no
 * navigation. It becomes admin-only once the frontend has switched to `/me`.
 * See D8 in docs/engine/dashboard-migration.md.
 */
@ApiTags('Permissions')
@ApiBearerAuth()
@Roles(...DASHBOARD_ROLES)
@Controller('permissions')
export class PermissionController {
  constructor(private readonly permissionService: PermissionService) {}

  @Get()
  @CheckPolicies()
  @ApiOperation({
    summary: 'List all permissions',
    description:
      "Every role's rows. For the signed-in user's own ability, use " +
      'GET permissions/me. This route becomes admin-only once the frontend ' +
      'has switched.',
  })
  @ApiOkResponse({ type: PermissionDto, isArray: true })
  findAll(): Promise<PermissionDto[]> {
    return this.permissionService.findAll();
  }

  // Before ':id', which would otherwise take "me" and refuse it as a number.
  @Get('me')
  @CheckPolicies()
  @ApiOperation({
    summary: "The signed-in user's permissions",
    description:
      "The rows assigned to the caller's role, for building the CASL ability " +
      'and the menu. A row with no role is assigned to nobody and is left out.',
  })
  @ApiOkResponse({ type: PermissionDto, isArray: true })
  findMine(@CurrentAuthInfo() authInfo: AuthInfoDto): Promise<PermissionDto[]> {
    return this.permissionService.findMine(authInfo);
  }

  @Get(':id')
  @CheckPolicies()
  @ApiOperation({ summary: 'Permission by id' })
  @ApiOkResponse({ type: PermissionDto })
  findOne(@Param('id', ParseIntPipe) id: number): Promise<PermissionDto> {
    return this.permissionService.findOneThrow(id);
  }
}
