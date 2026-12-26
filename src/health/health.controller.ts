import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator';
import { PrismaHealthIndicator } from './prisma.health';

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaHealth: PrismaHealthIndicator,
  ) {}

  /** Liveness: the process is up. */
  @Get('live')
  @ApiOperation({ summary: 'Liveness — the process is up' })
  live() {
    return { status: 'ok' };
  }

  /** Readiness: the process is up and Postgres answers. */
  @Get()
  @ApiOperation({
    summary: 'Readiness — the process is up and PostgreSQL answers',
    description: '503 with details.database.status = "down" when it does not.',
  })
  @HealthCheck()
  check() {
    return this.health.check([() => this.prismaHealth.pingCheck('database')]);
  }
}
