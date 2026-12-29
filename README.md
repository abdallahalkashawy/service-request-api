# Service Request & Assignment API

Backend for a service-request marketplace: customers create requests, available
providers accept and complete them. **NestJS 11 · TypeScript · PostgreSQL · Prisma**.

> Status: the full flow in the brief is implemented — login, roles, availability,
> request creation, listing, accept, complete and cancel — with 58 automated tests
> OpenAPI docs and structured logging. The remaining optional extras (Redis,
> WebSockets, geolocation)
> are not built.

## Requirements

- Node.js >= 20.11
- Docker + Docker Compose (for PostgreSQL), or your own PostgreSQL 14+ server

## Setup

```bash
npm install
```

```bash
cp .env.example .env && openssl rand -base64 32
```

Paste that value into `JWT_SECRET`, then:

```bash
npm run db:up && npm run db:init && npm run start:dev
```

`db:up` starts PostgreSQL, `db:init` applies migrations and seeds test accounts.
The app refuses to boot on an invalid environment (missing `DATABASE_URL`, a
`JWT_SECRET` under 16 characters, a malformed `JWT_EXPIRES_IN`).

Then open **<http://localhost:3000/docs>** — the quickest way to try the API.

## Seeded accounts

Every account uses the password in `SEED_PASSWORD` (`Passw0rd!` by default).

| Email | Role | Note |
|---|---|---|
| `customer1@example.com` | CUSTOMER | owns a pending request |
| `customer2@example.com` | CUSTOMER | owns a pending request |
| `provider1@example.com` | PROVIDER | available |
| `provider2@example.com` | PROVIDER | available |
| `provider3@example.com` | PROVIDER | unavailable |

## Endpoints

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/auth/login` | public | Exchange credentials for a JWT |
| `GET` | `/auth/me` | any role | Who the token belongs to |
| `GET` | `/providers/me/availability` | PROVIDER | Read own availability |
| `PATCH` | `/providers/me/availability` | PROVIDER | Set own availability |
| `POST` | `/requests` | CUSTOMER | Create a request (`201`) |
| `GET` | `/requests` | any role | Requests the caller may see |
| `POST` | `/requests/:id/accept` | PROVIDER | Claim a pending request |
| `POST` | `/requests/:id/complete` | PROVIDER | Finish own active request |
| `POST` | `/requests/:id/cancel` | CUSTOMER | Cancel own pending request |
| `GET` | `/health` · `/health/live` | public | Readiness · liveness |
| `GET` | `/docs` · `/docs-json` | public | Swagger UI · raw OpenAPI 3 spec |

`GET /requests` shows a customer their own requests; a provider sees their own plus the
pending queue, and **only while they are available** — the queue carries customers'
pickup and destination coordinates. It accepts `?status=PENDING|ACCEPTED|COMPLETED|CANCELLED`, `?limit=` (1–100,
default 50) and `?offset=`. Unknown query parameters are rejected.

**Who sees what.** A customer sees only their own requests. A provider sees requests
assigned to them plus the open `PENDING` queue. Nobody can read, complete or cancel a
request belonging to an unrelated user.

### Request and response

```jsonc
// POST /requests
{ "pickup":      { "lat": 30.044420, "lng": 31.235712 },
  "destination": { "lat": 30.061212, "lng": 31.219499 } }
```

```jsonc
// 201
{ "id": "…", "customerId": "…", "providerId": null, "status": "PENDING",
  "pickup": { "lat": 30.04442, "lng": 31.235712 },
  "destination": { "lat": 30.061212, "lng": 31.219499 },
  "createdAt": "…", "updatedAt": "…",
  "acceptedAt": null, "completedAt": null, "cancelledAt": null }
```

### Status codes

| Code | When |
|---|---|
| `400` | Validation failed, or `:id` is not a UUID |
| `401` | Missing, malformed or expired token |
| `403` | Wrong role, or a provider acting while unavailable |
| `404` | Unknown request, or one the caller is not a party to |
| `409` | Already accepted, already in a final state, invalid transition, or a provider who already holds an active request |

`404` rather than `403` for someone else's request is deliberate: a caller should not be
able to probe which ids exist. `403` is used where the caller is a legitimate party but
not the one allowed to act.

### Error shape

One envelope for every failure, including Nest's own 404s and validation errors:

```jsonc
{ "statusCode": 409,
  "error": "Conflict",
  "message": "Request was accepted by another provider first",
  "path": "/requests/…/accept",
  "method": "POST",
  "timestamp": "2026-12-26T19:17:09.758Z" }
```

Validation failures add `"details": ["pickup.lat must not be greater than 90", …]`.
Unexpected errors are logged in full — stack, Prisma code and request id — and
answered with a bare `500` — no stack trace,
no SQL, no Prisma internals.

### Try it

In Swagger UI: `POST /auth/login` with a seeded account, copy `accessToken`, press
**Authorize**, paste it. The token is kept across reloads, so every endpoint is then
one click away. `/docs` is not mounted when `NODE_ENV=production` — there is no reason
to publish a map of the API from a live service.

Or with curl:

```bash
TOKEN=$(curl -s -X POST localhost:3000/auth/login -H 'Content-Type: application/json' -d '{"email":"provider1@example.com","password":"Passw0rd!"}' | jq -r .accessToken)
```

```bash
curl -s localhost:3000/requests -H "Authorization: Bearer $TOKEN" | jq '.[0]'
```

```bash
curl -s -X POST localhost:3000/requests/aaaaaaaa-0000-0000-0000-000000000001/accept -H "Authorization: Bearer $TOKEN" | jq
```

## Preventing duplicate assignment

The brief's hard requirement. The application's pre-checks exist only to produce useful
messages — they all run before the write and could be stale by the time it lands.
Correctness rests on four things inside PostgreSQL.

**1. A row lock on the provider — availability and assignment stay in step.**

```sql
SELECT is_available FROM providers WHERE user_id = $1::uuid FOR UPDATE;
```

`POST /requests/:id/accept` and `PATCH /providers/me/availability` both take this lock,
on the same row, before touching `service_requests`. Without it the two were invisible
to each other: fired together they *both* returned `200`, and the result was an
unavailable provider holding an `ACCEPTED` request — 120 times out of 120 attempts.

That is write skew across two tables, and neither of the guards below can see it: an
index covers one table, a CHECK covers one row. Only a lock, or SERIALIZABLE isolation,
closes it. A row lock was the choice here because SERIALIZABLE would need a retry
wrapper on `40001` around every write path and charge all of them for a problem
confined to one row. Both paths take the provider row *first* and `service_requests`
second, so the lock order is consistent and they cannot deadlock.

It also serialises one provider accepting two different requests at once: the second
transaction waits, then sees the first's row and returns a clean `409` instead of
depending on the index violation below.

**2. A conditional UPDATE — a request is claimed exactly once.**

```sql
UPDATE service_requests
   SET provider_id = $1::uuid, status = 'ACCEPTED', accepted_at = now(), updated_at = now()
 WHERE id = $2::uuid AND status = 'PENDING' AND provider_id IS NULL;
```

A single UPDATE is atomic, and the row is locked for the duration. Of two concurrent
accepts exactly one changes a row; the other sees `rowCount = 0` and gets `409`. There
is no read-then-write gap to lose, and no explicit `SELECT … FOR UPDATE` to get wrong.
Retrying the same accept is harmless for the same reason: the row is no longer
`PENDING`, so nothing happens and the caller gets `409`.

**3. A partial unique index — a provider holds at most one active request.**

```sql
CREATE UNIQUE INDEX "one_active_request_per_provider"
    ON "service_requests" ("provider_id")
    WHERE "status" = 'ACCEPTED';
```

Covering only `ACCEPTED` rows means a provider may have any number of completed or
cancelled requests but only one in flight. Should a provider slip past the application's
count check, the index rejects the write; the service catches the unique violation
(SQLSTATE `23505`) and answers `409`. Completing a request takes the row out of the
index and frees the provider.

**4. A CHECK constraint — status and assignment can never disagree.**

`PENDING` implies no provider, `ACCEPTED`/`COMPLETED` imply one. A bug anywhere else in
the codebase cannot write a contradictory row.

## Testing

```bash
npm test
```

```bash
npm run db:test:up && npm run db:test:init && npm run test:e2e
```

- `npm test` — 4 unit tests (environment validation). No database needed.
- `npm run test:e2e` — **68 HTTP tests** that boot the real application — guards,
  validation pipe and error filter included — against a real PostgreSQL. They truncate
  the tables between tests, so point `DATABASE_URL` at a throwaway database.
  `npm run db:test:up` starts one on port 5433 (`tmpfs`, wiped on restart), copy
  `.env.test.example` to `.env.test`, and `npm run db:test:init` applies the schema
  to it.

**Safeguards worth knowing about.** These exist because of a real bug:
`@prisma/client` loads `.env` on import, `@nestjs/config` will not overwrite a
variable that is already set, so `.env.test` was silently ignored and the suite
truncated the *development* database.

- `test/setup-env.ts` loads `.env.test` before anything imports Prisma. Precedence is
  deliberate: a variable set in the environment wins, *unless* it merely echoes `.env`,
  so a CI-provided `DATABASE_URL` still takes effect.
- `assertTestDatabase()` refuses to wipe anything unless `NODE_ENV` is `test`, the
  database name contains `test`, the URL is not the one in `.env`, and the host is
  local (`ALLOW_REMOTE_TEST_DB=true` opts out). It runs in Jest's `globalSetup`, so a
  misconfigured run stops before touching a single row, and again on every reset.
  Its own branches are tested in `test-database-guard.e2e-spec.ts`, including that the
  password never appears in the message it throws.
- `prisma/seed.ts` refuses to run unless `NODE_ENV` is `development` or `test`, and
  refuses a non-local host without `ALLOW_REMOTE_SEED=true`. The seeded accounts share
  one password that is printed in this README, so they have no business anywhere else.
  The refusal has no override for production on purpose: a flag is something a deploy
  script can set by accident.

The five cases the brief asks for, and where they live:

| Required | Test |
|---|---|
| Successful creation and acceptance | `requests.e2e-spec.ts` → "creates a pending request", "assigns the request to the accepting provider" |
| No simultaneous duplicate assignment | → "lets only one of several simultaneous accepts win" (10 providers, one request, `Promise.all`) |
| No two active requests per provider | → "stops a provider holding two active requests at once" |
| No unauthorized access | → "shows a customer only their own requests", "never shows another provider an assignment that is not theirs", "is allowed only for the assigned provider" / "…the requesting customer"; plus `auth.e2e-spec.ts` |
| Invalid transitions rejected | → "rejects completing a pending request", "rejects cancelling an accepted request", "refuses to accept a cancelled request", "rejects completing/cancelling twice" |

`concurrency.e2e-spec.ts` covers the invariant that spans two tables:

| Case | Test |
|---|---|
| Availability change racing an accept | "never leaves an unavailable provider holding an active request" — 10 rounds, each firing both requests from one tick, asserting the two outcomes agree with each other |
| One provider, two requests, at once | "ends with exactly one assignment, not two" |

The first of those fails on every run against the code as it was before the provider
row lock, which is the point of it.

Plus `errors.e2e-spec.ts` for the error envelope and that no internals leak, and
`swagger.e2e-spec.ts`, which builds the OpenAPI document and checks every endpoint and
error code is in it — a broken decorator otherwise only shows when someone opens `/docs`.

## Scripts

| Script | What it does |
|---|---|
| `npm run start:dev` | Watch mode |
| `npm run build` / `npm run start:prod` | Compile to `dist/`, run it |
| `npm test` / `npm run test:e2e` | Unit / HTTP tests |
| `npm run lint` / `npm run format` | ESLint (fix) / Prettier |
| `npm run db:up` / `npm run db:down` | Start / stop PostgreSQL |
| `npm run db:test:up` | Throwaway test database on :5433 |
| `npm run db:test:init` | Apply migrations to the test database |
| `npm run db:init` | `migrate deploy` + `db seed` |
| `npm run db:seed` | Re-seed (idempotent — fixed ids, upserts) |
| `npm run db:reset` | Drop the volume and start clean |
| `npm run prisma:migrate` | Create and apply a migration |
| `npm run prisma:studio` | Browse the data |

## Layout

```
src/
  auth/              login, JWT issuing
  common/
    decorators/      @Roles(), @Public(), @CurrentUser()
    filters/         AllExceptionsFilter — the one error shape
    guards/          JwtAuthGuard, RolesGuard
    types/           AuthenticatedUser, JwtPayload
  config/            environment schema (validated at boot) and logger setup
  health/            liveness + readiness
  prisma/            PrismaService (global module)
  providers/         availability
  requests/          create, list, accept, complete, cancel
  swagger.ts         OpenAPI document, mounted outside production
prisma/
  schema.prisma      models
  migrations/        init migration + the integrity guards
  seed.ts            test accounts and pending requests
```

## Logging

[pino](https://getpino.io) via `nestjs-pino`, configured in
[`src/config/logger.config.ts`](src/config/logger.config.ts). One JSON object per line
in production; `pino-pretty` locally.

**Every request gets an id.** It is returned as the `x-request-id` response header, and
an inbound `x-request-id` is honoured, so a trace survives a gateway or another service
upstream. The id appears on the request log *and* on anything the exception filter
writes, which is the point: one 500 the user reports becomes one `grep`.

```
ERROR: Unhandled Prisma error {"req":{"id":"trace-of-a-500","method":"GET","url":"/requests"},"prismaCode":"P1017"}
    err: { "type": "PrismaClientKnownRequestError", "stack": … }
ERROR: request errored    {"req":{"id":"trace-of-a-500",…},"res":{"statusCode":500},"responseTime":11}
```

The client, meanwhile, saw only `{"statusCode":500,"error":"Internal Server Error", …}`.

**Secrets are redacted by path** — `authorization` and `cookie` headers, `password`,
`passwordHash`, `accessToken` — and the request serializer keeps only id, method and
URL, so headers are never dumped wholesale. Verified by grepping a live log for the
seeded password, a bcrypt hash and a JWT prefix: zero hits.

Other details: the level follows the status (`5xx` → error, `4xx` → warn, else info);
`/health`, `/health/live` and `/docs` are excluded as probe noise; `LOG_LEVEL` sets the
level and defaults to `silent` under `NODE_ENV=test`, which is why the suite is quiet.

## Design notes

- **Guards, pipe and filter are declared in `AppModule`** (`APP_GUARD`, `APP_PIPE`,
  `APP_FILTER`) rather than in `main.ts`, so the application the tests boot behaves
  exactly like the one in production — nothing to keep in sync.
- **Closed by default.** `JwtAuthGuard` runs before `RolesGuard` on every route;
  `@Public()` opens login and health. Forgetting a decorator leaves a route protected
  rather than exposed.
- **Availability on its own table.** `providers.is_available` cannot be set on a
  customer row, because customers have no row there. A provider holding an active
  request is refused when going unavailable.
- **Login timing.** An unknown email is compared against a dummy bcrypt hash, so a
  missing account and a wrong password take the same time and return the same body.
- **No implicit type conversion** in the global `ValidationPipe`: with it on,
  `{"isAvailable": "yes"}` was coerced to `true` and slipped past `@IsBoolean()`.
  Caught while testing; DTOs that need coercion declare `@Type(() => Number)`.
- **`Decimal(9,6)` coordinates** rather than floats: exact, and plenty for ~0.1 m.
  Converted to JSON numbers in one place (`service-request.view.ts`).
- **Explicit `@ApiProperty` decorators** rather than the Nest CLI Swagger plugin: the
  plugin infers schemas at build time, which would make the spec differ between
  `nest build` and the ts-jest test run. Response DTOs under `dto/` exist for
  documentation and mirror the runtime views.
- **A row lock, not SERIALIZABLE.** The availability/assignment invariant spans two
  tables, so no constraint can hold it. `SELECT … FOR UPDATE` on the provider row in
  both paths is precise and costs one statement; SERIALIZABLE would need a retry
  wrapper on `40001` around every write path. Lock order is provider row first,
  `service_requests` second, in both paths, so they cannot deadlock.
- **An unavailable provider cannot read the queue.** Pending requests carry customers'
  pickup and destination coordinates, so `GET /requests` returns only a provider's own
  requests while they are unavailable. That is a read, so a stale flag only changes one
  listing; `accept()` is where availability is enforced for real, under the lock.
- **Logging goes through Nest's own logger.** `app.useLogger(app.get(Logger))` with
  `bufferLogs`, so framework startup lines are structured too rather than sitting in a
  different format from everything else.
- **`@nestjs/config` and `@nestjs/jwt` pinned to the v4/v11 lines** — their v12
  releases are ESM-only and this project compiles to CommonJS.

## Known limitations

- Registration and password recovery are out of scope, as the brief allows.
- No refresh tokens or revocation: a JWT is valid until it expires.
- No `GET /requests/:id`; a single request is read through the list endpoint.
- Response DTOs are documentation-only mirrors of the view types, so a change to a
  view needs the matching DTO updated; `swagger.e2e-spec.ts` catches a missing
  endpoint but not a drifted field.
- `prisma migrate dev` may offer to drop `one_active_request_per_provider`, because
  Prisma's schema language cannot express a partial index. Use
  `prisma migrate dev --create-only` and keep the index in the migration.
- Prisma warns that `package.json#prisma` is deprecated in favour of
  `prisma.config.ts`; harmless on Prisma 6.

## Verification

Everything has been run against **PostgreSQL 16.16** in Docker: migrations applied, 4
unit tests, 68 e2e tests, the full endpoint matrix by hand with `curl`, and
`/docs-json` read back to check the generated spec.

**The cross-table race, found in review.** An accept and a "go unavailable", fired
together, both returned `200` and left an unavailable provider holding an `ACCEPTED`
request — reproduced **120 times out of 120** before the fix, and **0 of 120** after
it, using the same script. It is not a narrow timing window: without the lock the two
operations simply never saw each other.

The request-level race was exercised for real against the running API — ten providers,
one pending request, ten concurrent `POST /requests/:id/accept` calls:

```
  200  racer5@example.com    21ms  ACCEPTED
  409  racer1@example.com    23ms  Request was accepted by another provider first
  409  racer8@example.com    22ms  Request is no longer pending and cannot be accepted
  … seven more 409s …

status counts: { '200': 1, '409': 9 }
wall time for all ten: 25ms (sum of individual times: 214ms)  -> genuinely concurrent
```

The database agreed: one `ACCEPTED` row, assigned to `racer5`, with an `accepted_at`
timestamp. Note the two different 409 messages — seven losers were rejected by the
conditional UPDATE reporting zero rows (`rowCount = 0`), two by the pre-read that had
already seen `ACCEPTED`. Both layers fired under real contention.

## AI tool disclosure

Claude (Claude Code) was used to scaffold the project, draft implementation and tests,
and write this documentation. All code has been reviewed and is understood by the
author.
