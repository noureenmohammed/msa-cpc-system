import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createTcp } from 'node:net';
import { createRequire } from 'node:module';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { NestFactory } from '@nestjs/core';

const require = createRequire(import.meta.url);
let mongo, app, base, http, tcp;
let calls = [];
let messages = [];
let failing = new Set();
let levelComplete = true;
let takenEmail = 'taken@msa.edu.eg';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  http = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const [, name, ...rest] = req.url.split('/');
      const path = '/' + rest.join('/');
      calls.push(`${req.method} ${name}${path}`);
      const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (failing.has(name)) return send(500, { message: 'down' });
      if (name === 'identity' && req.method === 'PATCH' && JSON.parse(raw).email === takenEmail) return send(409, { statusCode: 409, message: 'An account with this email already exists.' });
      if (name === 'curriculum') return send(200, { complete: levelComplete });
      send(200, { ok: true });
    });
  });
  tcp = createTcp((socket) => {
    let buffer = '';
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      buffer += chunk;
      for (let at = buffer.indexOf('#'); at > 0; at = buffer.indexOf('#')) {
        const length = Number(buffer.slice(0, at));
        if (Buffer.byteLength(buffer.slice(at + 1)) < length) return;
        const message = JSON.parse(buffer.slice(at + 1, at + 1 + length));
        buffer = buffer.slice(at + 1 + length);
        const { cmd } = message.pattern;
        messages.push({ cmd, data: message.data });
        const response = cmd === 'scores.forStudents' ? { [message.data.studentIds[0]]: 42 } : { ok: true };
        const body = JSON.stringify({ id: message.id, ...(failing.has('scoring') ? { err: { status: 500, message: 'down' } } : { response }), isDisposed: true });
        socket.write(`${Buffer.byteLength(body)}#${body}`);
      }
    });
  });
  const root = `http://127.0.0.1:${await listen(http)}`;
  Object.assign(process.env, {
    MONGODB_URI: mongo.getUri(),
    MONGODB_DB_NAME: 'students_test',
    IDENTITY_SERVICE_URL: `${root}/identity`,
    CURRICULUM_SERVICE_URL: `${root}/curriculum`,
    TRAINING_SERVICE_URL: `${root}/training`,
    COMPETITIONS_SERVICE_URL: `${root}/competitions`,
    ECPC_TEAMS_SERVICE_URL: `${root}/ecpc`,
    SCORING_SERVICE_HOST: '127.0.0.1',
    SCORING_SERVICE_PORT: String(await listen(tcp)),
  });
  const { AppModule } = require('../dist/app.module.js');
  app = await NestFactory.create(AppModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
});

after(async () => {
  await app?.close();
  http?.close();
  tcp?.close();
  await mongo?.stop();
  setTimeout(() => process.exit(), 200).unref();
});

beforeEach(() => {
  calls = [];
  messages = [];
  failing = new Set();
  levelComplete = true;
});

const admin = { 'X-User-Id': '1', 'X-User-Role': 'admin' };
const staff = { 'X-User-Id': '2', 'X-User-Role': 'staff' };
const as = (id) => ({ 'X-User-Id': String(id), 'X-User-Role': 'student' });

async function call(method, path, headers = {}, body) {
  const isForm = body instanceof FormData;
  const response = await fetch(base + path, {
    method,
    headers: { ...headers, ...(body && !isForm && { 'Content-Type': 'application/json' }) },
    body: body && (isForm ? body : JSON.stringify(body)),
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  const type = response.headers.get('content-type') ?? '';
  return { status: response.status, headers: response.headers, bytes, body: type.includes('json') && bytes.length ? JSON.parse(bytes) : undefined };
}
async function ok(method, path, headers, body) {
  const response = await call(method, path, headers, body);
  assert.ok(response.status < 300, `${method} ${path}: ${response.status} ${response.bytes}`);
  return response.body;
}

const person = (id, name, extra = {}) => ({
  id, fullNameEn: name, fullNameAr: 'سارة أحمد علي حسن', universityId: `2100${id}`, email: `s${id}@msa.edu.eg`,
  gmail: `s${id}@gmail.com`, dateOfBirth: '2004-05-01', faculty: 'Computer Science', gender: 'female',
  phoneCountryCode: '+20', phone: '1001112222', phone2CountryCode: null, phone2: null, universityYear: 2, ...extra,
});
const register = (level, extra = {}) => ({ level, hasProgrammingBackground: true, vjudgeHandle: 'vj', codeforcesHandle: 'cf', ...extra });
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const upload = (bytes) => {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'image/png' }), 'x.png');
  return form;
};
let yearId;

test('health', async () => {
  assert.deepEqual(await ok('GET', '/health'), { service: 'students-service', status: 'ok' });
});

test('admin creates the current academic year; settings are validated', async () => {
  assert.equal((await call('GET', '/academic-years/current', as(10))).status, 404);
  assert.equal((await call('POST', '/academic-years', staff, { label: 'x' })).status, 403);
  const year = await ok('POST', '/academic-years', admin, { label: '2026/2027', startsOn: '2026-09-01', endsOn: '2027-08-31', isCurrent: true });
  yearId = year.id;
  assert.equal(year.currentSemester, 'first');
  assert.equal(year.attendanceThresholdPercent, 75);
  assert.equal(year.ecpcRegistrationOpen, false);
  assert.equal((await call('POST', '/academic-years', admin, { label: '2026/2027', startsOn: '2026-09-01', endsOn: '2027-08-31' })).status, 409);
  assert.equal((await call('POST', '/academic-years', admin, { label: 'bad', startsOn: '2027-09-01', endsOn: '2027-08-31' })).status, 400);
  assert.equal((await call('PATCH', '/academic-years/current', admin, { attendanceThresholdPercent: 101 })).status, 400);
  const updated = await ok('PATCH', '/academic-years/current', admin, { attendanceThresholdPercent: 60 });
  assert.equal(updated.attendanceThresholdPercent, 60);
  assert.equal((await ok('GET', '/internal/academic-years/current')).id, yearId);
});

test('internal signup creates the student once', async () => {
  await ok('POST', '/internal/students', {}, person(10, 'Sara Ahmed Ali Hassan'));
  await ok('POST', '/internal/students', {}, person(11, 'Omar Khaled Samir Fathy', { universityYear: 1 }));
  await ok('POST', '/internal/students', {}, person(12, 'Mona Adel Nabil Said'));
  assert.equal((await call('POST', '/internal/students', {}, person(13, 'Dup Id Test Name', { universityId: '210010' }))).status, 409);
  assert.deepEqual(await ok('GET', '/internal/students/university-id-taken/210010'), { taken: true });
  assert.deepEqual(await ok('GET', '/internal/students/university-id-taken/999'), { taken: false });
  assert.deepEqual(await ok('GET', '/internal/students/lookup?universityId=210010'), { id: 10 });
  assert.equal((await call('GET', '/internal/students/lookup?universityId=999')).status, 404);
  assert.deepEqual(await ok('GET', '/internal/students/count'), { count: 3 });
});

test('GET /students/me returns the full profile', async () => {
  const me = await ok('GET', '/students/me', as(10));
  assert.equal(me.universityId, '210010');
  assert.equal(me.universityYear, 2);
  assert.equal(me.currentLevel, null);
  assert.equal(me.hasNationalIdFront, false);
  assert.equal(me._id, undefined);
  assert.equal((await call('GET', '/students/me')).status, 401);
  assert.equal((await call('GET', '/students/me', admin)).status, 404);
});

test('profile edit validates, changes the login email first and ignores protected fields', async () => {
  const edit = { email: 's10@msa.edu.eg', universityId: '210010', fullNameEn: 'Sara Ahmed Ali Hassan', nationalId: '30405010101010', icpcEmail: 'i@x.com', icpcFullName: 'Sara H', universityJoinYear: 2023, universityJoinIntake: 'september' };
  await ok('PATCH', '/students/me', as(10), { ...edit, currentLevel: 3, isMaster: true, nationalIdVerified: true });
  let me = await ok('GET', '/students/me', as(10));
  assert.equal(me.nationalId, '30405010101010');
  assert.equal(me.currentLevel, null);
  assert.equal(me.nationalIdVerified, false);
  assert.ok(!calls.some((c) => c.startsWith('PATCH identity')));
  for (const bad of [{ fullNameEn: 'Two Names' }, { gmail: 'a@yahoo.com' }, { dateOfBirth: '2020-01-01' }, { universityYear: 9 }, { phone2: '1', phone2CountryCode: null }, { email: 'nope' }, { universityId: '' }]) {
    assert.equal((await call('PATCH', '/students/me', as(10), bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await call('PATCH', '/students/me', as(10), { universityId: '210011' })).status, 409);
  assert.equal((await call('PATCH', '/students/me', as(10), { email: takenEmail })).status, 409);
  await ok('PATCH', '/students/me', as(10), { email: 'new@msa.edu.eg', phone2: null });
  assert.ok(calls.includes('PATCH identity/internal/profiles/10/email'));
  me = await ok('GET', '/students/me', as(10));
  assert.equal(me.email, 'new@msa.edu.eg');
  failing.add('identity');
  assert.equal((await call('PATCH', '/students/me', as(10), { email: 'other@msa.edu.eg' })).status, 503);
});

test('level registration enforces the rules', async () => {
  assert.equal((await call('POST', '/registrations', as(11), register(2, { hasProgrammingBackground: false }))).status, 400);
  assert.equal((await call('POST', '/registrations', as(10), register(3))).status, 400);
  assert.equal((await call('POST', '/registrations', as(10), register(1, { codeforcesHandle: ' ' }))).status, 400);
  await ok('PATCH', '/academic-years/current', admin, { registrationsLocked: true });
  assert.equal((await call('POST', '/registrations', as(10), register(1))).status, 400);
  await ok('PATCH', '/academic-years/current', admin, { registrationsLocked: false, currentSemester: 'second' });
  assert.equal((await call('POST', '/registrations', as(10), register(1))).status, 400);
  await ok('PATCH', '/academic-years/current', admin, { currentSemester: 'first' });
  await ok('POST', '/registrations', as(10), register('2'));
  assert.equal((await call('POST', '/registrations', as(10), register(1))).status, 409);
  const mine = await ok('GET', '/enrollments/me', as(10));
  assert.equal(mine.current.status, 'pending');
  assert.equal(mine.history[0].academicYearLabel, '2026/2027');
  assert.equal((await ok('GET', '/students/me', as(10))).vjudgeHandle, 'vj');
});

test('approving sets the level and tells scoring; denying removes the request', async () => {
  const [pending] = await ok('GET', '/registrations?status=pending', admin);
  assert.deepEqual(pending.student, { id: 10, fullNameEn: 'Sara Ahmed Ali Hassan', universityId: '210010' });
  assert.equal((await call('POST', `/registrations/${pending.id}/approve`, staff)).status, 403);
  await ok('POST', `/registrations/${pending.id}/approve`, admin);
  const me = await ok('GET', '/students/me', as(10));
  assert.equal(me.currentLevel, 2);
  assert.ok(me.currentLevelStartedAt);
  assert.equal(messages[0].cmd, 'standings.upsert');
  assert.equal(messages[0].data.currentLevel, 2);
  assert.equal((await call('POST', `/registrations/${pending.id}/approve`, admin)).status, 404);

  await ok('POST', '/registrations', as(11), register(1));
  const [other] = await ok('GET', '/registrations?status=pending', admin);
  await ok('DELETE', `/registrations/${other.id}`, admin);
  assert.deepEqual(await ok('GET', '/registrations?status=pending', admin), []);
});

test('roster, pass needs a complete curriculum, then the student advances', async () => {
  const roster = await ok('GET', `/enrollments?level=2&academicYearId=${yearId}&semester=first`, staff);
  assert.equal(roster.length, 1);
  assert.equal(roster[0].studentId, 10);
  assert.equal(roster[0].status, 'active');
  const { enrollmentId } = roster[0];
  assert.equal((await call('POST', '/students/me/advance', as(10))).status, 400);
  levelComplete = false;
  assert.equal((await call('PATCH', `/enrollments/${enrollmentId}/status`, staff, { status: 'passed' })).status, 400);
  failing.add('curriculum');
  assert.equal((await call('PATCH', `/enrollments/${enrollmentId}/status`, staff, { status: 'passed' })).status, 503);
  failing.clear();
  levelComplete = true;
  await ok('PATCH', `/enrollments/${enrollmentId}/status`, staff, { status: 'passed' });
  assert.deepEqual(await ok('GET', '/internal/enrollments/has-passed?studentId=10&level=2'), { passed: true });
  assert.deepEqual(await ok('GET', `/internal/enrollments/check?studentId=10&level=2&academicYearId=${yearId}&semester=first`), { enrolled: true });

  await ok('POST', '/students/me/advance', as(10));
  assert.equal((await ok('GET', '/students/me', as(10))).currentLevel, 3);
  assert.equal(messages.at(-1).data.currentLevel, 3);
});

test('admin assigns levels, one or many', async () => {
  const before = (await ok('GET', '/students/10', admin)).currentLevelStartedAt;
  await ok('PUT', '/students/10/level', admin, { level: '3' });
  assert.equal((await ok('GET', '/students/10', admin)).currentLevelStartedAt, before);
  await ok('PUT', '/students/10/level', admin, { level: 'master' });
  assert.equal((await ok('GET', '/students/10', admin)).isMaster, true);
  assert.equal((await call('PUT', '/students/10/level', admin, { level: '4' })).status, 400);
  assert.deepEqual(await ok('POST', '/students/bulk-level', admin, { studentIds: [11, 12, 999], level: '1' }), { assigned: 2, failed: [999] });
  failing.add('scoring');
  const response = await call('PUT', '/students/11/level', admin, { level: '2' });
  assert.equal(response.status, 503);
  assert.match(response.body.message, /Level saved/);
});

test('admin list, search and filters; staff see no national ID', async () => {
  const all = await ok('GET', '/students', admin);
  assert.deepEqual(all.map((s) => s.fullNameEn.split(' ')[0]), ['Mona', 'Omar', 'Sara']);
  assert.deepEqual(Object.keys(all[0]).sort(), ['currentLevel', 'fullNameEn', 'id', 'isMaster', 'universityId']);
  assert.deepEqual((await ok('GET', '/students?q=sara', admin)).map((s) => s.id), [10]);
  assert.deepEqual((await ok('GET', '/students?q=.*', admin)), []);
  assert.deepEqual((await ok('GET', '/students?level=3', admin)).map((s) => s.id), [10]);
  assert.equal((await call('GET', '/students', staff)).status, 403);
  const seen = await ok('GET', '/students/10', staff);
  assert.equal(seen.nationalId, undefined);
  assert.equal(seen.nationalIdVerified, undefined);
  assert.equal(seen.dateOfBirth, null);
  assert.equal((await ok('GET', '/students/10', admin)).nationalId, '30405010101010');
  assert.equal((await ok('GET', '/students/10/enrollments', staff))[0].academicYearLabel, '2026/2027');
  assert.equal((await call('GET', '/students/10', as(11))).status, 403);
});

test('national ID images: checked by signature, admin-only reads, zip archive', async () => {
  assert.equal((await call('POST', '/students/me/national-id/front', as(10), upload(Buffer.from('<html>')))).status, 400);
  await ok('POST', '/students/me/national-id/front', as(10), upload(png));
  await ok('POST', '/students/me/national-id/back', as(10), upload(png));
  assert.equal((await call('GET', '/students/10/national-id/front', staff)).status, 403);
  const image = await call('GET', '/students/10/national-id/front', admin);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.equal(image.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(image.bytes, png);
  assert.equal((await call('GET', '/students/11/national-id/front', admin)).status, 404);
  await ok('PATCH', '/students/10/national-id-verified', admin, { verified: true });
  assert.deepEqual(await ok('GET', '/students/me/ecpc-eligibility', as(10)), await ok('GET', '/internal/students/10/ecpc-eligibility'));
  const zip = await call('GET', '/students/national-id-archive', admin);
  assert.equal(zip.headers.get('content-type'), 'application/zip');
  assert.equal(zip.bytes.readUInt32LE(0), 0x04034b50);
  assert.ok(zip.bytes.includes('210010_front.png'));
});

test('CSV export has the score, neutralises formulas and leaves the national ID out', async () => {
  const csv = await call('GET', '/students/export.csv?q=sara', admin);
  const text = csv.bytes.toString();
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(text, /National ID verified,Score/);
  assert.match(text, /Master/);
  assert.match(text, /,Yes,42/);
  assert.ok(!text.includes('30405010101010'));
  failing.add('scoring');
  assert.equal((await call('GET', '/students/export.csv', admin)).status, 503);
});

test('internal lookups never carry the national ID', async () => {
  assert.deepEqual(await ok('GET', '/internal/students/names?ids=10,999'), [{ id: 10, fullNameEn: 'Sara Ahmed Ali Hassan', universityId: '210010' }]);
  const [row] = await ok('GET', '/internal/students/batch?ids=10');
  assert.equal(row.nationalId, undefined);
  assert.equal(row.universityYear, 2);
  assert.deepEqual(await ok('GET', '/internal/students/10/handles'), { vjudgeHandle: 'vj', codeforcesHandle: 'cf' });
  assert.deepEqual(await ok('GET', '/internal/students/handles'), [10, 11].map((id) => ({ id, vjudgeHandle: 'vj', codeforcesHandle: 'cf' })));
});

test('the university year moves up once when a new year starts', async () => {
  await ok('POST', '/academic-years', admin, { label: '2027/2028', startsOn: '2027-09-01', endsOn: '2028-08-31', isCurrent: true });
  assert.equal((await ok('GET', '/students/me', as(10))).universityYear, 3);
  assert.equal((await ok('GET', '/students/me', as(10))).universityYear, 3);
});

test('deleting a student cleans every service and can be retried', async () => {
  assert.equal((await call('DELETE', '/students/1', admin)).status, 400);
  failing.add('training');
  const failed = await call('DELETE', '/students/10', admin);
  assert.equal(failed.status, 503);
  assert.match(failed.body.message, /training/);
  assert.equal((await call('GET', '/students/10', admin)).status, 200);
  failing.clear();
  calls = [];
  messages = [];
  await ok('DELETE', '/students/10', admin);
  assert.deepEqual(messages.map((m) => m.cmd), ['scoring.purgeStudent']);
  assert.deepEqual(calls, ['DELETE ecpc/internal/students/10/data', 'DELETE competitions/internal/students/10/data', 'DELETE training/internal/students/10/data', 'DELETE identity/internal/profiles/10']);
  assert.equal((await call('GET', '/students/10', admin)).status, 404);
});

test('request bodies are checked against their DTOs', async () => {
  const wrongType = async (method, path, headers, body) => {
    const response = await call(method, path, headers, body);
    assert.equal(response.status, 400, `${method} ${path}`);
    assert.equal(typeof response.body.message, 'string');
  };
  await wrongType('PATCH', '/students/me', as(11), { phone: 123 });
  await wrongType('PATCH', '/academic-years/current', admin, { registrationsLocked: 'yes' });
  await wrongType('POST', '/academic-years', admin, { label: '2030/2031', startsOn: '2030-09-01', endsOn: '2031-08-31', isCurrent: 'yes' });
  await wrongType('PATCH', '/students/11/national-id-verified', admin, {});
  await wrongType('POST', '/students/bulk-level', admin, { studentIds: 'all', level: '1' });
  await wrongType('POST', '/internal/students', {}, { id: 'x', fullNameEn: 'A', universityId: '1', email: 'a@b.co' });
});

test('every request is logged by the interceptor', async (t) => {
  const log = t.mock.method(console, 'log', () => {});
  await ok('GET', '/students/me', as(11));
  assert.ok(log.mock.calls.some(({ arguments: [line] }) => /^\[students\] GET \/students\/me \d+ms$/.test(line)));
});
