import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const SWAGGER_PATH = 'docs';

/**
 * Mounts Swagger UI at /docs and the raw spec at /docs-json.
 * Left out of production builds: the schema is a map of the API's surface and
 * there is no reason to publish it from a live service.
 */
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Service Request & Assignment API')
    .setDescription(
      [
        'Customers create service requests; available providers accept and complete them.',
        '',
        'Sign in through `POST /auth/login` with a seeded account',
        '(`customer1@example.com` or `provider1@example.com`, password `Passw0rd!`),',
        'then paste the `accessToken` into **Authorize**.',
        '',
        'Every failure returns the same error envelope; see `ErrorResponseDto`.',
      ].join('\n'),
    )
    .setVersion('1.0')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description: 'Paste the accessToken returned by POST /auth/login',
    })
    .addTag('auth', 'Login and token introspection')
    .addTag('requests', 'Create, list and move service requests')
    .addTag('providers', 'Provider availability')
    .addTag('health', 'Liveness and readiness')
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    jsonDocumentUrl: `${SWAGGER_PATH}-json`,
    swaggerOptions: {
      // Keep the token across page reloads while trying endpoints.
      persistAuthorization: true,
    },
  });
}
