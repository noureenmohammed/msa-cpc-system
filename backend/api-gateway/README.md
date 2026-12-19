# api-gateway

This is the only public entry to the backend. The Next.js frontend calls only this app, through `NEXT_PUBLIC_API_URL`. The gateway checks the login token, applies a per-route role guard, and forwards each request to the right service. It has no database and no business logic. Keep it "dumb" like the labs.

| | |
|---|---|
| Port | 4000 |
| Database | none |
| Transport | HTTP in. HTTP out to services, TCP out to scoring-service. |
| Replaces today | The direct calls from Next.js pages and server actions to Supabase. See the other services' READMEs for the exact code each one replaces. |

It is the only app with CORS enabled.

## Responsibilities

- Route requests by path prefix to the owning service (table below).
- Verify the JWT from identity-service, then forward `X-User-Id` and `X-User-Role` headers. Services are not reachable from outside, so they trust these headers. (Beyond-lab.)
- Apply a per-route role guard: public / student / staff / admin. A higher role passes any lower role's check (student < staff < admin).
- Never proxy `/internal/*`.
- Map errors the same way for every route (see below).
- Expose REST routes in front of scoring-service's TCP messages.
- Fix query-string forwarding and add multipart pass-through. (Beyond-lab.)

## Routing table

| Path prefix | Goes to | Transport | Examples (from the service specs) |
|---|---|---|---|
| `/auth`, `/profiles` | identity-service (4001) | HTTP | `POST /auth/signup`, `POST /auth/login`, `GET /auth/me`, `GET /profiles?role=`, `PATCH /profiles/:id/role` |
| `/students`, `/registrations`, `/enrollments`, `/academic-years` | students-service (4002) | HTTP | `GET /students/me`, `POST /registrations`, `GET /enrollments?level=`, `GET /academic-years/current` |
| `/sessions`, `/attendance`, `/problemsets` | training-service (4003) | HTTP | `GET /sessions/mine`, `PUT /sessions/:id/attendance`, `GET /attendance/low`, `PUT /problemsets/:id/completions` |
| `/curriculum` | curriculum-service (4004) | HTTP | `GET /curriculum/topics`, `POST /curriculum/topics/:id/materials`, `GET /curriculum/materials/:id` |
| `/competitions`, `/events`, `/files` | competitions-service (4005) | HTTP | `GET /competitions/upcoming`, `PUT /competitions/:id/results`, `POST /events/:id/registrations`, `GET /files/:fileId` |
| `/ecpc` | ecpc-teams-service (4007) | HTTP | `GET /ecpc/status`, `POST /ecpc/teams`, `PATCH /ecpc/invitations/:id` |
| `/landing` | content-service (4008) | HTTP | `GET /landing`, `GET /landing/images/:fileId`, `PATCH /landing/settings` |
| `/leaderboard`, `/scores`, `/students/:id/score-adjustments` | scoring-service (4006) | TCP, REST in front | see below |

Match `/students/:id/score-adjustments` **before** the general `/students` prefix. It goes to scoring-service, not students-service.

### REST routes in front of scoring-service

| REST route | Who | TCP pattern |
|---|---|---|
| `GET /leaderboard` | student / staff / admin | `leaderboard.global` |
| `GET /leaderboard/:level` | student / staff / admin (also the dashboard "classmates") | `leaderboard.level` |
| `GET /scores/me` | student | `scores.forStudent` |
| `GET /scores/students/:id` | staff / admin | `scores.forStudent` |
| `GET /students/:id/score-adjustments` | admin | `adjustments.list` |
| `POST /students/:id/score-adjustments` | admin | `adjustments.create` |
| `DELETE /students/:id/score-adjustments/:adjustmentId` | admin | `adjustments.delete` |
| `GET /health/scoring` | any | `scoring.health` |

Call scoring with `ClientProxy.send(...).pipe(timeout(5000))`. Everything else is HTTP with `fetch`.

### Own routes

- `GET /health` returns `{ service: 'api-gateway', status: 'ok' }`.
- `GET /health/scoring` sends `scoring.health` over TCP.

## Error mapping

All outbound calls time out at 5000 ms.

| Situation | Reply |
|---|---|
| Service unreachable or timeout | `503` |
| Non-JSON reply from a service | `502` |
| Downstream 4xx / 5xx | Same status and same body |
| Scoring: `RpcException` with a status | Map `404` / `400` |
| Scoring: timeout or refused connection | `503` |

## CORS

Only the gateway enables CORS: `app.enableCors({ origin: FRONTEND_ORIGIN || 'http://localhost:3000' })`. The frontend calls only the gateway.

## Logging (Lab 6)

`LoggerMiddleware` is applied to every route with `consumer.apply(LoggerMiddleware).forRoutes('*')` and logs `[Gateway] METHOD originalUrl`.

## Real-time (Lab 7)

- **Socket.IO for ECPC teams.** A `@WebSocketGateway()` class lives inside this app (a WebSocket gateway is a class, not the API gateway itself). When ecpc-teams-service records an invitation or a join request, the invited student or the team members get a live event without refreshing.
- **SSE for the leaderboard.** `GET /leaderboard/live` is an `@Sse()` route returning an Observable. It pushes new standings from scoring-service to the leaderboard page, which listens with `EventSource`.
- How ecpc-teams-service and scoring-service notify the gateway of changes is left to the gateway and service owners to agree on.

## Forwarding rules (beyond-lab)

- **Query strings.** Lab 6's `forward()` drops them. Many endpoints need them (`?level=2&semester=first`). Fix `forward()` to pass them.
- **File uploads.** `forward()` is JSON-only. These routes need multipart pass-through (multer in the gateway, or a streaming proxy for these paths): national-ID images, curriculum materials, thumbnails, landing images.
- **Auth headers.** After verifying the token, set `X-User-Id` and `X-User-Role`.
- **Composite pages** (for example the staff student-detail page: profile + enrollments + attendance + score) are composed by the Next.js server code from several gateway calls. Do not compose them in the gateway.

## Talks to

All eight services: identity (4001), students (4002), training (4003), curriculum (4004), competitions (4005), scoring (4006, TCP), ecpc-teams (4007), content (4008). A service that is unreachable gives `503` for its routes only. Other routes keep working.

## Used by

- The Next.js frontend (port 3000), through `NEXT_PUBLIC_API_URL`. It keeps the `/admin`, `/staff`, `/student` redirect-to-login when there is no session, the "View as student" preview cookie, the signup draft cookie, and Cairo date formatting. All `@supabase/*` usage is removed.

## Environment

`.env.example` (placeholder values only):

```
PORT=4000
IDENTITY_SERVICE_URL=http://localhost:4001
STUDENTS_SERVICE_URL=http://localhost:4002
TRAINING_SERVICE_URL=http://localhost:4003
CURRICULUM_SERVICE_URL=http://localhost:4004
COMPETITIONS_SERVICE_URL=http://localhost:4005
ECPC_TEAMS_SERVICE_URL=http://localhost:4007
CONTENT_SERVICE_URL=http://localhost:4008
SCORING_SERVICE_HOST=localhost
SCORING_SERVICE_PORT=4006
FRONTEND_ORIGIN=http://localhost:3000
JWT_SECRET=<change-me>
```

There is no `MONGODB_URI` here. `JWT_SECRET` is needed only if the gateway verifies the JWT locally (a suggested name; the spec only says it is a shared secret in env).

## Lab checklist

- [x] `GET /health` returns `{ service: 'api-gateway', status: 'ok' }`
- [x] `GET /health/scoring` sends `scoring.health` over TCP and returns the reply
- [x] `ConfigModule.forRoot({ isGlobal: true })`, port from env
- [x] No database. No `MONGODB_URI`.
- [x] CORS enabled here and nowhere else, origin from `FRONTEND_ORIGIN`
- [x] `LoggerMiddleware` logs `[Gateway] METHOD originalUrl` for every route
- [ ] Socket.IO `@WebSocketGateway()` for ECPC invitations and join requests
- [ ] SSE `GET /leaderboard/live` for live standings
- [x] Every service URL comes from env (`<NAME>_SERVICE_URL`; scoring uses `SCORING_SERVICE_HOST` + `SCORING_SERVICE_PORT`)
- [x] Calls to services time out at 5 s; unreachable or timeout gives 503; non-JSON gives 502; downstream 4xx/5xx pass through unchanged
- [x] `/internal/*` is never proxied
- [x] `/students/:id/score-adjustments` is matched before `/students`
- [x] `.env.example` committed, `.env` git-ignored
- [ ] Beyond-lab: JWT verification and role guard per route
- [x] Beyond-lab: query strings forwarded
- [x] Beyond-lab: multipart pass-through for upload routes

## Auth on the scoring routes

`RolesGuard` sends the caller's `Authorization: Bearer <token>` to identity-service `GET /internal/auth/verify` and checks the returned role against `@MinRole`. Tests: `npm test`.

## Open questions

- Should the gateway verify the JWT locally or call identity-service `GET /internal/auth/verify`? The spec lists both.

## Run locally

```
cd backend/api-gateway
npm install
cp .env.example .env
npm run start:dev
```

Production-style: `npm run build` then `npm start`. Health check: `curl http://localhost:4000/health`
