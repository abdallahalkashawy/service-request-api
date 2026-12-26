import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'provider1@example.com', format: 'email' })
  @IsEmail({}, { message: 'email must be a valid email address' })
  email!: string;

  @ApiProperty({ example: 'Passw0rd!', writeOnly: true })
  @IsString()
  @MinLength(1, { message: 'password must not be empty' })
  password!: string;
}
