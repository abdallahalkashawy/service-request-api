// Must come first: globalSetup runs before Jest's setupFiles, so .env.test is
// not loaded yet and the guard would read an empty DATABASE_URL.
import './setup-env';
import { assertTestDatabase } from './utils/test-app';

/**
 * Runs once, before any test file. The same check also guards every
 * resetDatabase call, but failing here means a misconfigured run stops before
 * it has touched a single row rather than part-way through the suite.
 */
export default function globalSetup(): void {
  const database = assertTestDatabase();

  console.log(`\n  e2e suite running against database "${database}"\n`);
}
