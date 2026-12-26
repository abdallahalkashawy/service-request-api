import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Params } from 'nestjs-pino';

/** Endpoints whose success logs are noise: probes and docs. */
const UNLOGGED_PATHS = ['/health', '/health/live', '/docs', '/docs-json'];

/**
 * Never let a secret reach the log. pino redacts by path, so each one has to
 * be named: the bearer token on the way in, cookies both ways, and the
 * credentials and tokens that appear in auth payloads.
 */
const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'password',
  '*.password',
  'passwordHash',
  '*.passwordHash',
  'accessToken',
  '*.accessToken',
];

export function loggerFactory(config: ConfigService): Params {
  const nodeEnv = config.get<string>('NODE_ENV', 'development');
  const isProduction = nodeEnv === 'production';
  const isTest = nodeEnv === 'test';

  return {
    pinoHttp: {
      // Tests stay silent unless LOG_LEVEL says otherwise.
      level: config.get<string>('LOG_LEVEL', isTest ? 'silent' : 'info'),

      // Human-readable locally; one JSON object per line in production, which
      // is what a log shipper wants.
      transport: isProduction
        ? undefined
        : {
            target: 'pino-pretty',
            options: {
              singleLine: true,
              translateTime: 'SYS:HH:MM:ss.l',
              ignore: 'pid,hostname',
            },
          },

      // Correlate every line of one request. Honour an upstream id when the
      // caller supplies one, so a trace survives across services.
      genReqId: (req: IncomingMessage, res: ServerResponse) => {
        const existing = req.headers['x-request-id'];
        const id =
          (Array.isArray(existing) ? existing[0] : existing) ?? randomUUID();

        res.setHeader('x-request-id', id);

        return id;
      },

      redact: { paths: REDACTED_PATHS, censor: '[redacted]' },

      autoLogging: {
        ignore: (req: IncomingMessage) =>
          UNLOGGED_PATHS.includes((req.url ?? '').split('?')[0]),
      },

      // Keep each line small: the full header dump is rarely what you want.
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url,
        }),
        res: (res: { statusCode: number }) => ({
          statusCode: res.statusCode,
        }),
      },

      customLogLevel: (_req, res, error) => {
        if (error || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    },
  };
}
