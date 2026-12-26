import { NodeEnv, validateEnv } from './env.validation';

const validEnv = {
  NODE_ENV: 'test',
  PORT: '3000',
  DATABASE_URL: 'postgresql://sra:sra@localhost:5432/sra?schema=public',
  JWT_SECRET: 'a-sufficiently-long-test-secret',
  JWT_EXPIRES_IN: '1h',
};

describe('validateEnv', () => {
  it('accepts a valid environment and coerces PORT to a number', () => {
    const result = validateEnv(validEnv);

    expect(result.PORT).toBe(3000);
    expect(result.NODE_ENV).toBe(NodeEnv.Test);
  });

  it('rejects a missing DATABASE_URL', () => {
    const withoutUrl: Record<string, string> = { ...validEnv };
    delete withoutUrl.DATABASE_URL;

    expect(() => validateEnv(withoutUrl)).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('rejects a short JWT_SECRET', () => {
    expect(() => validateEnv({ ...validEnv, JWT_SECRET: 'short' })).toThrow(
      /JWT_SECRET must be at least 16 characters long/,
    );
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ ...validEnv, NODE_ENV: 'staging' })).toThrow(
      /Invalid environment configuration/,
    );
  });
});
