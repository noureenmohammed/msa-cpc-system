import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createSocket } from 'node:net';
import { createRequire } from 'node:module';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NestFactory } from '@nestjs/core';
import { ClientProxyFactory, Transport } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';

const require = createRequire(import.meta.url);
let mongo, app, client, training, competitions;
let down = null;

const trainingData = {
  attendance: [{ studentId: 1, level: 1, sessionDate: '2026-10-05' }, { studentId: 2, level: 1, sessionDate: '2026-10-05' }],
  problemsets: [], completions: [],
};
const competitionsData = {
  competitions: [{ id: 1, level: null, heldOn: '2026-10-06', scoreMultiplier: 5, completionBonusPoints: 0 }],
  results: [{ competitionId: 1, studentId: 3, solvedCount: 4 }, { competitionId: 1, studentId: 2, solvedCount: 1 }],
  eventAttendance: [],
};

const fake = (name, body) => new Promise((resolve) => {
  const server = createServer((req, res) => {
    const ok = down !== name && req.url === '/internal/score-inputs';
    res.writeHead(ok ? 200 : 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(ok ? body : { message: 'down' }));
  }).listen(0, () => resolve(server));
});
const freePort = () => new Promise((resolve) => {
  const s = createSocket().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

const send = (cmd, data = {}) => firstValueFrom(client.send({ cmd }, data));
const fails = (cmd, data, status) => assert.rejects(send(cmd, data), (e) => {
  assert.equal(e.status, status, JSON.stringify(e));
  assert.equal(typeof e.message, 'string');
  return true;
});
const standing = (studentId, fullNameEn, currentLevel, extra = {}) =>
  send('standings.upsert', { studentId, fullNameEn, currentLevel, isMaster: false, ...extra });

before(async () => {
  mongo = await MongoMemoryServer.create();
  training = await fake('training', trainingData);
  competitions = await fake('competitions', competitionsData);
  Object.assign(process.env, {
    MONGODB_URI: mongo.getUri(),
    MONGODB_DB_NAME: 'scoring_test',
    TRAINING_SERVICE_URL: `http://127.0.0.1:${training.address().port}`,
    COMPETITIONS_SERVICE_URL: `http://127.0.0.1:${competitions.address().port}`,
    SCORE_CACHE_SECONDS: '0',
  });
  const port = await freePort();
  const { AppModule } = require('../dist/app.module.js');
  app = await NestFactory.createMicroservice(AppModule, {
    transport: Transport.TCP, options: { host: '127.0.0.1', port }, logger: false,
  });
  await app.listen();
  client = ClientProxyFactory.create({ transport: Transport.TCP, options: { host: '127.0.0.1', port } });
  await client.connect();
});

after(async () => {
  client?.close();
  await app?.close();
  training?.close();
  competitions?.close();
  await mongo?.stop();
});

test('scoring.health', async () => {
  assert.deepEqual(await send('scoring.health'), { service: 'scoring-service', transport: 'tcp', status: 'ok' });
});

test('standings.upsert stores the standing and replaces it on the next call', async () => {
  await standing(1, 'Old Name', 1);
  const stored = await standing(1, 'Sara Ahmed Ali Hassan', 1, { currentLevelStartedAt: '2026-10-01T00:00:00.000Z' });
  assert.equal(stored.fullNameEn, 'Sara Ahmed Ali Hassan');
  assert.equal(stored.currentLevelStartedAt, '2026-10-01T00:00:00.000Z');
  assert.equal(stored._id, undefined);
  await standing(2, 'Omar Khaled Samir Fathy', 1);
  await standing(3, 'Mona Adel Nabil Said', 3, { isMaster: true });
  await standing(4, 'No Level Yet Student', null);
});

test('standings.upsert rejects bad input', async () => {
  await fails('standings.upsert', { studentId: 'x', fullNameEn: 'A', currentLevel: 1 }, 400);
  await fails('standings.upsert', { studentId: 9, fullNameEn: ' ', currentLevel: 1 }, 400);
  await fails('standings.upsert', { studentId: 9, fullNameEn: 'A', currentLevel: 4 }, 400);
  await fails('standings.upsert', { studentId: 9, fullNameEn: 'A', currentLevel: 1, currentLevelStartedAt: 'soon' }, 400);
});

test('leaderboard.global ranks everyone with a level, masters included', async () => {
  assert.deepEqual(await send('leaderboard.global'), [
    { studentId: 3, name: 'Mona Adel Nabil Said', level: 3, isMaster: true, score: 20 },
    { studentId: 2, name: 'Omar Khaled Samir Fathy', level: 1, isMaster: false, score: 10 },
    { studentId: 1, name: 'Sara Ahmed Ali Hassan', level: 1, isMaster: false, score: 5 },
  ]);
});

test('leaderboard.level lists only non-masters of that level', async () => {
  assert.deepEqual((await send('leaderboard.level', { level: 1 })).map((r) => r.studentId), [2, 1]);
  assert.deepEqual(await send('leaderboard.level', { level: 3 }), []);
  await fails('leaderboard.level', { level: 7 }, 400);
});

test('leaderboard.top returns the best N, optionally among given ids', async () => {
  assert.deepEqual(await send('leaderboard.top', { count: 1 }), [{ studentId: 3, level: 3, isMaster: true, score: 20 }]);
  assert.deepEqual((await send('leaderboard.top', { count: 5, studentIds: [1, 2] })).map((r) => r.studentId), [2, 1]);
  await fails('leaderboard.top', { count: -1 }, 400);
});

test('scores.forStudent and scores.forStudents', async () => {
  assert.deepEqual(await send('scores.forStudent', { studentId: 2 }), { level: 1, score: 10 });
  assert.equal(await send('scores.forStudent', { studentId: 4 }), null);
  assert.equal(await send('scores.forStudent', { studentId: 999 }), null);
  assert.deepEqual(await send('scores.forStudents', { studentIds: [1, 2, 4] }), { 1: 5, 2: 10 });
});

test('adjustments are created, listed newest first, counted and deleted', async () => {
  const first = await send('adjustments.create', { studentId: 1, points: 20, reason: ' helped out ', createdBy: 100 });
  assert.equal(first.id, 1);
  assert.equal(first.level, 1);
  assert.equal(first.reason, 'helped out');
  const second = await send('adjustments.create', { studentId: 1, points: -3, createdBy: 100 });
  assert.equal(second.reason, null);
  assert.deepEqual((await send('adjustments.list', { studentId: 1 })).map((a) => a.id), [2, 1]);
  assert.deepEqual(await send('scores.forStudent', { studentId: 1 }), { level: 1, score: 22 });
  await fails('adjustments.delete', { id: 1, studentId: 2 }, 404);
  assert.deepEqual(await send('adjustments.delete', { id: 1, studentId: 1 }), { removed: true });
  assert.deepEqual(await send('scores.forStudent', { studentId: 1 }), { level: 1, score: 2 });
});

test('adjustments need a level and non-zero integer points', async () => {
  await fails('adjustments.create', { studentId: 4, points: 5, createdBy: 100 }, 400);
  await fails('adjustments.create', { studentId: 1, points: 0, createdBy: 100 }, 400);
  await fails('adjustments.create', { studentId: 1, points: 1.5, createdBy: 100 }, 400);
  assert.deepEqual(await send('adjustments.list', { studentId: 4 }), []);
});

test('advancing a level resets the score and hides old adjustments', async () => {
  await standing(1, 'Sara Ahmed Ali Hassan', 2, { currentLevelStartedAt: new Date(Date.now() + 1000).toISOString() });
  assert.deepEqual(await send('scores.forStudent', { studentId: 1 }), { level: 2, score: 0 });
  assert.deepEqual(await send('adjustments.list', { studentId: 1 }), []);
});

test('a source being down is a 503, never a partial score', async () => {
  for (const name of ['training', 'competitions']) {
    down = name;
    await fails('leaderboard.global', {}, 503);
    await fails('scores.forStudent', { studentId: 2 }, 503);
  }
  down = null;
});

test('standings.remove and scoring.purgeStudent', async () => {
  await send('adjustments.create', { studentId: 2, points: 5, createdBy: 100 });
  assert.deepEqual(await send('standings.remove', { studentId: 2 }), { removed: true });
  assert.equal(await send('scores.forStudent', { studentId: 2 }), null);
  await standing(2, 'Omar Khaled Samir Fathy', 1);
  assert.equal((await send('adjustments.list', { studentId: 2 })).length, 1);
  assert.deepEqual(await send('scoring.purgeStudent', { studentId: 2 }), { removed: true });
  assert.equal(await send('scores.forStudent', { studentId: 2 }), null);
  await standing(2, 'Omar Khaled Samir Fathy', 1);
  assert.deepEqual(await send('adjustments.list', { studentId: 2 }), []);
});

test('payloads are checked against their DTOs', async () => {
  await fails('standings.upsert', { studentId: 9, fullNameEn: 'Nour Sami Adel Kamal', currentLevel: 1, isMaster: 'yes' }, 400);
  await fails('adjustments.create', { studentId: 2, points: 5, createdBy: 100, reason: 42 }, 400);
});

test('the read-only guard blocks writes but not reads', async () => {
  process.env.SCORING_READ_ONLY = 'true';
  try {
    await fails('standings.upsert', { studentId: 2, fullNameEn: 'Omar Khaled Samir Fathy', currentLevel: 1, isMaster: false }, 503);
    await fails('adjustments.create', { studentId: 2, points: 5, createdBy: 100 }, 503);
    await fails('scoring.purgeStudent', { studentId: 2 }, 503);
    assert.ok(Array.isArray(await send('leaderboard.global')));
  } finally {
    delete process.env.SCORING_READ_ONLY;
  }
});

test('every message is logged by the interceptor', async (t) => {
  const log = t.mock.method(console, 'log', () => {});
  await send('scoring.health');
  assert.ok(log.mock.calls.some(({ arguments: [line] }) => /^\[scoring\] scoring\.health \d+ms$/.test(line)));
});
