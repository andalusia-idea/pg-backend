import {
  PRISMA_MASTER_PROVIDER_KEY,
  PRISMA_SLAVE_PROVIDER_KEY,
} from '@app/prisma';
import { UNSET_PASSWORD, UserRoleEnum } from '@app/microservice';
import { Prisma, PrismaClient } from '@dashboard/prisma';
import { Inject, Injectable } from '@nestjs/common';
import { PROFILE_KIND_BY_ROLE, ROLE } from '../../auth/auth.constant';
import { AuthHelper } from '../../auth/auth.helper';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { ApiError } from '../../shared/exception';
import { ChangePasswordDto } from './dto/change-password.dto';
import {
  ProfileAdminDetailDto,
  ProfileAgentDetailDto,
  ProfileDto,
  ProfileMerchantDetailDto,
} from './dto/profile.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

/**
 * The shortest password a role may choose for itself: never below the bar
 * its accounts are created at.
 *
 * - **SUPER_ADMIN and ADMIN: 16.** `ResetPasswordDto` and `CreateAdminDto`
 *   both require 16, as does `PrincipalConfig` in production
 *   (`named-principals.md` §5.2). At 8, `superadmin@pg.id` could drop below
 *   the value it was activated with.
 * - **AGENT and MERCHANT: 8,** the minimum `CreateAgentDto` and
 *   `CreateMerchantDto` register them with.
 *
 * Only the role knows which applies, so the DTO checks the floor of 8 and
 * this the rest.
 */
export function selfServicePasswordMinLength(role: ROLE): number {
  return PROFILE_KIND_BY_ROLE[role] === UserRoleEnum.ADMIN ? 16 : 8;
}

/** The caller's own account: their profile, and the changes they may make to it. */
@Injectable()
export class UserProfileService {
  constructor(
    @Inject(PRISMA_SLAVE_PROVIDER_KEY)
    private readonly prismaSlave: PrismaClient,
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
  ) {}

  /**
   * The caller's own profile, shaped by their role.
   *
   * Read from the replica by default. `updateProfile` passes the primary, so
   * the answer to a save shows the save even while the replica lags.
   */
  async profile(
    authInfo: AuthInfoDto,
    client: PrismaClient = this.prismaSlave,
  ): Promise<ProfileDto> {
    const { userId, role } = authInfo;

    const user = await client.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, email: true },
    });
    if (!user) throw ApiError.notFound('User');

    const base = { userId: user.id, email: user.email };

    switch (PROFILE_KIND_BY_ROLE[role]) {
      case UserRoleEnum.AGENT: {
        const detail = await client.agentDetail.findFirst({
          where: { userId, deletedAt: null },
        });
        if (!detail) throw ApiError.notFound('Agent profile');

        return new ProfileDto({
          ...base,
          profileId: detail.id,
          agent: new ProfileAgentDetailDto(detail),
        });
      }

      case UserRoleEnum.MERCHANT: {
        const detail = await client.merchantDetail.findFirst({
          where: { userId, deletedAt: null },
        });
        if (!detail) throw ApiError.notFound('Merchant profile');

        return new ProfileDto({
          ...base,
          profileId: detail.id,
          merchant: new ProfileMerchantDetailDto(detail),
        });
      }

      case UserRoleEnum.ADMIN: {
        const detail = await client.adminDetail.findFirst({
          where: { userId, deletedAt: null },
        });
        if (!detail) throw ApiError.notFound('Admin profile');

        return new ProfileDto({
          ...base,
          profileId: detail.id,
          admin: new ProfileAdminDetailDto(detail),
        });
      }

      default:
        // Legacy fell through to the admin branch for any unmapped role, which
        // would 500 on a SYSTEM/SCHEDULER token rather than saying why.
        throw ApiError.forbidden(`Role '${role}' has no dashboard profile`);
    }
  }

  /**
   * Sets the caller's own login email and display name, and returns the
   * profile as saved.
   *
   * The email is written only when it changed. The form always sends it, and
   * an unchanged one must neither trip the uniqueness check on the caller's
   * own row nor touch `User.updatedAt`. When it did change, any other user
   * holding it, deleted or not, refuses it: the unique index on `User.email`
   * covers every row. That index stays the real guarantee against two saves
   * racing for one address, as a 409 through the Prisma exception filter.
   *
   * The JWT carries no email, so a session survives an email change.
   */
  async updateProfile(
    authInfo: AuthInfoDto,
    dto: UpdateProfileDto,
  ): Promise<ProfileDto> {
    const { userId, role } = authInfo;

    await this.prismaMaster.$transaction(async (tx) => {
      const user = await tx.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: { email: true },
      });
      if (!user) throw ApiError.notFound('User');

      if (user.email !== dto.email) {
        const holder = await tx.user.findFirst({
          where: { email: dto.email },
          select: { id: true },
        });
        if (holder) {
          throw ApiError.validationFailed({
            email: 'email is already registered',
          });
        }

        await tx.user.update({
          where: { id: userId },
          data: { email: dto.email },
        });
      }

      await this.writeDisplayName(tx, userId, role, dto.name);
    });

    return this.profile(authInfo, this.prismaMaster);
  }

  /**
   * Sets the caller's own password, once they have proved they know the
   * current one.
   *
   * - **A wrong current password is a 422 on `currentPassword`, not a 401.**
   *   The frontend sends every 401 to the login page, so a typo would sign the
   *   user out.
   * - **A named principal still on its provisioning password is refused with
   *   a 409.** Its row holds `UNSET_PASSWORD`, which nothing here can verify,
   *   and `named-principals.md` keeps the provisioning path apart from every
   *   other one. Its first password is set by `POST super-admin/reset-password`,
   *   which is what the warning at its sign-in already says.
   * - **The write only lands on the hash that was checked.** If the password
   *   changed in between, for instance a SUPER_ADMIN reset of an account
   *   someone else is signed in to, this answers 409 rather than overwriting
   *   the reset with a password chosen by someone who knew the old one.
   *
   * Tokens already issued stay valid until they expire (`ACCESS_TOKEN_EXPIRE`).
   * The JWT carries no password version to revoke them by.
   */
  async changePassword(
    authInfo: AuthInfoDto,
    dto: ChangePasswordDto,
  ): Promise<void> {
    const { userId, role } = authInfo;

    const minLength = selfServicePasswordMinLength(role);
    if (dto.newPassword.length < minLength) {
      throw ApiError.validationFailed({
        newPassword: `newPassword must be longer than or equal to ${minLength} characters`,
      });
    }

    const user = await this.prismaMaster.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { password: true },
    });
    if (!user) throw ApiError.notFound('User');

    if (user.password === UNSET_PASSWORD) {
      throw ApiError.conflict(
        'This account still uses its provisioning password. ' +
          'Set its first password with POST super-admin/reset-password',
      );
    }

    const matches = await AuthHelper.verifyPassword(
      user.password,
      dto.currentPassword,
    );
    if (!matches) {
      throw ApiError.validationFailed({
        currentPassword: 'currentPassword does not match',
      });
    }

    const hashedPassword = await AuthHelper.hashPassword(dto.newPassword);

    const { count } = await this.prismaMaster.user.updateMany({
      where: { id: userId, deletedAt: null, password: user.password },
      data: { password: hashedPassword },
    });
    if (count === 0) {
      throw ApiError.conflict(
        'The password was changed by another request in the meantime. ' +
          'Try again with the current password',
      );
    }
  }

  /** Writes `name` to whichever column is the caller's display name. */
  private async writeDisplayName(
    tx: Prisma.TransactionClient,
    userId: number,
    role: ROLE,
    name: string,
  ): Promise<void> {
    const where = { userId, deletedAt: null };
    let written: Prisma.BatchPayload;
    let subject: string;

    switch (PROFILE_KIND_BY_ROLE[role]) {
      case UserRoleEnum.AGENT:
        written = await tx.agentDetail.updateMany({
          where,
          data: { fullname: name },
        });
        subject = 'Agent profile';
        break;

      case UserRoleEnum.MERCHANT:
        written = await tx.merchantDetail.updateMany({
          where,
          data: { businessName: name },
        });
        subject = 'Merchant profile';
        break;

      case UserRoleEnum.ADMIN:
        written = await tx.adminDetail.updateMany({
          where,
          data: { fullname: name },
        });
        subject = 'Admin profile';
        break;

      default:
        throw ApiError.forbidden(`Role '${role}' has no dashboard profile`);
    }

    if (written.count === 0) throw ApiError.notFound(subject);
  }
}
