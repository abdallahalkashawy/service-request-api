import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  bearer,
  createCustomer,
  createTestApp,
  login,
  resetDatabase,
} from './utils/test-app';

/** Every failure answers with the same envelope, whatever produced it. */
describe('Error shape (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    await resetDatabase(prisma);
    await createCustomer(prisma, 'customer@test.local');
    token = await login(app, 'customer@test.local');
  });

  afterAll(async () => {
    await resetDatabase(prisma);
    await app.close();
  });

  const expectEnvelope = (
    body: unknown,
    status: number,
    error: string,
    path: string,
    method: string,
  ): void => {
    const envelope: Record<string, unknown> = {
      statusCode: status,
      error,
      message: expect.any(String),
      path,
      method,
      timestamp: expect.any(String),
    };

    expect(body).toMatchObject(envelope);
  };

  it('uses the envelope for 401', async () => {
    const response = await request(app.getHttpServer())
      .get('/requests')
      .expect(401);

    expectEnvelope(response.body, 401, 'Unauthorized', '/requests', 'GET');
  });

  it('uses the envelope for 403', async () => {
    const response = await request(app.getHttpServer())
      .get('/providers/me/availability')
      .set('Authorization', bearer(token))
      .expect(403);

    expectEnvelope(
      response.body,
      403,
      'Forbidden',
      '/providers/me/availability',
      'GET',
    );
  });

  it('uses the envelope for 404, including unknown routes', async () => {
    const response = await request(app.getHttpServer())
      .get('/does-not-exist')
      .set('Authorization', bearer(token))
      .expect(404);

    expectEnvelope(response.body, 404, 'Not Found', '/does-not-exist', 'GET');
  });

  it('lists field errors under details on 400', async () => {
    const response = await request(app.getHttpServer())
      .post('/requests')
      .set('Authorization', bearer(token))
      .send({ pickup: { lat: 500, lng: 0 } })
      .expect(400);

    expectEnvelope(response.body, 400, 'Bad Request', '/requests', 'POST');

    const body = response.body as { message: string; details: string[] };
    expect(body.message).toBe('Request validation failed');
    expect(body.details.length).toBeGreaterThan(0);
    expect(body.details.join(' ')).toContain('pickup.lat');
  });

  it('never leaks a stack trace or SQL', async () => {
    const response = await request(app.getHttpServer())
      .post('/requests')
      .set('Authorization', bearer(token))
      .send({ pickup: { lat: 'x', lng: 0 }, destination: { lat: 0, lng: 0 } })
      .expect(400);

    const serialized = JSON.stringify(response.body);

    // No stack frames, no internals, no SQL.
    expect(serialized).not.toMatch(/\s+at\s+\S+[:(]/);
    expect(serialized).not.toContain('node_modules');
    expect(serialized).not.toContain('PrismaClient');
    expect(serialized).not.toMatch(/\b(SELECT|UPDATE|INSERT|DELETE)\b/);
  });
});
