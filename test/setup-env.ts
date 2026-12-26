import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as dotenv from 'dotenv';

/**
 * Runs before anything else in a Jest worker — crucially, before
 * `@prisma/client` is imported.
 *
 * Why this file exists: importing @prisma/client loads `.env` by itself, which
 * puts the DEVELOPMENT database URL into process.env. @nestjs/config then
 * refuses to overwrite a variable that is already set, so `.env.test` was
 * silently ignored and the e2e suite — which truncates tables — ran against the
 * development database.
 *
 * Precedence, highest first:
 *   1. A variable set deliberately in the environment (CI, or `FOO=bar npm t`)
 *   2. .env.test
 *   3. .env
 *
 * Telling 1 from 3 is the whole trick: a value that is merely echoing `.env` is
 * treated as "not deliberate" and may be overridden by `.env.test`.
 */
function loadTestEnv(): void {
  const testEnvPath = resolve(process.cwd(), '.env.test');

  if (!existsSync(testEnvPath)) {
    return;
  }

  const devEnvPath = resolve(process.cwd(), '.env');
  const devEnv = existsSync(devEnvPath)
    ? dotenv.parse(readFileSync(devEnvPath))
    : {};

  const testEnv = dotenv.parse(readFileSync(testEnvPath));

  for (const [key, value] of Object.entries(testEnv)) {
    const current = process.env[key];
    const cameFromDotEnv = current !== undefined && current === devEnv[key];

    if (current === undefined || cameFromDotEnv) {
      process.env[key] = value;
    }
  }
}

loadTestEnv();
