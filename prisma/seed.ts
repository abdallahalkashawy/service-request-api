import { PrismaClient, RequestStatus, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

/** Fixed ids keep README examples and manual testing stable across re-seeds. */
const CUSTOMERS = [
  { id: '11111111-1111-1111-1111-111111111111', email: 'customer1@example.com' },
  { id: '22222222-2222-2222-2222-222222222222', email: 'customer2@example.com' },
];

const PROVIDERS = [
  {
    id: '33333333-3333-3333-3333-333333333333',
    email: 'provider1@example.com',
    isAvailable: true,
  },
  {
    id: '44444444-4444-4444-4444-444444444444',
    email: 'provider2@example.com',
    isAvailable: true,
  },
  {
    id: '55555555-5555-5555-5555-555555555555',
    email: 'provider3@example.com',
    isAvailable: false,
  },
];

const PENDING_REQUESTS = [
  {
    id: 'aaaaaaaa-0000-0000-0000-000000000001',
    customerId: CUSTOMERS[0].id,
    pickupLat: 30.044420,
    pickupLng: 31.235712,
    destinationLat: 30.061212,
    destinationLng: 31.219499,
  },
  {
    id: 'aaaaaaaa-0000-0000-0000-000000000002',
    customerId: CUSTOMERS[1].id,
    pickupLat: 30.013056,
    pickupLng: 31.208853,
    destinationLat: 29.978938,
    destinationLng: 31.134203,
  },
];

/**
 * These accounts share one password that is printed in the README, so the
 * seed must never touch anything but a development or test database. The
 * refusal is unconditional: an override flag would only be something a
 * deploy script could set by accident.
 */
function assertSeedableEnvironment(): void {
  const nodeEnv = process.env.NODE_ENV ?? 'development';

  if (nodeEnv !== 'development' && nodeEnv !== 'test') {
    throw new Error(
      `Refusing to seed with NODE_ENV=${nodeEnv}. The seed writes accounts ` +
        'whose password is published in the README; it is for development ' +
        'and test databases only.',
    );
  }

  const url = process.env.DATABASE_URL ?? '';
  const host = url.replace(/^.*@/, '').replace(/[:/].*$/, '');
  const isLocal = ['localhost', '127.0.0.1', '::1', 'db', 'db-test'].includes(
    host,
  );

  if (host && !isLocal && process.env.ALLOW_REMOTE_SEED !== 'true') {
    throw new Error(
      `Refusing to seed the database at "${host}": it is not local. Set ` +
        'ALLOW_REMOTE_SEED=true if this really is a disposable remote ' +
        'development database.',
    );
  }
}

async function main(): Promise<void> {
  assertSeedableEnvironment();
  const password = process.env.SEED_PASSWORD ?? 'Passw0rd!';
  const passwordHash = await bcrypt.hash(password, 10);

  for (const customer of CUSTOMERS) {
    await prisma.user.upsert({
      where: { id: customer.id },
      update: { email: customer.email, passwordHash, role: Role.CUSTOMER },
      create: {
        id: customer.id,
        email: customer.email,
        passwordHash,
        role: Role.CUSTOMER,
      },
    });
  }

  for (const provider of PROVIDERS) {
    await prisma.user.upsert({
      where: { id: provider.id },
      update: { email: provider.email, passwordHash, role: Role.PROVIDER },
      create: {
        id: provider.id,
        email: provider.email,
        passwordHash,
        role: Role.PROVIDER,
        provider: { create: { isAvailable: provider.isAvailable } },
      },
    });

    await prisma.provider.upsert({
      where: { userId: provider.id },
      update: { isAvailable: provider.isAvailable },
      create: { userId: provider.id, isAvailable: provider.isAvailable },
    });
  }

  for (const request of PENDING_REQUESTS) {
    await prisma.serviceRequest.upsert({
      where: { id: request.id },
      update: {},
      create: { ...request, status: RequestStatus.PENDING },
    });
  }

  console.log(
    [
      'Seed complete.',
      `  customers: ${CUSTOMERS.map((c) => c.email).join(', ')}`,
      `  providers: ${PROVIDERS.map(
        (p) => `${p.email}${p.isAvailable ? '' : ' (unavailable)'}`,
      ).join(', ')}`,
      `  pending requests: ${PENDING_REQUESTS.length}`,
      '  password: value of SEED_PASSWORD in .env',
    ].join('\n'),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
