import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestApp } from './utils/test-app';

/**
 * The logger itself is deliberately silent during tests, so these cover the
 * part of it that is observable from outside: request correlation.
 */
describe('Request correlation (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    ({ app } = await createTestApp());
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns a request id the caller can quote when reporting a problem', async () => {
    const response = await request(app.getHttpServer()).get('/health/live');

    expect(response.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it('keeps an upstream request id so a trace survives across services', async () => {
    const response = await request(app.getHttpServer())
      .get('/health/live')
      .set('x-request-id', 'trace-from-the-gateway');

    expect(response.headers['x-request-id']).toBe('trace-from-the-gateway');
  });

  it('gives each request its own id', async () => {
    const [first, second] = await Promise.all([
      request(app.getHttpServer()).get('/health/live'),
      request(app.getHttpServer()).get('/health/live'),
    ]);

    expect(first.headers['x-request-id']).not.toBe(
      second.headers['x-request-id'],
    );
  });
});
