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

describe('Service requests (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  let customer: { id: string; email: string };
  let otherCustomer: { id: string; email: string };
  let provider: { id: string; email: string };
  let otherProvider: { id: string; email: string };
  let unavailableProvider: { id: string; email: string };

  let customerToken: string;
  let otherCustomerToken: string;
  let providerToken: string;
  let otherProviderToken: string;
  let unavailableProviderToken: string;

  const createRequest = async (token: string): Promise<string> => {
    const response = await request(app.getHttpServer())
      .post('/requests')
      .set('Authorization', bearer(token))
      .send({ pickup: PICKUP, destination: DESTINATION })
      .expect(201);

    return (response.body as { id: string }).id;
  };

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDatabase(prisma);

    customer = await createCustomer(prisma, 'customer@test.local');
    otherCustomer = await createCustomer(prisma, 'other-customer@test.local');
    provider = await createProvider(prisma, 'provider@test.local', true);
    otherProvider = await createProvider(
      prisma,
      'other-provider@test.local',
      true,
    );
    unavailableProvider = await createProvider(
      prisma,
      'unavailable@test.local',
      false,
    );

    customerToken = await login(app, customer.email);
    otherCustomerToken = await login(app, otherCustomer.email);
    providerToken = await login(app, provider.email);
    otherProviderToken = await login(app, otherProvider.email);
    unavailableProviderToken = await login(app, unavailableProvider.email);
  });

  afterAll(async () => {
    await resetDatabase(prisma);
    await app.close();
  });

  describe('POST /requests', () => {
    it('creates a pending request owned by the caller', async () => {
      const response = await request(app.getHttpServer())
        .post('/requests')
        .set('Authorization', bearer(customerToken))
        .send({ pickup: PICKUP, destination: DESTINATION })
        .expect(201);

      expect(response.body).toMatchObject({
        customerId: customer.id,
        providerId: null,
        status: 'PENDING',
        pickup: PICKUP,
        destination: DESTINATION,
      });
    });

    it('refuses a provider with 403', async () => {
      await request(app.getHttpServer())
        .post('/requests')
        .set('Authorization', bearer(providerToken))
        .send({ pickup: PICKUP, destination: DESTINATION })
        .expect(403);
    });

    it('rejects out-of-range and malformed coordinates with 400', async () => {
      const bad = [
        {},
        { pickup: PICKUP },
        { pickup: { lat: 91, lng: 0 }, destination: DESTINATION },
        { pickup: { lat: 0, lng: 181 }, destination: DESTINATION },
        { pickup: { lat: '30', lng: 31 }, destination: DESTINATION },
        {
          pickup: { ...PICKUP, altitude: 5 },
          destination: DESTINATION,
        },
      ];

      for (const body of bad) {
        await request(app.getHttpServer())
          .post('/requests')
          .set('Authorization', bearer(customerToken))
          .send(body)
          .expect(400);
      }
    });
  });

  describe('GET /requests', () => {
    it('shows a customer only their own requests', async () => {
      await createRequest(customerToken);
      await createRequest(otherCustomerToken);

      const response = await request(app.getHttpServer())
        .get('/requests')
        .set('Authorization', bearer(customerToken))
        .expect(200);

      const rows = response.body as { customerId: string }[];
      expect(rows).toHaveLength(1);
      expect(rows[0].customerId).toBe(customer.id);
    });

    it('shows a provider the pending queue and their own assignments', async () => {
      const mine = await createRequest(customerToken);
      await createRequest(otherCustomerToken);

      await request(app.getHttpServer())
        .post(`/requests/${mine}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(200);

      const response = await request(app.getHttpServer())
        .get('/requests')
        .set('Authorization', bearer(providerToken))
        .expect(200);

      const rows = response.body as { id: string; status: string }[];
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.id === mine)?.status).toBe('ACCEPTED');
    });

    it('hides the pending queue from an unavailable provider', async () => {
      // The queue carries customers' pickup and destination coordinates, so a
      // provider who is not open for work must not be able to read it.
      await createRequest(customerToken);
      await createRequest(otherCustomerToken);

      const response = await request(app.getHttpServer())
        .get('/requests')
        .set('Authorization', bearer(unavailableProviderToken))
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('hides it from a provider who has just gone unavailable', async () => {
      await createRequest(customerToken);

      await request(app.getHttpServer())
        .get('/requests')
        .set('Authorization', bearer(providerToken))
        .expect(200)
        .expect((response) => expect(response.body).toHaveLength(1));

      await request(app.getHttpServer())
        .patch('/providers/me/availability')
        .set('Authorization', bearer(providerToken))
        .send({ isAvailable: false })
        .expect(200);

      const response = await request(app.getHttpServer())
        .get('/requests')
        .set('Authorization', bearer(providerToken))
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('still shows an unavailable provider their own finished work', async () => {
      const mine = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${mine}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(200);
      await request(app.getHttpServer())
        .post(`/requests/${mine}/complete`)
        .set('Authorization', bearer(providerToken))
        .expect(200);
      await request(app.getHttpServer())
        .patch('/providers/me/availability')
        .set('Authorization', bearer(providerToken))
        .send({ isAvailable: false })
        .expect(200);

      // Someone else's request is pending in the queue; it must stay hidden.
      await createRequest(otherCustomerToken);

      const response = await request(app.getHttpServer())
        .get('/requests')
        .set('Authorization', bearer(providerToken))
        .expect(200);

      const rows = response.body as { id: string; status: string }[];
      expect(rows).toHaveLength(1);
      expect(rows[0].id).toBe(mine);
      expect(rows[0].status).toBe('COMPLETED');
    });

    it('never shows another provider an assignment that is not theirs', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(200);

      const response = await request(app.getHttpServer())
        .get('/requests')
        .set('Authorization', bearer(otherProviderToken))
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('filters by status and validates the filter', async () => {
      await createRequest(customerToken);

      const pending = await request(app.getHttpServer())
        .get('/requests?status=PENDING')
        .set('Authorization', bearer(customerToken))
        .expect(200);
      expect(pending.body).toHaveLength(1);

      const completed = await request(app.getHttpServer())
        .get('/requests?status=COMPLETED')
        .set('Authorization', bearer(customerToken))
        .expect(200);
      expect(completed.body).toEqual([]);

      await request(app.getHttpServer())
        .get('/requests?status=NOPE')
        .set('Authorization', bearer(customerToken))
        .expect(400);

      await request(app.getHttpServer())
        .get('/requests?limit=500')
        .set('Authorization', bearer(customerToken))
        .expect(400);
    });

    it('requires a token', async () => {
      await request(app.getHttpServer()).get('/requests').expect(401);
    });
  });

  describe('POST /requests/:id/accept', () => {
    it('assigns the request to the accepting provider', async () => {
      const id = await createRequest(customerToken);

      const response = await request(app.getHttpServer())
        .post(`/requests/${id}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(200);

      expect(response.body).toMatchObject({
        id,
        providerId: provider.id,
        status: 'ACCEPTED',
      });
      expect((response.body as { acceptedAt: string }).acceptedAt).toEqual(
        expect.any(String),
      );
    });

    it('refuses an unavailable provider with 403', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/accept`)
        .set('Authorization', bearer(unavailableProviderToken))
        .expect(403);

      const stored = await prisma.serviceRequest.findUniqueOrThrow({
        where: { id },
      });
      expect(stored.status).toBe(RequestStatus.PENDING);
      expect(stored.providerId).toBeNull();
    });

    it('refuses a customer with 403', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/accept`)
        .set('Authorization', bearer(customerToken))
        .expect(403);
    });

    it('answers 404 for an unknown id and 400 for a malformed one', async () => {
      await request(app.getHttpServer())
        .post('/requests/99999999-9999-9999-9999-999999999999/accept')
        .set('Authorization', bearer(providerToken))
        .expect(404);

      await request(app.getHttpServer())
        .post('/requests/not-a-uuid/accept')
        .set('Authorization', bearer(providerToken))
        .expect(400);
    });

    // ---- the requirements the brief calls out explicitly ----

    it('lets only one of several simultaneous accepts win', async () => {
      const id = await createRequest(customerToken);

      // Nine more available providers, so every attempt is a different one and
      // the only thing that can stop them is the request already being claimed.
      const contenders = await Promise.all(
        Array.from({ length: 9 }, (_unused, index) =>
          createProvider(prisma, `racer${index}@test.local`, true),
        ),
      );
      const tokens = await Promise.all([
        login(app, provider.email),
        ...contenders.map((contender) => login(app, contender.email)),
      ]);

      const responses = await Promise.all(
        tokens.map((token) =>
          request(app.getHttpServer())
            .post(`/requests/${id}/accept`)
            .set('Authorization', bearer(token)),
        ),
      );

      const accepted = responses.filter((response) => response.status === 200);
      const rejected = responses.filter((response) => response.status === 409);

      expect(accepted).toHaveLength(1);
      expect(rejected).toHaveLength(tokens.length - 1);

      // And the database agrees: one assignment, to the winner.
      const stored = await prisma.serviceRequest.findUniqueOrThrow({
        where: { id },
      });
      expect(stored.status).toBe(RequestStatus.ACCEPTED);
      expect(stored.providerId).toBe(
        (accepted[0].body as { providerId: string }).providerId,
      );
    });

    it('does not duplicate the assignment when the same provider retries', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(200);

      for (let attempt = 0; attempt < 3; attempt += 1) {
        await request(app.getHttpServer())
          .post(`/requests/${id}/accept`)
          .set('Authorization', bearer(providerToken))
          .expect(409);
      }

      const assigned = await prisma.serviceRequest.count({
        where: { providerId: provider.id, status: RequestStatus.ACCEPTED },
      });
      expect(assigned).toBe(1);
    });

    it('stops a provider holding two active requests at once', async () => {
      const first = await createRequest(customerToken);
      const second = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${first}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(200);

      await request(app.getHttpServer())
        .post(`/requests/${second}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(409);

      const active = await prisma.serviceRequest.count({
        where: { providerId: provider.id, status: RequestStatus.ACCEPTED },
      });
      expect(active).toBe(1);
    });

    it('frees the provider once the active request is completed', async () => {
      const first = await createRequest(customerToken);
      const second = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${first}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(200);
      await request(app.getHttpServer())
        .post(`/requests/${first}/complete`)
        .set('Authorization', bearer(providerToken))
        .expect(200);

      await request(app.getHttpServer())
        .post(`/requests/${second}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(200);
    });

    it('refuses to accept a cancelled request', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/cancel`)
        .set('Authorization', bearer(customerToken))
        .expect(200);

      await request(app.getHttpServer())
        .post(`/requests/${id}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(409);
    });
  });

  describe('POST /requests/:id/complete', () => {
    it('is allowed only for the assigned provider', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(200);

      // Another provider must not even learn that it exists.
      await request(app.getHttpServer())
        .post(`/requests/${id}/complete`)
        .set('Authorization', bearer(otherProviderToken))
        .expect(404);

      const response = await request(app.getHttpServer())
        .post(`/requests/${id}/complete`)
        .set('Authorization', bearer(providerToken))
        .expect(200);

      expect(response.body).toMatchObject({ id, status: 'COMPLETED' });
      expect((response.body as { completedAt: string }).completedAt).toEqual(
        expect.any(String),
      );
    });

    it('rejects completing a pending request', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/complete`)
        .set('Authorization', bearer(providerToken))
        .expect(409);
    });

    it('rejects completing twice', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(200);
      await request(app.getHttpServer())
        .post(`/requests/${id}/complete`)
        .set('Authorization', bearer(providerToken))
        .expect(200);
      await request(app.getHttpServer())
        .post(`/requests/${id}/complete`)
        .set('Authorization', bearer(providerToken))
        .expect(409);
    });

    it('refuses a customer with 403', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/complete`)
        .set('Authorization', bearer(customerToken))
        .expect(403);
    });
  });

  describe('POST /requests/:id/cancel', () => {
    it('is allowed only for the requesting customer', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/cancel`)
        .set('Authorization', bearer(otherCustomerToken))
        .expect(404);

      const response = await request(app.getHttpServer())
        .post(`/requests/${id}/cancel`)
        .set('Authorization', bearer(customerToken))
        .expect(200);

      expect(response.body).toMatchObject({ id, status: 'CANCELLED' });
    });

    it('rejects cancelling an accepted request', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/accept`)
        .set('Authorization', bearer(providerToken))
        .expect(200);

      await request(app.getHttpServer())
        .post(`/requests/${id}/cancel`)
        .set('Authorization', bearer(customerToken))
        .expect(409);
    });

    it('rejects cancelling twice', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/cancel`)
        .set('Authorization', bearer(customerToken))
        .expect(200);
      await request(app.getHttpServer())
        .post(`/requests/${id}/cancel`)
        .set('Authorization', bearer(customerToken))
        .expect(409);
    });

    it('refuses a provider with 403', async () => {
      const id = await createRequest(customerToken);

      await request(app.getHttpServer())
        .post(`/requests/${id}/cancel`)
        .set('Authorization', bearer(providerToken))
        .expect(403);
    });
  });
});
