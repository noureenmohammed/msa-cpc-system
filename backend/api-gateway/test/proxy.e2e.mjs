import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { createRequire } from 'node:module';
import { NestFactory } from '@nestjs/core';

const require = createRequire(import.meta.url);
let app, port, upstream;
let seen = [];
let mode = 'echo';

before(async () => {
  upstream = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const [, service, ...rest] = req.url.split('/');
      const url = '/' + rest.join('/');
      const send = (status, type, body, headers = {}) => { res.writeHead(status, { 'Content-Type': type, ...headers }); res.end(body); };
      if (url === '/internal/auth/verify') {
        return req.headers.authorization === 'Bearer good'
          ? send(200, 'application/json', JSON.stringify({ id: 7, role: 'staff' }))
          : send(401, 'application/json', '{}');
      }
      seen.push({ service, method: req.method, url, headers: req.headers, body: Buffer.concat(chunks) });
      if (mode === 'csv') return send(200, 'text/csv', 'a,b', { 'Content-Disposition': 'attachment; filename="x.csv"', 'Cache-Control': 'private, no-store' });
      if (mode === 'conflict') return send(409, 'application/json', JSON.stringify({ statusCode: 409, message: 'taken' }));
      if (mode === 'html') return send(500, 'text/html', '<html>');
      send(req.method === 'POST' ? 201 : 200, 'application/json', JSON.stringify({ service, url }));
    });
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const root = `http://127.0.0.1:${upstream.address().port}`;
  for (const name of ['IDENTITY', 'STUDENTS', 'TRAINING', 'CURRICULUM', 'COMPETITIONS', 'ECPC_TEAMS', 'CONTENT']) {
    process.env[`${name}_SERVICE_URL`] = `${root}/${name.toLowerCase()}`;
  }
  const { AppModule } = require('../dist/app.module.js');
  app = await NestFactory.create(AppModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  port = app.getHttpServer().address().port;
});

after(async () => {
  await app?.close();
  upstream?.close();
  setTimeout(() => process.exit(), 200).unref();
});

beforeEach(() => { seen = []; mode = 'echo'; });

const call = (method, path, { token = 'good', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = httpRequest({ host: '127.0.0.1', port, method, path, headers: { ...(token && { Authorization: `Bearer ${token}` }), ...headers } }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
  });
  req.on('error', reject);
  req.end(body);
});

test('each path prefix goes to its service, with the query string', async () => {
  const routes = {
    '/auth/me': 'identity', '/profiles?role=staff,admin': 'identity', '/students/me': 'students', '/students?q=a&level=2': 'students',
    '/registrations?status=pending': 'students', '/enrollments/me': 'students', '/academic-years/current': 'students',
    '/sessions/mine': 'training', '/attendance/low': 'training', '/problemsets': 'training', '/curriculum/topics?level=1': 'curriculum',
    '/competitions/upcoming': 'competitions', '/events': 'competitions', '/ecpc/status': 'ecpc_teams', '/landing/settings': 'content',
  };
  for (const [path, service] of Object.entries(routes)) {
    const response = await call('GET', path);
    assert.equal(response.status, 200, path);
    assert.deepEqual(JSON.parse(response.text), { service, url: path }, path);
  }
});

test('the verified caller is forwarded; headers sent by the client are not trusted', async () => {
  await call('GET', '/students/me', { headers: { 'X-User-Id': '1', 'X-User-Role': 'admin' } });
  assert.equal(seen[0].headers['x-user-id'], '7');
  assert.equal(seen[0].headers['x-user-role'], 'staff');
  assert.equal(seen[0].headers.authorization, undefined);
  await call('GET', '/auth/me');
  assert.equal(seen[1].headers.authorization, 'Bearer good');
});

test('protected routes need a token; public ones do not', async () => {
  assert.equal((await call('GET', '/students/me', { token: null })).status, 401);
  assert.equal((await call('GET', '/students/me', { token: 'bad' })).status, 401);
  assert.equal((await call('PATCH', '/landing/settings', { token: null })).status, 401);
  assert.deepEqual(seen, []);
  for (const [method, path] of [['POST', '/auth/login'], ['POST', '/auth/signup'], ['GET', '/landing'], ['GET', '/landing/images/abc'], ['GET', '/files/abc']]) {
    const response = await call(method, path, { token: null, headers: { 'X-User-Id': '1', 'X-User-Role': 'admin' } });
    assert.ok(response.status < 300, path);
    assert.equal(seen.at(-1).headers['x-user-id'], undefined);
  }
});

test('internal routes can never be reached', async () => {
  for (const path of ['/internal/students/count', '/students/../internal/students/count', '/students/%2e%2e/internal/students/count', '/landing/%2E%2E/internal/x', '/students/%2e%2e%2finternal/x', '/files/..%5cinternal']) {
    const response = await call('GET', path);
    assert.equal(response.status, 404, path);
  }
  assert.deepEqual(seen.filter((r) => r.url.includes('internal')), []);
});

test('JSON and multipart bodies arrive intact', async () => {
  const json = await call('POST', '/sessions', { headers: { 'Content-Type': 'application/json' }, body: '{"title":"حصة"}' });
  assert.equal(json.status, 201);
  assert.deepEqual(JSON.parse(seen[0].body), { title: 'حصة' });
  const multipart = '--x\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n\r\n\x89PNG\r\n--x--\r\n';
  await call('POST', '/students/me/national-id/front', { headers: { 'Content-Type': 'multipart/form-data; boundary=x', 'Content-Length': Buffer.byteLength(multipart) }, body: multipart });
  assert.equal(seen[1].headers['content-type'], 'multipart/form-data; boundary=x');
  assert.equal(seen[1].body.toString(), multipart);
});

test('downloads keep their headers', async () => {
  mode = 'csv';
  const response = await call('GET', '/students/export.csv');
  assert.equal(response.text, 'a,b');
  assert.equal(response.headers['content-type'], 'text/csv');
  assert.equal(response.headers['content-disposition'], 'attachment; filename="x.csv"');
  assert.equal(response.headers['cache-control'], 'private, no-store');
});

test('downstream errors pass through; a non-JSON error is 502', async () => {
  mode = 'conflict';
  const conflict = await call('GET', '/students/me');
  assert.equal(conflict.status, 409);
  assert.equal(JSON.parse(conflict.text).message, 'taken');
  mode = 'html';
  assert.equal((await call('GET', '/students/me')).status, 502);
});

test('a dead service is 503', async () => {
  const saved = process.env.TRAINING_SERVICE_URL;
  process.env.TRAINING_SERVICE_URL = 'http://127.0.0.1:1';
  assert.equal((await call('GET', '/sessions/mine')).status, 503);
  process.env.TRAINING_SERVICE_URL = saved;
});
