import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setupSwagger, SWAGGER_PATH } from './swagger';

async function bootstrap(): Promise<void> {
  // Guards, the validation pipe and the error filter are registered inside
  // AppModule, so nothing has to be mirrored here or in the tests.
  const app = await NestFactory.create(AppModule);

  const config = app.get(ConfigService);
  const isProduction = config.get<string>('NODE_ENV') === 'production';

  if (!isProduction) {
    setupSwagger(app);
  }

  app.enableShutdownHooks();

  const port = config.get<number>('PORT', 3000);
  await app.listen(port);

  console.log(`API listening on http://localhost:${port}`);

  if (!isProduction) {
    console.log(`API docs at http://localhost:${port}/${SWAGGER_PATH}`);
  }
}

void bootstrap();
