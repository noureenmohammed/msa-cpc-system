import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createTcp } from 'node:net';
import { createRequire } from 'node:module';
import { NestFactory } from '@nestjs/core';

const require = createRequire(import.meta.url);
let app, base, identity, scoring;
let sent = [];
let reply;
let identityDown = false;

const users = { 'student-token': { id: 5, role: 'student' }, 'staff-token': { id: 2, role: 'staff' }, 'admin-token': { id: 1, role: 'admin' } };

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

before(async () => {
  identity = createServer((req, res) => {
    const user = users[(req.headers.authorization ?? '').replace('Bearer ', '')];
    const status = identityDown ? 500 : req.url !== '/internal/auth/verify' ? 404 : user ? 200 : 401;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? user : { statusCode: status, message: 'Invalid token' }));
  });
  scoring = createTcp((socket) => {
    let buffer = '';
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      buffer += chunk;
      for (let at = buffer.indexOf('#'); at > 0; at = buffer.indexOf('#')) {
        const length = Number(buffer.slice(0, at));
        if (buffer.length < at + 1 + length) return;
        const message = JSON.parse(buffer.slice(at + 1, at + 1 + length));
        buffer = buffer.slice(at + 1 + length);
        sent.push({ cmd: message.pattern.cmd, data: message.data });
        const body = JSON.stringify({ id: message.id, ...reply, isDisposed: true });
        socket.write(`${body.length}#${body}`);
      }
    });
  });
  Object.assign(process.env, {
    IDENTITY_SERVICE_URL: `http://127.0.0.1:${await listen(identity)}`,
    SCORING_SERVICE_HOST: '127.0.0.1',
    SCORING_SERVICE_PORT: String(await listen(scoring)),
  });
  const { AppModule } = require('../dist/app.module.js');
  app = await NestFactory.create(AppModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
});

after(async () => {
  await app?.close();
  identity?.close();
  scoring?.close();
  setTimeout(() => process.exit(), 200).unref();
});

beforeEach(() => {
  sent = [];
  reply = { response: { ok: true } };
  identityDown = false;
});

const call = async (method, path, who, body) => {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(who && { Authorization: `Bearer ${who}-token` }) },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
};

const routes = [
  ['GET', '/leaderboard', 'student', 'leaderboard.global', {}],
  ['GET', '/leaderboard/2', 'student', 'leaderboard.level', { level: 2 }],
  ['GET', '/scores/me', 'student', 'scores.forStudent', { studentId: 5 }],
  ['GET', '/scores/students/9', 'staff', 'scores.forStudent', { studentId: 9 }],
  ['GET', '/students/9/score-adjustments', 'admin', 'adjustments.list', { studentId: 9 }],
  ['DELETE', '/students/9/score-adjustments/4', 'admin', 'adjustments.delete', { id: 4, studentId: 9 }],
];

for (const [method, path, role, cmd, data] of routes) {
  test(`${method} ${path} sends ${cmd} for ${role}`, async () => {
    const response = await call(method, path, role);
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { ok: true });
    assert.deepEqual(sent, [{ cmd, data }]);
  });
}

test('POST score-adjustments takes studentId from the URL and createdBy from the token', async () => {
  const response = await call('POST', '/students/9/score-adjustments', 'admin', { points: -3, reason: 'late', studentId: 1, createdBy: 77 });
  assert.equal(response.status, 201);
  assert.deepEqual(sent, [{ cmd: 'adjustments.create', data: { studentId: 9, points: -3, reason: 'late', createdBy: 1 } }]);
});

test('no token or a bad one is 401 and nothing reaches scoring', async () => {
  for (const who of [undefined, 'nobody']) {
    assert.equal((await call('GET', '/leaderboard', who)).status, 401);
    assert.equal((await call('POST', '/students/9/score-adjustments', who, { points: 5 })).status, 401);
  }
  assert.deepEqual(sent, []);
});

test('a lower role is 403; a higher role passes', async () => {
  assert.equal((await call('GET', '/scores/students/9', 'student')).status, 403);
  assert.equal((await call('POST', '/students/9/score-adjustments', 'staff', { points: 5 })).status, 403);
  assert.equal((await call('DELETE', '/students/9/score-adjustments/4', 'student')).status, 403);
  assert.deepEqual(sent, []);
  assert.equal((await call('GET', '/leaderboard', 'admin')).status, 200);
});

test('identity-service being down is 503', async () => {
  identityDown = true;
  assert.equal((await call('GET', '/leaderboard', 'admin')).status, 503);
  assert.deepEqual(sent, []);
});

test('a non-numeric id or level is 400', async () => {
  assert.equal((await call('GET', '/scores/students/abc', 'admin')).status, 400);
  assert.equal((await call('GET', '/leaderboard/x', 'admin')).status, 400);
  assert.deepEqual(sent, []);
});

test('a student with no level gets JSON null, not an empty body', async () => {
  reply = { response: null };
  const response = await call('GET', '/scores/me', 'student');
  assert.equal(response.status, 200);
  assert.equal(response.body, null);
});

test('an RpcException status from scoring is passed on', async () => {
  reply = { err: { status: 404, message: 'Adjustment does not exist' } };
  const response = await call('DELETE', '/students/9/score-adjustments/4', 'admin');
  assert.equal(response.status, 404);
  assert.equal(response.body.message, 'Adjustment does not exist');
});
