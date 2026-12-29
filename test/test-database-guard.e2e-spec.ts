import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as dotenv from 'dotenv';
import { assertTestDatabase } from './utils/test-app';

/**
 * The guard that stands between `npm run test:e2e` and somebody's data. It
 * earned these tests: an earlier version checked only that the database name
 * contained "test", and the suite still truncated the development database,
 * because DATABASE_URL was never what the config said it was.
 *
 * Demonstrating it by hand is impossible now — setup-env.ts corrects a
 * deliberately wrong DATABASE_URL before the guard ever sees it — so the
 * checks are driven directly instead.
 */
describe('assertTestDatabase', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  const TEST_URL = 'postgresql://sra:pw@localhost:5433/sra_test?schema=public';

  it('accepts a local database whose name says test', () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = TEST_URL;

    expect(assertTestDatabase()).toBe('sra_test');
  });

  it('refuses to run when NODE_ENV is not test', () => {
    process.env.NODE_ENV = 'development';
    process.env.DATABASE_URL = TEST_URL;

    expect(() => assertTestDatabase()).toThrow(/NODE_ENV is "development"/);
  });

  it('refuses a database whose name does not contain test', () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL =
      'postgresql://sra:pw@localhost:5432/production_data';

    expect(() => assertTestDatabase()).toThrow(/does not contain "test"/);
  });

  it('refuses the development database from .env, whatever it is named', () => {
    const devEnvPath = resolve(process.cwd(), '.env');

    if (!existsSync(devEnvPath)) {
      return; // nothing to collide with, e.g. on CI
    }

    const devUrl = dotenv.parse(readFileSync(devEnvPath)).DATABASE_URL;
    if (!devUrl) {
      return;
    }

    process.env.NODE_ENV = 'test';
    // Even with "test" in the name, being the .env URL is disqualifying.
    process.env.DATABASE_URL = devUrl;

    expect(() => assertTestDatabase()).toThrow(
      /the development database|does not contain "test"/,
    );
  });

  it('refuses a remote host unless it is opted into explicitly', () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL =
      'postgresql://sra:pw@db.example.com:5432/sra_test';
    delete process.env.ALLOW_REMOTE_TEST_DB;

    expect(() => assertTestDatabase()).toThrow(/is not local/);

    process.env.ALLOW_REMOTE_TEST_DB = 'true';
    expect(assertTestDatabase()).toBe('sra_test');
  });

  it('keeps the password out of the message it throws', () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL =
      'postgresql://sra:sup3rs3cret@localhost:5432/customer_data';

    expect(() => assertTestDatabase()).toThrow(/:\*\*\*@/);
    expect(() => assertTestDatabase()).not.toThrow(/sup3rs3cret/);
  });
});
