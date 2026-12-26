import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ApiErrorResponses } from '../common/decorators/api-error-responses.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { CreateServiceRequestDto } from './dto/create-service-request.dto';
import { ListRequestsDto } from './dto/list-requests.dto';
import { ServiceRequestResponseDto } from './dto/service-request-response.dto';
import { RequestsService } from './requests.service';
import { ServiceRequestView } from './service-request.view';

@ApiTags('requests')
@ApiBearerAuth()
@Controller('requests')
export class RequestsController {
  constructor(private readonly requestsService: RequestsService) {}

  @Post()
  @Roles(Role.CUSTOMER)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a service request (customers only)' })
  @ApiCreatedResponse({ type: ServiceRequestResponseDto })
  @ApiErrorResponses(400, 401, 403)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateServiceRequestDto,
  ): Promise<ServiceRequestView> {
    return this.requestsService.create(user.id, dto);
  }

  /** Customers see their own requests; providers see theirs plus the open queue. */
  @Get()
  @ApiOperation({
    summary: 'List the requests the caller may see',
    description:
      'A customer sees only their own requests. A provider sees requests assigned to them plus the open PENDING queue.',
  })
  @ApiOkResponse({ type: [ServiceRequestResponseDto] })
  @ApiErrorResponses(400, 401)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListRequestsDto,
  ): Promise<ServiceRequestView[]> {
    return this.requestsService.listFor(user, query);
  }

  @Post(':id/accept')
  @ApiParam({ name: 'id', format: 'uuid', description: 'Service request id' })
  @Roles(Role.PROVIDER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Accept a pending request',
    description:
      'Only one provider can win. The claim is a single conditional UPDATE, and a partial unique index stops a provider holding two active requests; losers get 409.',
  })
  @ApiOkResponse({ type: ServiceRequestResponseDto })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  accept(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ServiceRequestView> {
    return this.requestsService.accept(id, user.id);
  }

  @Post(':id/complete')
  @ApiParam({ name: 'id', format: 'uuid', description: 'Service request id' })
  @Roles(Role.PROVIDER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Complete an accepted request (assigned provider only)',
  })
  @ApiOkResponse({ type: ServiceRequestResponseDto })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ServiceRequestView> {
    return this.requestsService.complete(id, user.id);
  }

  @Post(':id/cancel')
  @ApiParam({ name: 'id', format: 'uuid', description: 'Service request id' })
  @Roles(Role.CUSTOMER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel a pending request (requesting customer only)',
  })
  @ApiOkResponse({ type: ServiceRequestResponseDto })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ServiceRequestView> {
    return this.requestsService.cancel(id, user.id);
  }
}
