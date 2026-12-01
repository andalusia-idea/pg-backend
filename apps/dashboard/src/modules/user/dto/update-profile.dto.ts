import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';

/**
 * `PATCH user/profile`: the caller changes their own login email and display
 * name (D36). Nothing else; phone, address and bank details stay on the
 * admin-facing update routes.
 *
 * The frontend always sends both fields, even when only one changed. The
 * email's uniqueness is therefore checked in the service, against every user
 * except the caller: `@EmailUnique()` would refuse the caller's own address.
 */
export class UpdateProfileDto {
  /**
   * One wire field for the role's display name: `AdminDetail.fullname`,
   * `AgentDetail.fullname` or `MerchantDetail.businessName`, all 100 wide.
   */
  @ApiProperty({ maxLength: 100 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  /** `User.email`, 255 wide. */
  @ApiProperty({ maxLength: 255, example: 'merchant@manapay.id' })
  @IsString()
  @IsNotEmpty()
  @IsEmail()
  @MaxLength(255)
  email: string;
}
