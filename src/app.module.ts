import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { AuthModule } from './auth/auth.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { validateEnv } from './config/env.validation';
import { loggerFactory } from './config/logger.config';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProvidersModule } from './providers/providers.module';
import { RequestsModule } from './requests/requests.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // Jest sets NODE_ENV=test, so e2e runs pick up .env.test when present.
      // Variables already in the environment always win over these files.
      envFilePath:
        process.env.NODE_ENV === 'test' ? ['.env.test', '.env'] : ['.env'],
      validate: validateEnv,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: loggerFactory,
    }),
    PrismaModule,
    AuthModule,
    ProvidersModule,
    RequestsModule,
    HealthModule,
  ],
  providers: [
    // Guards, pipes and the error filter are declared here rather than in
    // main.ts so that tests booting AppModule get exactly the same behaviour.
    //
    // Guard order matters: authenticate, then check the role.
    // Every route is protected unless it is marked @Public().
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        // Strip unknown properties and reject payloads that carry them.
        whitelist: true,
        forbidNonWhitelisted: true,
        // Turn plain JSON into DTO instances.
        transform: true,
        // No implicit conversion: with it on, {"isAvailable": "yes"} would be
        // coerced to `true` and slip past @IsBoolean(). DTOs that genuinely
        // need coercion declare @Type(() => Number).
      }),
    },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
