import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('Health (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health/live reports the process is up', async () => {
    const response = await request(app.getHttpServer()).get('/health/live');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('GET /health reports database connectivity', async () => {
    const response = await request(app.getHttpServer()).get('/health');

    // 200 when Postgres answers, 503 when it does not — either way the
    // check must report on the "database" indicator.
    expect([200, 503]).toContain(response.status);

    const body = response.body as { details?: Record<string, unknown> };
    expect(body.details).toHaveProperty('database');
  });
});
