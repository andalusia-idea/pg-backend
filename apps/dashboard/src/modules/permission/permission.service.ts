import { ROLE_ID } from '@app/microservice';
import { PRISMA_SLAVE_PROVIDER_KEY } from '@app/prisma';
import { PrismaClient } from '@dashboard/prisma';
import { Inject, Injectable } from '@nestjs/common';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { ApiError } from '../../shared/exception';
import { PermissionDto } from './dto/permission.dto';

type PermissionRow = {
  id: number;
  action: string;
  subject: string;
  inverted: boolean;
  field: string[];
  conditions: unknown;
  reason: string | null;
  roleId: number | null;
};

@Injectable()
export class PermissionService {
  constructor(
    @Inject(PRISMA_SLAVE_PROVIDER_KEY)
    private readonly prismaSlave: PrismaClient,
  ) {}

  async findAll(): Promise<PermissionDto[]> {
    const permissions = await this.prismaSlave.permission.findMany({
      where: { deletedAt: null },
      orderBy: { id: 'asc' },
    });

    return permissions.map((permission) => this.toDto(permission));
  }

  /**
   * The rows assigned to the caller's role (B17).
   *
   * The role comes from the verified token, mapped to its pinned id. A row with
   * no role is left out: in this schema a permission is a standalone row that
   * is assigned to a role separately, and `roleId` also goes null when its role
   * is deleted (`ON DELETE SET NULL`). Either way it is assigned to nobody, and
   * handing it to everyone would widen every session's ability.
   */
  async findMine(authInfo: AuthInfoDto): Promise<PermissionDto[]> {
    const permissions = await this.prismaSlave.permission.findMany({
      where: { deletedAt: null, roleId: ROLE_ID[authInfo.role] },
      orderBy: { id: 'asc' },
    });

    return permissions.map((permission) => this.toDto(permission));
  }

  async findOneThrow(id: number): Promise<PermissionDto> {
    const permission = await this.prismaSlave.permission.findFirst({
      where: { id, deletedAt: null },
    });
    if (!permission) throw ApiError.notFound('Permission');

    return this.toDto(permission);
  }

  private toDto(permission: PermissionRow): PermissionDto {
    return new PermissionDto({
      id: permission.id,
      action: permission.action,
      subject: permission.subject,
      inverted: permission.inverted,
      field: permission.field,
      conditions: (permission.conditions as Record<string, unknown>) ?? null,
      reason: permission.reason,
      roleId: permission.roleId,
    });
  }
}
