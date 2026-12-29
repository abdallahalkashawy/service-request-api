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

const PICKUP = { lat: 30.04442, lng: 31.235712 };
const DESTINATION = { lat: 30.061212, lng: 31.219499 };

/**
 * The invariant under test is one that lives across two tables:
 *
 *   a provider who holds an ACCEPTED request must be available.
 *
 * Neither the partial unique index nor the CHECK constraint can see it — an
 * index covers one table and a CHECK covers one row — so it is held by taking
 * a FOR UPDATE lock on the provider's row in both code paths. Before that lock
 * existed, the first test here failed on every single run.
 */
describe('Concurrency across availability and assignment (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  let customer: { id: string; email: string };
  let provider: { id: string; email: string };
  let customerToken: string;
  let providerToken: string;

  const createRequest = async (): Promise<string> => {
    const response = await request(app.getHttpServer())
      .post('/requests')
      .set('Authorization', bearer(customerToken))
      .send({ pickup: PICKUP, destination: DESTINATION })
      .expect(201);

    return (response.body as { id: string }).id;
  };

  const acceptRequest = (id: string): request.Test =>
    request(app.getHttpServer())
      .post(`/requests/${id}/accept`)
      .set('Authorization', bearer(providerToken));

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);

    customer = await createCustomer(prisma, 'customer@test.local');
    provider = await createProvider(prisma, 'provider@test.local', true);

    [customerToken, providerToken] = await Promise.all([
      login(app, customer.email),
      login(app, provider.email),
    ]);
  });

  describe('going unavailable while accepting', () => {
    it('never leaves an unavailable provider holding an active request', async () => {
      // Repeated, because a race that only shows up sometimes is still a race.
      for (let attempt = 0; attempt < 10; attempt++) {
        await prisma.serviceRequest.deleteMany();
        await prisma.provider.update({
          where: { userId: provider.id },
          data: { isAvailable: true },
        });

        const id = await createRequest();

        // Fired together, from one tick.
        const [accept, availability] = await Promise.all([
          acceptRequest(id),
          request(app.getHttpServer())
            .patch('/providers/me/availability')
            .set('Authorization', bearer(providerToken))
            .send({ isAvailable: false }),
        ]);

        const row = await prisma.provider.findUniqueOrThrow({
          where: { userId: provider.id },
        });
        const held = await prisma.serviceRequest.count({
          where: { providerId: provider.id, status: RequestStatus.ACCEPTED },
        });

        // The invariant itself, whichever side won the lock.
        expect(row.isAvailable || held === 0).toBe(true);

        // And the two outcomes have to agree with each other.
        if (accept.status === 200) {
          expect(held).toBe(1);
          expect(row.isAvailable).toBe(true);
          expect(availability.status).toBe(403);
        } else {
          expect(held).toBe(0);
          expect(row.isAvailable).toBe(false);
          expect(accept.status).toBe(403);
          expect(availability.status).toBe(200);

          const untouched = await prisma.serviceRequest.findUniqueOrThrow({
            where: { id },
          });
          expect(untouched.status).toBe(RequestStatus.PENDING);
          expect(untouched.providerId).toBeNull();
        }
      }
    });
  });

  describe('one provider accepting two different requests at once', () => {
    it('ends with exactly one assignment, not two', async () => {
      const [first, second] = await Promise.all([
        createRequest(),
        createRequest(),
      ]);

      const responses = await Promise.all([
        acceptRequest(first),
        acceptRequest(second),
      ]);

      const statuses = responses.map((response) => response.status).sort();
      expect(statuses).toEqual([200, 409]);

      const loser = responses.find((response) => response.status === 409);
      expect((loser?.body as { message: string }).message).toContain(
        'active request',
      );

      const held = await prisma.serviceRequest.count({
        where: { providerId: provider.id, status: RequestStatus.ACCEPTED },
      });
      expect(held).toBe(1);

      // The one that lost must be untouched, not half-assigned.
      const pending = await prisma.serviceRequest.count({
        where: { status: RequestStatus.PENDING, providerId: null },
      });
      expect(pending).toBe(1);
    });
  });
});
