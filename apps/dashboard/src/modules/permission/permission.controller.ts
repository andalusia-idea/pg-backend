import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { DASHBOARD_ROLES } from '../../auth/auth.constant';
import { CheckPolicies, Roles } from '../../auth/decorator';
import { PermissionDto } from './dto/permission.dto';
import { PermissionService } from './permission.service';

/**
 * Open to every dashboard role, not just admins: the frontend calls this on
 * login to build its CASL ability and render the menu, so restricting it would
 * leave agent and merchant sessions with no navigation at all. Splitting it
 * into a management list and a caller-scoped one is D8 in
 * docs/engine/dashboard-migration.md.
 */
@ApiTags('Permissions')
@ApiBearerAuth()
@Roles(...DASHBOARD_ROLES)
@Controller('permissions')
export class PermissionController {
  constructor(private readonly permissionService: PermissionService) {}

  @Get()
  @CheckPolicies()
  @ApiOperation({ summary: 'List all permissions' })
  @ApiOkResponse({ type: PermissionDto, isArray: true })
  findAll(): Promise<PermissionDto[]> {
    return this.permissionService.findAll();
  }

  @Get(':id')
  @CheckPolicies()
  @ApiOperation({ summary: 'Permission by id' })
  @ApiOkResponse({ type: PermissionDto })
  findOne(@Param('id', ParseIntPipe) id: number): Promise<PermissionDto> {
    return this.permissionService.findOneThrow(id);
  }
}
