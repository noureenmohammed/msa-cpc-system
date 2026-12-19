# students-service

This service owns everything about a student as a person and a trainee: profile, contact and ECPC fields, national-ID images, current level, level registrations and approvals, and the academic-year settings. It is the source of truth for "who is this student" and "which level are they in". Students, staff and admins use it, and most other services call it.

| | |
|---|---|
| Port | 4002 |
| Database | `students_db` (MongoDB Atlas, shared cluster) |
| Transport | HTTP |
| Replaces today | tables `students`, `academic_years`, `level_enrollments`; storage bucket `national-id-images`; RPC functions `find_student_id_by_university_id`, `list_student_names`, `is_university_id_taken`; routes `src/app/student/profile/actions.ts`, `student/register/actions.ts`, `student/advance/actions.ts`, `admin/registrations/actions.ts`, `admin/settings/actions.ts`, `admin/students/actions.ts`, `admin/students/[studentId]/actions.ts`, `admin/exports/students/route.ts`, `admin/ecpc-teams/national-id-archive/route.ts`; the "mark passed/failed" part of `staff/curriculum/actions.ts`; helpers `src/lib/students/*`, `src/lib/registration/*`, `src/lib/ecpc/is-ecpc-eligible.ts`, `src/lib/training/eligibility.ts` |

## Responsibilities

- Store and edit student profiles, including sensitive fields (national ID, date of birth, phones).
- Store national-ID images in GridFS and serve them to admins only.
- Handle level registration, approval, level assignment (single and bulk), pass/fail and advancing.
- Own the academic years and the current-year settings (semester, attendance threshold, locks, ECPC switch).
- Serve rosters and batch lookups (names, handles, export fields) to other services.
- Delete a student everywhere, by calling the other services in order.

## Data

Public ids are numeric. Use a `counters` collection and a `nextId(name)` helper, and hide `_id` with `{ projection: { _id: 0 } }`. Plain dates are `"YYYY-MM-DD"` strings.

### `students`

| field | type | notes |
|---|---|---|
| id | number | **Not generated here.** Equals the identity-service account id. ID only, owned by identity-service, no join. |
| fullNameEn | string | required. 4 Latin words. |
| fullNameAr | string | optional here, but required at signup and for ECPC. 4 Arabic words. |
| email | string | required. The MSA email. Mirrors the login email in identity-service. |
| universityId | string | required, **unique** (the "MSA ID"). |
| gmail | string | optional. `*@gmail.com`. |
| gender | enum | `male` \| `female`, optional |
| faculty | enum | the 6 faculty values, optional |
| dateOfBirth | string | `YYYY-MM-DD`, must be 16 or more years ago. **Sensitive.** |
| phoneCountryCode, phone | string | WhatsApp number. **Sensitive.** |
| phone2CountryCode, phone2 | string | optional second number |
| universityYear | number | 1-5 (5 = "Year 5+"). The Postgres column is called `academic_year`. Rename it so it is not confused with `academic_years` (the club's year). |
| universityYearConfirmedYearId | number | which academic year's Fall this value was last confirmed for (see rules). Owned in this service. |
| universityJoinYear | number | for ECPC |
| universityJoinIntake | enum | `september` \| `february` |
| nationalId | string | **Sensitive, admin-only.** |
| nationalIdVerified | boolean | default false. **Only an admin can change it.** |
| nationalIdFrontFileId, nationalIdBackFileId | GridFS id | the old `*_path` columns. **Sensitive, admin-only.** |
| discordHandle | string | optional |
| icpcEmail, icpcFullName | string | for ECPC |
| vjudgeHandle, codeforcesHandle | string | optional until registering for a level |
| hasProgrammingBackground | boolean | answered at level registration |
| currentLevel | enum | `1` \| `2` \| `3` \| null. Only admin/approval/advance can change it. |
| currentLevelStartedAt | Date | null if never set. Start of the score window. |
| isMaster | boolean | default false. With `currentLevel = 3`. |
| createdAt | Date | |

Indexes: unique `universityId`; text-ish search on `fullNameEn`, `email`, `vjudgeHandle`, `codeforcesHandle`.

"Master" is not a role. It is a student flag: level 3 plus `isMaster = true`.

### `academic_years`

| field | type | notes |
|---|---|---|
| id | number | counters |
| label | string | required, **unique** (e.g. "2026/2027") |
| startsOn, endsOn | string | `YYYY-MM-DD`; `endsOn` must be after `startsOn` |
| isCurrent | boolean | exactly one row should be true. Add a partial unique index on `isCurrent: true` (Postgres does not enforce this; code assumes it). |
| currentSemester | enum | `first` \| `second`, default `first` |
| attendanceThresholdPercent | number | 0-100, default 75 |
| registrationsLocked | boolean | default false. Blocks level registration. |
| ecpcRegistrationOpen | boolean | default **false**. ECPC create/join is closed until admin turns it on. |
| nationalIdUploadFolderUrl | string | optional admin note only; not part of the real upload path (`0011` migration comment) |
| createdAt | Date | |

### `level_enrollments`

| field | type | notes |
|---|---|---|
| id | number | counters |
| studentId | number | own collection (`students.id`) |
| academicYearId | number | own collection (`academic_years.id`) |
| semester | enum | `first` \| `second` |
| level | enum | `1` \| `2` \| `3` |
| status | enum | `pending` \| `active` \| `passed` \| `failed`, default `pending` |
| createdAt | Date | |

Unique index: `(studentId, academicYearId, semester)`.

### GridFS bucket `national_id_images`

Holds the scans. File name: `<studentId>/<name>_<front|back>.<ext>`.

## API

| method | path | caller | what it does |
|---|---|---|---|
| GET | /students/me | student | Own full profile. Applies the university-year auto-advance rule first (see rules). |
| PATCH | /students/me | student | Update own profile (validations below). Cannot change level, master, or national-ID verified. |
| POST | /students/me/national-id/:side | student | Upload front or back image (`side` = `front`\|`back`). Multipart. |
| GET | /students/me/ecpc-eligibility | student | Checklist: which student fields are missing, whether admin verified the ID. |
| POST | /students/me/advance | student | Advance to the next level, or become Master (see rules). |
| POST | /registrations | student | Request a level for the current semester. Body: `level`, `hasProgrammingBackground`, `vjudgeHandle`, `codeforcesHandle`. |
| GET | /enrollments/me | student | Own enrollment for the current year+semester (status + level). Also history. |
| GET | /students | admin | Search/filter/sort students. Query: `q`, `level` (`all`\|`1`\|`2`\|`3`\|`none`), `sort` (`name`\|`level`), paging. The admin page shows up to 200. |
| GET | /students/export.csv | admin | Same filters, **all** matches, plus a Score column (from scoring-service). |
| GET | /students/:id | admin / staff | Admin: everything including `nationalId` and ID-image availability. Staff: contact + handles + level, **no** national ID. |
| GET | /students/:id/enrollments | admin / staff | History of enrollments with academic-year label. |
| DELETE | /students/:id | admin | Delete a student everywhere (see rules). Cannot delete self. |
| PATCH | /students/:id/national-id-verified | admin | Set `nationalIdVerified`. |
| GET | /students/:id/national-id/:side | admin | Stream the stored image. |
| GET | /students/national-id-archive | admin | One ZIP of all students' front+back images (only students with both). |
| PUT | /students/:id/level | admin | Assign `1`\|`2`\|`3`\|`master`. |
| POST | /students/bulk-level | admin | Same level for many `studentIds`. Returns assigned count and failed ids. |
| GET | /registrations?status=pending | admin | Pending requests, oldest first, with student name + MSA ID. |
| POST | /registrations/:id/approve | admin | Approve (sets enrollment active, assigns level). |
| DELETE | /registrations/:id | admin | Deny (deletes the request). |
| PATCH | /enrollments/:id/status | staff | Mark `passed` or `failed`. `passed` requires curriculum complete. |
| GET | /enrollments?level=&academicYearId=&semester= | staff | Roster of non-pending students with name + handles (for attendance sheets, problemset marking, pass/fail screen). |
| GET | /academic-years | any logged-in | List years. |
| GET | /academic-years/current | any logged-in | The current year (semester, threshold, locks). |
| PATCH | /academic-years/current | admin | Update `currentSemester`, `attendanceThresholdPercent`, `registrationsLocked`, `ecpcRegistrationOpen`. |
| POST | /academic-years | admin | Create a year / mark current. See open questions. |
| POST | /internal/students | internal | Create the student row at signup (called by identity-service). |
| GET | /internal/students/university-id-taken/:universityId | internal | `{ taken: boolean }`. |
| GET | /internal/students/lookup?universityId= | internal | `{ id }` or `404`. Replaces `find_student_id_by_university_id`. |
| GET | /internal/students/names?ids=1,2,3 | internal | `[{ id, fullNameEn, universityId }]`. Batch name lookup. Replaces `list_student_names` and the many `students(full_name_en)` joins. |
| GET | /internal/students/batch?ids=... | internal | Export fields (name, contact, level) for CSV exports in competitions-service. Excludes `nationalId` and ID images. |
| GET | /internal/students/:id/handles | internal | `{ vjudgeHandle, codeforcesHandle }` for contest requirement checks. |
| GET | /internal/students/handles | internal | Students that have at least one handle, `[{ id, vjudgeHandle, codeforcesHandle }]`. Used for the landing spotlight. |
| GET | /internal/students/count | internal | Total registered students (landing stat). |
| GET | /internal/students/:id/ecpc-eligibility | internal | Same checklist, for ecpc-teams-service. |
| GET | /internal/academic-years/current | internal | Same as the public one; used by other services when stamping new rows. |
| GET | /internal/enrollments/check?studentId=&level=&academicYearId=&semester= | internal | `{ enrolled: boolean }`. True if a non-pending enrollment exists. Replaces the RLS function `can_view_curriculum_topic_material`. |
| GET | /internal/enrollments/has-passed?studentId=&level= | internal | Whether the student passed that level in any year. |
| GET | /health | any | `{ service: 'students-service', status: 'ok' }` |

Paths starting `/internal/` are for service-to-service calls only. The gateway must not proxy them. Numeric ids are guessable, so every endpoint that takes an `:id` must check the caller is allowed to see that record.

## Business rules

- **Level registration** (`src/app/student/register/actions.ts`, `src/lib/training/eligibility.ts`, `parse-registration-form.ts`):
  - Level must be 1, 2 or 3. VJudge **and** Codeforces handles are both required.
  - The student must already have a university year set.
  - The handles and the "has programming background" answer are saved on the student **before** the remaining checks run.
  - There must be a current academic year, and `registrationsLocked` must be false.
  - Only one request per student per (year, semester), whatever its status.
  - **Level 1 is not offered in the second semester.**
  - **Level 2:** a Year-1 student without a programming background must register for Level 1 instead.
  - **Level 3** requires having passed Level 2 (any year).
  - New requests start as `pending` and are inserted by the service, not directly by the client.
- **Approve** (`admin/registrations/actions.ts`): set the enrollment `active`. If the student's `currentLevel` differs from the requested level, set `currentLevel` and `currentLevelStartedAt = now` (a fresh score window). If it is the same, keep the old window. Then upsert the scoring standing. The code forces `isMaster = false` in the standing but does not change `students.isMaster`. **Deny** deletes the request.
- **Assign level** (admin single or bulk; `src/lib/students/assign-level.ts`): `master` means `currentLevel = 3` + `isMaster = true`. If level or master flag changed, `currentLevelStartedAt = now`; otherwise keep it (or `now` if it was never set). Then upsert the scoring standing, then create/update the student's enrollment for the current year+semester as `active` at that level. If the standings update fails, report "Level saved, but the leaderboard entry could not be updated."
- **Pass / fail** (`staff/curriculum/actions.ts`): `passed` is allowed only if the level's curriculum is complete. It needs at least one topic and **every** topic `completed` (`is-level-complete.ts`) for that level+year+semester. `failed` has no gate.
- **Advance** (`student/advance/actions.ts`, `derive-advance-update.ts`): allowed only if the student has a level, is not Master, and has a `passed` enrollment at their current level. Level 1 to 2 and 2 to 3 set `currentLevelStartedAt = now` (score resets). Level 3 becomes Master: `isMaster = true`, level stays 3, `currentLevelStartedAt` is **not** changed (score window freezes). Then upsert the standing.
- **University-year auto-advance** (`resolve-university-level.ts`): if `universityYearConfirmedYearId` is not the current year and the current semester is `first`, the stored year goes up by one and is saved with the current year as confirmed. In the second semester nothing changes. A manual edit of the year on the profile also sets the confirmed year.
- **Profile edit** (`student/profile/actions.ts`): email must be valid, MSA ID required; a changed MSA ID must not be taken. A changed email is also changed in identity-service (`409` if already used). Call identity first and only then save your own copy. English name must be 4 Latin words; Arabic name, if given, 4 Arabic words. Gmail, age 16 or more, faculty list, gender, intake (`september`/`february`), and university year 1-5 are validated as in signup.
- **National-ID images**: JPEG, PNG or WebP only, max 8 MB, checked by file signature not by file name or MIME (`src/lib/uploads/validate-image.ts`). Re-uploading a different type deletes the old file. Only admins can read the images or flip `nationalIdVerified`. Images must not be reachable by URL without an admin check.
- **ECPC eligibility** (`src/lib/ecpc/is-ecpc-eligible.ts`): the student must have all of: English name, Arabic name, MSA ID, MSA email, ICPC email, ICPC full name, phone, national ID number, date of birth, join year **and** intake, faculty, university year. An admin must also have set `nationalIdVerified`. The result lists missing student fields and missing admin steps separately.
- **Academic-year settings** (`admin/settings/actions.ts`): semester `first`/`second`; threshold an integer 0-100.
- **Delete student**: admin only, not self. Today one auth delete cascades to about 15 tables. New order, best-effort: scoring (`scoring.purgeStudent`), ecpc-teams, competitions, training (`DELETE /internal/students/:id/data`), then delete your own rows, then identity deletes the account. Return `207`/`503` listing which step failed so an admin can retry.
- **CSV export** includes name, contact, faculty, handles, level label ("Master" / "Level N" / "Not registered"), ID-verified flag, score. It **excludes** national ID number and scans (`src/lib/csv/student-export.ts`).
- Admin-only fields must never appear in staff responses, in the CSV, or in `/internal/students/batch`.
- Student id = account id, and staff/admin accounts also have a student row (they appear as trainers and in the attendance flow). Keep this 1:1 rule.
- The staff-only "View as student" preview is a UI cookie, not data (`src/lib/preview/*`). It stays in the frontend.
- Multi-step writes (approve registration, assign level) happen inside one Mongo transaction in this service. For the call to scoring-service, write locally first, then notify, and return a clear error if the notification fails.
- Add an admin-only "re-sync all standings" command for repair.

## Talks to

| Service | Why | If it is down |
|---|---|---|
| scoring-service (TCP) | `standings.upsert` after every level change, `standings.remove` on delete, `scores.forStudents` for the CSV, `scoring.purgeStudent` on delete. | Level changes are saved but the standing is not updated. Return `503` with the "level saved, leaderboard not updated" message; the admin can re-run the assignment. CSV returns `503`. |
| curriculum-service | `GET /internal/curriculum/level-complete` before marking `passed`. | Marking `passed` returns `503`. `failed` still works. |
| identity-service | Email change and account delete. | Those two return `503`. Everything else works. |
| training-service, competitions-service, ecpc-teams-service | Cleanup calls when a student is deleted (`DELETE /internal/students/:id/data`). | Best-effort. Report which step failed. |

## Used by

- api-gateway: all public routes listed above.
- identity-service: `POST /internal/students`, `GET /internal/students/university-id-taken/:universityId`.
- training-service: current academic year, roster of enrolled students, student names, enrollment check.
- curriculum-service: current year, enrollment check.
- competitions-service: current year, student handles, names and contact data, batch export fields, student level.
- ecpc-teams-service: eligibility checklist, current year (`ecpcRegistrationOpen`), MSA-ID lookup, names + MSA IDs.
- content-service: student count and handle holders.

## Environment

`.env.example` (placeholder values only):

```
PORT=4002
MONGODB_URI=<your-atlas-uri>
MONGODB_DB_NAME=students_db
IDENTITY_SERVICE_URL=http://localhost:4001
CURRICULUM_SERVICE_URL=http://localhost:4004
TRAINING_SERVICE_URL=http://localhost:4003
COMPETITIONS_SERVICE_URL=http://localhost:4005
ECPC_TEAMS_SERVICE_URL=http://localhost:4007
SCORING_SERVICE_HOST=localhost
SCORING_SERVICE_PORT=4006
```

The service must fail fast if `MONGODB_URI` or `MONGODB_DB_NAME` is missing.

## Lab checklist

- [ ] `GET /health` returns `{ service: 'students-service', status: 'ok' }`
- [ ] `ConfigModule.forRoot({ isGlobal: true })`, port from env
- [ ] Own database only; numeric `id` via `counters`, `_id` hidden. Exception: `students.id` is the identity account id, not from `counters`.
- [ ] Calls to other services time out at 5 s; 404 becomes 400 "X does not exist", other failure becomes 503
- [ ] `.env.example` committed, `.env` git-ignored
- [ ] Import script `scripts/import-from-supabase.ts` loads this service's tables
- [ ] Scoring calls go over TCP with `ClientProxy.send(...).pipe(timeout(5000))`
- [ ] Beyond-lab: multipart upload for national-ID images, stored in GridFS
- [ ] Beyond-lab: reads `X-User-Id` / `X-User-Role` headers from the gateway

## Open questions

- Should approving a registration do anything for a Master student? The code forces `isMaster = false` in the scoring standing but does not change `students.isMaster`.
- Should profile edit enforce the `@msa.edu.eg` domain? Signup does, but profile edit only checks a generic email pattern.
- Profile edits do not update the leaderboard name today. This is probably a bug. The new design should notify scoring-service (send `standings.upsert` with the new name). Confirm.
- Who creates or rolls over academic years? No page does today; rows seem to be inserted by hand. Is `POST /academic-years` wanted?
- What should happen when a deleted student is a session trainer? The Postgres FK blocks it today (see training-service).

## Run locally

```
cd backend/students-service
npm install
cp .env.example .env
npm run start:dev
```

Fill in `MONGODB_URI` (real Atlas credentials, URL-encoded password) and `MONGODB_DB_NAME`. The service fails fast at startup if they are missing or still contain `<db_password>`.

Production-style: `npm run build` then `npm start`. Health check: `curl http://localhost:4002/health`
