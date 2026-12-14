import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MinLength } from 'class-validator';

/** `POST user/change-password`: the caller changes their own password (D36). */
export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  currentPassword: string;

  /**
   * 8 is the floor for every role, the minimum agents and merchants are
   * registered with. SUPER_ADMIN and ADMIN are held to 16 by the service,
   * which knows the caller's role: see `selfServicePasswordMinLength`.
   */
  @ApiProperty({
    minLength: 8,
    description:
      'At least 16 characters for SUPER_ADMIN and ADMIN, 8 otherwise',
  })
  @IsString()
  @MinLength(8)
  newPassword: string;
}
