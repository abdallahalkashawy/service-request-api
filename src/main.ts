import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { setupSwagger, SWAGGER_PATH } from './swagger';

async function bootstrap(): Promise<void> {
  // Guards, the validation pipe and the error filter are registered inside
  // AppModule, so nothing has to be mirrored here or in the tests.
  // bufferLogs holds startup messages until pino is ready to print them.
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  // Every framework log — including Nest's own — now goes through pino.
  app.useLogger(app.get(Logger));

  const config = app.get(ConfigService);
  const isProduction = config.get<string>('NODE_ENV') === 'production';

  if (!isProduction) {
    setupSwagger(app);
  }

  app.enableShutdownHooks();

  const port = config.get<number>('PORT', 3000);
  await app.listen(port);

  const logger = app.get(Logger);
  logger.log(`API listening on http://localhost:${port}`);

  if (!isProduction) {
    logger.log(`API docs at http://localhost:${port}/${SWAGGER_PATH}`);
  }
}

void bootstrap();
