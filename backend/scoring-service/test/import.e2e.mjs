import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';

test('import:supabase loads standings and adjustments with new ids, and is safe to re-run', async () => {
  const mongo = await MongoMemoryServer.create();
  const client = new MongoClient(mongo.getUri());
  try {
    const dir = mkdtempSync(join(tmpdir(), 'scoring-import-'));
    const write = (file, rows) => writeFileSync(join(dir, file), JSON.stringify(rows));
    write('identity-id-map.json', { s1: 11, a1: 2 });
    write('leaderboard_standings.json', [
      { student_id: 's1', full_name_en: 'Sara Ahmed Ali Hassan', current_level: 2, current_level_started_at: '2026-10-01T00:00:00+00:00', is_master: false, updated_at: '2026-10-02T00:00:00+00:00' },
      { student_id: 'unknown', full_name_en: 'Nobody', current_level: 1, current_level_started_at: null, is_master: false },
    ]);
    write('score_adjustments.json', [
      { id: 'adj-1', student_id: 's1', level: 2, points: -4, reason: null, created_by: 'a1', created_at: '2026-10-03T00:00:00+00:00' },
    ]);
    const env = { ...process.env, MONGODB_URI: mongo.getUri(), MONGODB_DB_NAME: 'import_test' };
    const run = () => promisify(execFile)(process.execPath, ['scripts/import-from-supabase.ts', dir], { env });
    await run();
    await run();

    await client.connect();
    const db = client.db('import_test');
    const standings = await db.collection('leaderboard_standings').find({}, { projection: { _id: 0 } }).toArray();
    assert.equal(standings.length, 1);
    assert.equal(standings[0].studentId, 11);
    assert.equal(standings[0].currentLevel, 2);
    assert.deepEqual(standings[0].currentLevelStartedAt, new Date('2026-10-01T00:00:00Z'));
    const adjustments = await db.collection('score_adjustments').find({}, { projection: { _id: 0 } }).toArray();
    assert.equal(adjustments.length, 1);
    assert.equal(adjustments[0].id, 1);
    assert.equal(adjustments[0].studentId, 11);
    assert.equal(adjustments[0].createdBy, 2);
    assert.equal(adjustments[0].points, -4);
    assert.equal((await db.collection('counters').findOne({ _id: 'score_adjustments' })).value, 1);
  } finally {
    await client.close();
    await mongo.stop();
  }
});
