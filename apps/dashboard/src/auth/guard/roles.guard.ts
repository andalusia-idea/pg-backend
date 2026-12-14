import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { ApiError } from '../../shared/exception';
import { ROLE } from '../auth.constant';
import { PUBLIC_API_KEY } from '../decorator/public.decorator';
import { ROLES_KEY } from '../decorator/roles.decorator';
import { AuthInfoDto } from '../dto/auth-info.dto';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublicApi = this.reflector.getAllAndOverride<boolean>(
      PUBLIC_API_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublicApi) return true;

    const requiredRoles = this.reflector.getAllAndOverride<ROLE[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles?.length) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const authInfo = request.user as AuthInfoDto | undefined;
    if (!authInfo) throw ApiError.unauthorized();

    // SUPER_ADMIN satisfies every @Roles(), including one added specifically to
    // exclude it. The role lists in auth.constant.ts name SUPER_ADMIN where it
    // is meant to be, but they are descriptive, not exhaustive - do not read
    // the absence of SUPER_ADMIN from a @Roles() as a denial. Which rows a
    // permitted role then sees is CallerScopeService's job, not this guard's.
    if (authInfo.role === ROLE.SUPER_ADMIN) return true;

    if (!requiredRoles.includes(authInfo.role)) {
      throw ApiError.forbidden(
        `Role '${authInfo.role}' is not permitted to access this resource`,
      );
    }

    return true;
  }
}
