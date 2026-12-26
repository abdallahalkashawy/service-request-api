import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { setupSwagger } from '../src/swagger';
import { createTestApp } from './utils/test-app';

/**
 * The OpenAPI document is built from decorators at runtime, so a broken
 * annotation only shows when something asks for the spec. This does.
 */
describe('OpenAPI document (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    ({ app } = await createTestApp({ configure: setupSwagger }));
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves a spec covering every endpoint', async () => {
    const response = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);

    const spec = response.body as {
      openapi: string;
      paths: Record<string, Record<string, unknown>>;
      components: { securitySchemes: Record<string, unknown> };
    };

    expect(spec.openapi).toMatch(/^3\./);
    expect(Object.keys(spec.paths).sort()).toEqual([
      '/auth/login',
      '/auth/me',
      '/health',
      '/health/live',
      '/providers/me/availability',
      '/requests',
      '/requests/{id}/accept',
      '/requests/{id}/cancel',
      '/requests/{id}/complete',
    ]);
    expect(spec.components.securitySchemes).toHaveProperty('bearer');
  });

  it('documents the shared error envelope on the accept endpoint', async () => {
    const response = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);

    const spec = response.body as {
      paths: Record<
        string,
        Record<string, { responses: Record<string, unknown> }>
      >;
    };

    const accept = spec.paths['/requests/{id}/accept'].post;

    expect(Object.keys(accept.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '403',
      '404',
      '409',
    ]);
  });
});
