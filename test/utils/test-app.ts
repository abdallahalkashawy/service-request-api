import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as dotenv from 'dotenv';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';

export const TEST_PASSWORD = 'Passw0rd!';

export interface TestContext {
  app: INestApplication<App>;
  prisma: PrismaService;
}

/**
 * Boots the real application (guards, pipes, filter and all) against the
 * database in DATABASE_URL. The test reuses the app's own PrismaService, so a
 * run needs a single database connection.
 */
export interface CreateTestAppOptions {
  /** Runs against the app before init(), e.g. to mount Swagger routes. */
  configure?: (app: INestApplication<App>) => void;
}

export async function createTestApp(
  options: CreateTestAppOptions = {},
): Promise<TestContext> {
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  // Guards, the validation pipe and the error filter come from AppModule, so
  // the application under test behaves exactly like the one in production.
  const app = moduleFixture.createNestApplication<INestApplication<App>>();

  // Anything that registers routes has to run before init().
  options.configure?.(app);

  await app.init();

  return { app, prisma: app.get(PrismaService) };
}

/**
 * Refuses to touch anything but a test database.
 *
 * This is not paranoia: `@prisma/client` loads `.env` on import, which once
 * made the suite run against the development database and truncate it. The
 * env override in `test/setup-env.ts` fixes the cause; this is the seatbelt.
 */
export function assertTestDatabase(): string {
  const url = process.env.DATABASE_URL ?? '';
  const database = url.split('/').pop()?.split('?')[0] ?? '';
  const refuse = (why: string): never => {
    throw new Error(
      `Refusing to wipe the database at "${url.replace(/:[^:@/]*@/, ':***@')}": ` +
        `${why} Copy .env.test.example to .env.test and run ` +
        '`npm run db:test:init`.',
    );
  };

  // 1. The suite must know it is the suite.
  if (process.env.NODE_ENV !== 'test') {
    refuse(`NODE_ENV is "${process.env.NODE_ENV ?? 'unset'}", not "test".`);
  }

  // 2. The database has to be named like a test database.
  if (!/test/i.test(database)) {
    refuse(`the database name "${database}" does not contain "test".`);
  }

  // 3. It must not be the development database. This is the check that would
  //    have caught the bug that started all this: @prisma/client loads .env on
  //    import, so DATABASE_URL silently pointed at development.
  const devUrl = readDevDatabaseUrl();
  if (devUrl && devUrl === url) {
    refuse('it is the DATABASE_URL from .env, the development database.');
  }

  // 4. Remote hosts need saying so out loud.
  const host = url.replace(/^.*@/, '').replace(/[:/].*$/, '');
  const isLocal = ['localhost', '127.0.0.1', '::1', 'db-test', 'db'].includes(
    host,
  );
  if (host && !isLocal && process.env.ALLOW_REMOTE_TEST_DB !== 'true') {
    refuse(
      `the host "${host}" is not local. Set ALLOW_REMOTE_TEST_DB=true if ` +
        'this really is a disposable database.',
    );
  }

  return database;
}

/** The DATABASE_URL in .env, if there is one, read without touching env. */
function readDevDatabaseUrl(): string | undefined {
  const devEnvPath = resolve(process.cwd(), '.env');

  if (!existsSync(devEnvPath)) {
    return undefined;
  }

  return dotenv.parse(readFileSync(devEnvPath)).DATABASE_URL;
}

/** Empties every table. Order respects the foreign keys. */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  assertTestDatabase();

  await prisma.serviceRequest.deleteMany();
  await prisma.provider.deleteMany();
  await prisma.user.deleteMany();
}

export async function createCustomer(
  prisma: PrismaService,
  email: string,
): Promise<{ id: string; email: string }> {
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(TEST_PASSWORD, 4),
      role: Role.CUSTOMER,
    },
  });

  return { id: user.id, email: user.email };
}

export async function createProvider(
  prisma: PrismaService,
  email: string,
  isAvailable = true,
): Promise<{ id: string; email: string }> {
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(TEST_PASSWORD, 4),
      role: Role.PROVIDER,
      provider: { create: { isAvailable } },
    },
  });

  return { id: user.id, email: user.email };
}

export async function login(
  app: INestApplication<App>,
  email: string,
  password: string = TEST_PASSWORD,
): Promise<string> {
  const response = await request(app.getHttpServer())
    .post('/auth/login')
    .send({ email, password })
    .expect(200);

  return (response.body as { accessToken: string }).accessToken;
}

export const bearer = (token: string): string => `Bearer ${token}`;
