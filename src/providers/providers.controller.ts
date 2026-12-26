import { Body, Controller, Get, Patch } from '@nestjs/common';
import { Role } from '@prisma/client';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiErrorResponses } from '../common/decorators/api-error-responses.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { AvailabilityResponseDto } from './dto/availability-response.dto';
import { UpdateAvailabilityDto } from './dto/update-availability.dto';
import { AvailabilityView, ProvidersService } from './providers.service';

@ApiTags('providers')
@ApiBearerAuth()
@Controller('providers')
@Roles(Role.PROVIDER)
export class ProvidersController {
  constructor(private readonly providersService: ProvidersService) {}

  @Get('me/availability')
  @ApiOperation({ summary: "Read the calling provider's availability" })
  @ApiOkResponse({ type: AvailabilityResponseDto })
  @ApiErrorResponses(401, 403)
  getMyAvailability(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AvailabilityView> {
    return this.providersService.getAvailability(user.id);
  }

  @Patch('me/availability')
  @ApiOperation({
    summary: "Set the calling provider's availability",
    description:
      'Going unavailable is refused while the provider holds an active request.',
  })
  @ApiOkResponse({ type: AvailabilityResponseDto })
  @ApiErrorResponses(400, 401, 403)
  updateMyAvailability(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateAvailabilityDto,
  ): Promise<AvailabilityView> {
    return this.providersService.setAvailability(user.id, dto.isAvailable);
  }
}
