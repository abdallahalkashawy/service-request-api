import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiErrorResponses } from '../common/decorators/api-error-responses.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { AuthService } from './auth.service';
import {
  AuthenticatedUserDto,
  LoginResponseDto,
} from './dto/login-response.dto';
import { LoginDto } from './dto/login.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Authenticate a seeded test user',
    description:
      'Returns a JWT. An unknown email and a wrong password give the same 401.',
  })
  @ApiOkResponse({ type: LoginResponseDto })
  @ApiErrorResponses(400, 401)
  login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }

  /** Handy for checking a token: returns whoever the token belongs to. */
  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Identify the holder of the bearer token' })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  @ApiErrorResponses(401)
  me(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }
}
