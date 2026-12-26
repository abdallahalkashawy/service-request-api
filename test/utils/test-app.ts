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

/** Empties every table. Order respects the foreign keys. */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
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
