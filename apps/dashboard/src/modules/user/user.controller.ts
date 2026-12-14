import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  AGENT_ADMIN_ROLES,
  DASHBOARD_ROLES,
  MERCHANT_REGISTRAR_ROLES,
} from '../../auth/auth.constant';
import { CheckPolicies, CurrentAuthInfo, Roles } from '../../auth/decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { ResponseDto, ResponseStatus } from '../../shared/response.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { CreateAgentDto } from './dto/create-agent.dto';
import { CreateMerchantDto } from './dto/create-merchant.dto';
import { ProfileDto } from './dto/profile.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UserProfileService } from './user-profile.service';
import { UserService } from './user.service';

@ApiTags('User')
@ApiBearerAuth()
@Controller('user')
export class UserController {
  constructor(
    private readonly userService: UserService,
    private readonly userProfileService: UserProfileService,
  ) {}

  /** Any dashboard role - returns only the caller's own profile. */
  @Get('profile')
  @Roles(...DASHBOARD_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: "The signed-in user's profile" })
  @ApiOkResponse({ type: ProfileDto })
  profile(@CurrentAuthInfo() authInfo: AuthInfoDto): Promise<ProfileDto> {
    return this.userProfileService.profile(authInfo);
  }

  /**
   * Any dashboard role - the caller's own login email and display name (D36).
   * Answers the profile as saved, the same shape as `GET user/profile`.
   */
  @Patch('profile')
  @Roles(...DASHBOARD_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: "Change the signed-in user's own name and email" })
  @ApiBody({ type: UpdateProfileDto })
  @ApiOkResponse({ type: ProfileDto })
  updateProfile(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Body() dto: UpdateProfileDto,
  ): Promise<ProfileDto> {
    return this.userProfileService.updateProfile(authInfo, dto);
  }

  /**
   * Any dashboard role - the caller's own password, given the current one
   * (D36). A wrong current password is a 422, never a 401.
   */
  @Post('change-password')
  @Roles(...DASHBOARD_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: "Change the signed-in user's own password" })
  @ApiBody({ type: ChangePasswordDto })
  @ApiOkResponse({ type: ResponseDto })
  async changePassword(
    @CurrentAuthInfo() authInfo: AuthInfoDto,
    @Body() dto: ChangePasswordDto,
  ): Promise<ResponseDto<null>> {
    await this.userProfileService.changePassword(authInfo, dto);
    return new ResponseDto({ status: ResponseStatus.UPDATED });
  }

  /** SUPER_ADMIN and ADMIN only; agents no longer register merchants (D29). */
  @Post('admin/register-merchant')
  @Roles(...MERCHANT_REGISTRAR_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Register a merchant (user + detail + config)' })
  @ApiBody({ type: CreateMerchantDto })
  @ApiCreatedResponse({ type: ResponseDto })
  async registerMerchant(
    @Body() dto: CreateMerchantDto,
  ): Promise<ResponseDto<null>> {
    await this.userService.registerMerchant(dto);
    return new ResponseDto({ status: ResponseStatus.CREATED });
  }

  @Post('admin/register-agent')
  @Roles(...AGENT_ADMIN_ROLES)
  @CheckPolicies()
  @ApiOperation({ summary: 'Register an agent (user + detail + config)' })
  @ApiBody({ type: CreateAgentDto })
  @ApiCreatedResponse({ type: ResponseDto })
  async registerAgent(@Body() dto: CreateAgentDto): Promise<ResponseDto<null>> {
    await this.userService.registerAgent(dto);
    return new ResponseDto({ status: ResponseStatus.CREATED });
  }
}
