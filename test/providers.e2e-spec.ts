import { INestApplication } from '@nestjs/common';
import { RequestStatus } from '@prisma/client';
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
} from './utils/test-app';

describe('Provider availability (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let providerId: string;
  let customerId: string;
  let providerToken: string;
  let customerToken: string;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    ({ id: providerId } = await createProvider(
      prisma,
      'provider@test.local',
      false,
    ));
    ({ id: customerId } = await createCustomer(prisma, 'customer@test.local'));
    providerToken = await login(app, 'provider@test.local');
    customerToken = await login(app, 'customer@test.local');
  });

  afterAll(async () => {
    await resetDatabase(prisma);
    await app.close();
  });

  it('lets a provider go available and reports it back', async () => {
    const response = await request(app.getHttpServer())
      .patch('/providers/me/availability')
      .set('Authorization', bearer(providerToken))
      .send({ isAvailable: true })
      .expect(200);

    expect(response.body).toMatchObject({ providerId, isAvailable: true });

    const stored = await prisma.provider.findUniqueOrThrow({
      where: { userId: providerId },
    });
    expect(stored.isAvailable).toBe(true);
  });

  it('requires authentication', async () => {
    await request(app.getHttpServer())
      .patch('/providers/me/availability')
      .send({ isAvailable: true })
      .expect(401);
  });

  it('refuses a customer with 403', async () => {
    await request(app.getHttpServer())
      .patch('/providers/me/availability')
      .set('Authorization', bearer(customerToken))
      .send({ isAvailable: true })
      .expect(403);

    const stored = await prisma.provider.findUniqueOrThrow({
      where: { userId: providerId },
    });
    expect(stored.isAvailable).toBe(false);
  });

  it('rejects a non-boolean value with 400', async () => {
    await request(app.getHttpServer())
      .patch('/providers/me/availability')
      .set('Authorization', bearer(providerToken))
      .send({ isAvailable: 'yes' })
      .expect(400);
  });

  it('rejects an empty body with 400', async () => {
    await request(app.getHttpServer())
      .patch('/providers/me/availability')
      .set('Authorization', bearer(providerToken))
      .send({})
      .expect(400);
  });

  it('rejects unknown properties with 400', async () => {
    await request(app.getHttpServer())
      .patch('/providers/me/availability')
      .set('Authorization', bearer(providerToken))
      .send({ isAvailable: true, userId: customerId })
      .expect(400);
  });

  it('only ever changes the calling provider', async () => {
    const other = await createProvider(prisma, 'other@test.local', false);

    await request(app.getHttpServer())
      .patch('/providers/me/availability')
      .set('Authorization', bearer(providerToken))
      .send({ isAvailable: true })
      .expect(200);

    const stored = await prisma.provider.findUniqueOrThrow({
      where: { userId: other.id },
    });
    expect(stored.isAvailable).toBe(false);
  });

  it('refuses to go unavailable while holding an active request', async () => {
    await prisma.serviceRequest.create({
      data: {
        customerId,
        providerId,
        status: RequestStatus.ACCEPTED,
        acceptedAt: new Date(),
        pickupLat: 30.0,
        pickupLng: 31.0,
        destinationLat: 30.1,
        destinationLng: 31.1,
      },
    });

    await request(app.getHttpServer())
      .patch('/providers/me/availability')
      .set('Authorization', bearer(providerToken))
      .send({ isAvailable: false })
      .expect(403);
  });

  it('allows going unavailable once no request is active', async () => {
    await prisma.serviceRequest.create({
      data: {
        customerId,
        providerId,
        status: RequestStatus.COMPLETED,
        acceptedAt: new Date(),
        completedAt: new Date(),
        pickupLat: 30.0,
        pickupLng: 31.0,
        destinationLat: 30.1,
        destinationLng: 31.1,
      },
    });

    await request(app.getHttpServer())
      .patch('/providers/me/availability')
      .set('Authorization', bearer(providerToken))
      .send({ isAvailable: false })
      .expect(200);
  });
});
