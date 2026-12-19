# scoring-service

This service computes every student's leaderboard score and ranks them. It stores each student's standing (name, level, score-window start) and admin manual adjustments. It never stores scores. It recomputes them from training and competitions data each time, optionally with a short cache. It is a TCP microservice, so only other services reach it, not browsers.

| | |
|---|---|
| Port | 4006 (TCP, no HTTP port) |
| Database | `scoring_db` (MongoDB Atlas, shared cluster) |
| Transport | TCP (Lab 7: `Transport.TCP`, `@MessagePattern`, `RpcException`) |
| Replaces today | tables `leaderboard_standings`, `score_adjustments`; SQL function `leaderboard_scores()`, RPC `list_score_adjustments`; code `src/lib/leaderboard/*` (`compute-level-score.ts`, `bulk-scores.ts`, `get-level-score.ts`, `get-level-scores-bulk.ts`, `rank-bonus.ts`), `src/lib/landing/compute-spotlight.ts` (ranking part); pages `src/app/student/leaderboard/**`, classmates list on `student/page.tsx`; `addScoreAdjustment` / `deleteScoreAdjustment` in `src/app/admin/students/[studentId]/actions.ts` |

## Responsibilities

- Keep a copy of the few student fields the board needs (standings).
- Compute scores with one formula and rank students on the global board and per level.
- Store and list admin score adjustments.
- Pull raw inputs from training-service and competitions-service over HTTP.
- Answer a health check over TCP.

## Data

Public ids are numeric. Use a `counters` collection and a `nextId(name)` helper, and hide `_id` with `{ projection: { _id: 0 } }`.

### `leaderboard_standings`

A copy of the few student fields the board needs. It contains no private data.

| field | type | notes |
|---|---|---|
| studentId | number | **unique**. ID only, owned by students-service, no join. |
| fullNameEn | string | required, shown on the board |
| currentLevel | enum \| null | `1`\|`2`\|`3`\|null. Null = not on any board. |
| currentLevelStartedAt | Date \| null | start of the score window; null = count everything |
| isMaster | boolean | default false |
| updatedAt | Date | |

### `score_adjustments`

| field | type | notes |
|---|---|---|
| id | number | counters |
| studentId | number | ID only, owned by students-service, no join. Index. |
| level | enum | `1`\|`2`\|`3`, taken from the student's current level when created |
| points | number | non-zero integer, can be negative |
| reason | string | optional. **Admin/staff only. Never shown on the leaderboard.** |
| createdBy | number | ID only, owned by identity-service (admin), no join |
| createdAt | Date | |

## API

This service has no HTTP routes. It answers TCP messages. The gateway exposes REST routes in front of some of them (last column).

Bootstrap with Lab 7: `connectMicroservice` + `app.init()`, no HTTP listen. Use `@MessagePattern({ cmd: 'resource.action' })`.

| pattern | payload | returns | who calls | gateway REST route |
|---|---|---|---|---|
| `scoring.health` | none | `{ service: 'scoring-service', transport: 'tcp', status: 'ok' }` | gateway | `GET /health/scoring` |
| `standings.upsert` | `{ studentId, fullNameEn, currentLevel, currentLevelStartedAt?, isMaster }` | the stored standing | students-service | none (internal) |
| `standings.remove` | `{ studentId }` | `{ removed: true }` | students-service (student delete) | none |
| `leaderboard.global` | none | `[{ studentId, name, level, isMaster, score }]` sorted by score desc; every standing with a level | gateway | `GET /leaderboard` (student/staff/admin) |
| `leaderboard.level` | `{ level }` | same shape, **non-Master** standings at that level only | gateway | `GET /leaderboard/:level` (also used for the student dashboard "classmates") |
| `leaderboard.top` | `{ count, studentIds? }` | `[{ studentId, level, isMaster, score }]` top N, optionally restricted to given ids | content-service (spotlight) | none |
| `scores.forStudent` | `{ studentId }` | `{ level, score }` or `null` if no level | gateway | `GET /scores/me` (student), `GET /scores/students/:id` (staff/admin) |
| `scores.forStudents` | `{ studentIds }` | `{ [studentId]: score }` | students-service (CSV export) | none |
| `adjustments.list` | `{ studentId }` | adjustments for the student's current level **inside the current score window**, newest first, with reasons | gateway | `GET /students/:id/score-adjustments` (admin) |
| `adjustments.create` | `{ studentId, points, reason?, createdBy }` | the new adjustment | gateway | `POST /students/:id/score-adjustments` (admin) |
| `adjustments.delete` | `{ id, studentId }` | `{ removed: true }` | gateway | `DELETE /students/:id/score-adjustments/:adjustmentId` (admin) |
| `scoring.purgeStudent` | `{ studentId }` | `{ removed: true }` | students-service (student delete) | none |

Errors: throw `RpcException({ status, message })` so the gateway can map `404`/`400`. A timeout or refused connection becomes `503`.

## Business rules

The scoring formula (`src/lib/leaderboard/compute-level-score.ts`, `rank-bonus.ts`, and SQL `0031_leaderboard_scores.sql`). For a standing with level `L` and window start `S` (`currentLevelStartedAt`, or the beginning of time if null):

```
score = attendancePresent x 5
      + problemsetSolved x 1
      + weeklyRankBonus
      + competitionScore
      + eventAttendanceCount x 10
      + manualAdjustment
```

- **attendancePresent:** attendance rows with `present = true` whose session has level `L` and `sessionDate >= date(S)`. Date columns are compared against the **UTC date part** of `S`. Each is worth **5**.
- **problemsetSolved:** for problemsets of level `L` with `createdAt >= S`, the sum of this student's `solvedCount` (1 point per solved problem).
- **weeklyRankBonus:** for each of those problemsets, rank all students' completion rows by `solvedCount` descending. Ties share a place (1, 1, 3 ...). Bonus by place: **1st = 10, 2nd = 7, 3rd = 5, 4th = 3, 5th = 3, otherwise 0.** A student with `solvedCount = 0` gets no bonus.
- **competitionScore:** for each of the student's contest results: **classic contests (`level = null`) always count**, ignoring `S`. Level contests count only if `contest.level = L` **and** `heldOn >= date(S)`. Each counted result is worth `solvedCount x scoreMultiplier + completionBonusPoints`.
- **eventAttendanceCount:** sum of `attendanceCount` over the student's `event_attendance` rows with `recordedAt >= S` (events are not tied to a level). Each count is worth **10**.
- **manualAdjustment:** sum of `points` for adjustments with `level = L` and `createdAt >= S`.
- **Advancing a level resets the score**, because `S` moves to "now" and older activity falls outside the window. Becoming Master does not move `S` (score freezes, not reset).
- **Boards:** the global board includes everyone with a level (Masters included). A level board shows only non-Master students at that level.
- **Adjustments:** points must be a non-zero integer. The student must already have a level ("Assign this student a level before adjusting their score."). The `reason` is private to admin/staff.
- The board shows only English full name and score.
- There is **one** implementation of the formula. The old repo had a SQL and a Node version and a test keeping them identical (`supabase/tests/leaderboard-scores.test.ts`). Port `bulk-scores.ts`; it already works on plain arrays.
- Pull inputs over HTTP from training and competitions, compute in memory (`computeBulkScores` already works on arrays), and optionally cache the result for about 30-60 s.
- If either source is down, do not return partial scores. A missing source would show wrong, lower numbers.

## Talks to

| Service | Why | If it is down |
|---|---|---|
| training-service | `GET /internal/score-inputs?level=` (HTTP): attendance, problemsets, completions. | The leaderboard cannot be computed correctly. Reply with an `RpcException` that the gateway maps to `503`. |
| competitions-service | `GET /internal/score-inputs` (HTTP): contests, results, event attendance. | Same as above. |

Both calls use the 5 s timeout. Optional upgrade: serve the last cached result for up to N minutes. students-service calls scoring; scoring does not call students-service.

## Used by

- api-gateway: `scoring.health`, `leaderboard.global`, `leaderboard.level`, `scores.forStudent`, `adjustments.*`. The gateway calls with `ClientProxy.send(...).pipe(timeout(5000))`.
- students-service: `standings.upsert`, `standings.remove`, `scores.forStudents`, `scoring.purgeStudent`.
- content-service: `leaderboard.top` (landing spotlight).

## Environment

`.env.example` (placeholder values only):

```
PORT=4006
MONGODB_URI=<your-atlas-uri>
MONGODB_DB_NAME=scoring_db
TRAINING_SERVICE_URL=http://localhost:4003
COMPETITIONS_SERVICE_URL=http://localhost:4005
SCORE_CACHE_SECONDS=30
```

The service must fail fast if `MONGODB_URI` or `MONGODB_DB_NAME` is missing. `PORT` is the TCP port the microservice listens on. The gateway holds `SCORING_SERVICE_HOST` and `SCORING_SERVICE_PORT` to reach it.

## Lab checklist

- [x] Health check over TCP: `scoring.health` returns `{ service: 'scoring-service', transport: 'tcp', status: 'ok' }` (the gateway exposes it as `GET /health/scoring`). This service has no `GET /health` HTTP route.
- [x] `ConfigModule.forRoot({ isGlobal: true })`, port from env
- [x] Own database only; numeric `id` via `counters`, `_id` hidden
- [x] Calls to other services time out at 5 s; 404 becomes 400 "X does not exist", other failure becomes 503
- [x] `.env.example` committed, `.env` git-ignored
- [x] Import script `scripts/import-from-supabase.ts` loads this service's tables
- [x] Lab 7 bootstrap: `connectMicroservice` with `Transport.TCP` + `app.init()`, no HTTP listen
- [x] Handlers use `@MessagePattern({ cmd: '...' })`
- [x] Errors use `RpcException({ status, message })`
- [x] One implementation of the score formula, with unit tests on plain arrays
- [x] Beyond-lab: optional short cache of computed scores

## Open questions

- Tie-breaking: equal scores have no defined order today. Implemented as: by name, then `studentId`. Confirm.
- Student name changes are not pushed to the leaderboard today (see students-service). The new design should send `standings.upsert` with the new name. Confirm.

## Run locally

```
cd backend/scoring-service
npm install
cp .env.example .env
npm run start:dev
```

Fill in `MONGODB_URI` (real Atlas credentials, URL-encoded password) and `MONGODB_DB_NAME`. The service fails fast at startup if they are missing or still contain `<db_password>`.

Production-style: `npm run build` then `npm start`. Health check: this is a TCP microservice with no HTTP port, so check it through the gateway with `GET http://localhost:4000/health/scoring`.

Tests (in-memory MongoDB, fake training and competitions services): `npm test`.
