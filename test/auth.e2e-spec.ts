import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  bearer,
  createCustomer,
  createProvider,
  createTestApp,
  login,
  resetDatabase,
  TEST_PASSWORD,
} from './utils/test-app';

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await createCustomer(prisma, 'customer@test.local');
    await createProvider(prisma, 'provider@test.local');
  });

  afterAll(async () => {
    await resetDatabase(prisma);
    await app.close();
  });

  describe('POST /auth/login', () => {
    it('returns a token for valid credentials', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'provider@test.local', password: TEST_PASSWORD })
        .expect(200);

      const body = response.body as {
        accessToken: string;
        tokenType: string;
        user: { email: string; role: string };
      };

      expect(body.accessToken).toEqual(expect.any(String));
      expect(body.tokenType).toBe('Bearer');
      expect(body.user).toMatchObject({
        email: 'provider@test.local',
        role: 'PROVIDER',
      });
    });

    it('never returns the password hash', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'provider@test.local', password: TEST_PASSWORD })
        .expect(200);

      expect(JSON.stringify(response.body)).not.toContain('passwordHash');
      expect(JSON.stringify(response.body)).not.toContain('$2');
    });

    it('rejects a wrong password with 401', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'provider@test.local', password: 'wrong-password' })
        .expect(401);
    });

    it('rejects an unknown account with the same 401 and message', async () => {
      const unknown = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'nobody@test.local', password: TEST_PASSWORD })
        .expect(401);

      const wrongPassword = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'provider@test.local', password: 'wrong-password' })
        .expect(401);

      // Identical answers (bar the timestamp): the API does not reveal which
      // accounts exist.
      const withoutTimestamp = (body: unknown): Record<string, unknown> => {
        const rest = { ...(body as Record<string, unknown>) };
        delete rest.timestamp;

        return rest;
      };

      expect(withoutTimestamp(unknown.body)).toEqual(
        withoutTimestamp(wrongPassword.body),
      );
    });

    it('rejects a malformed email with 400', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'not-an-email', password: TEST_PASSWORD })
        .expect(400);
    });

    it('rejects unknown properties with 400', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'provider@test.local',
          password: TEST_PASSWORD,
          role: 'ADMIN',
        })
        .expect(400);
    });
  });

  describe('JwtAuthGuard', () => {
    it('rejects a request with no token', async () => {
      await request(app.getHttpServer()).get('/auth/me').expect(401);
    });

    it('rejects a malformed token', async () => {
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', bearer('not-a-real-token'))
        .expect(401);
    });

    it('rejects a token sent with the wrong scheme', async () => {
      const token = await login(app, 'provider@test.local');

      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Token ${token}`)
        .expect(401);
    });

    it('accepts a valid token and identifies the caller', async () => {
      const token = await login(app, 'customer@test.local');

      const response = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', bearer(token))
        .expect(200);

      expect(response.body).toMatchObject({
        email: 'customer@test.local',
        role: 'CUSTOMER',
      });
    });

    it('leaves health endpoints public', async () => {
      await request(app.getHttpServer()).get('/health/live').expect(200);
    });
  });
});
