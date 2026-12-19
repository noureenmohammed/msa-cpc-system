import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MongoClient } from 'mongodb';

if (existsSync('.env')) process.loadEnvFile('.env');

type Row = Record<string, unknown>;

const dir = process.argv[2];
const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB_NAME;
if (!dir) {
  console.error('Usage: npm run import:supabase -- <export-dir>');
  process.exit(1);
}
if (!uri || !dbName || uri.includes('<db_password>')) {
  console.error('Set MONGODB_URI and MONGODB_DB_NAME in scoring-service/.env first.');
  process.exit(1);
}

const readJson = <T>(file: string): T => {
  const path = join(dir, file);
  if (!existsSync(path)) {
    console.error(`Missing ${path}`);
    process.exit(1);
  }
  return JSON.parse(readFileSync(path, 'utf8')) as T;
};

const accountIds = readJson<Record<string, number>>('identity-id-map.json');
const standingRows = readJson<Row[]>('leaderboard_standings.json');
const adjustmentRows = readJson<Row[]>('score_adjustments.json');
const when = (value: unknown) => (typeof value === 'string' ? new Date(value) : null);
const problems: string[] = [];

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
try {
  await client.connect();
  const db = client.db(dbName);

  const standings = db.collection('leaderboard_standings');
  await standings.createIndex({ studentId: 1 }, { unique: true });
  let added = 0;
  for (const row of standingRows) {
    const studentId = accountIds[row.student_id as string];
    if (studentId === undefined) {
      problems.push(`standing: student ${row.student_id} not in identity-id-map.json, skipped`);
      continue;
    }
    const result = await standings.updateOne(
      { studentId },
      {
        $setOnInsert: {
          studentId,
          fullNameEn: String(row.full_name_en ?? ''),
          currentLevel: row.current_level ?? null,
          currentLevelStartedAt: when(row.current_level_started_at),
          isMaster: row.is_master === true,
          updatedAt: when(row.updated_at) ?? new Date(),
        },
      },
      { upsert: true },
    );
    added += result.upsertedCount;
  }
  console.log(`leaderboard_standings: ${standingRows.length} in export, inserted ${added}, now ${await standings.countDocuments()}`);

  const adjustments = db.collection('score_adjustments');
  await adjustments.createIndex({ legacyId: 1 }, { unique: true, sparse: true });
  added = 0;
  for (const row of adjustmentRows) {
    if (await adjustments.findOne({ legacyId: row.id })) continue;
    const studentId = accountIds[row.student_id as string];
    const createdBy = accountIds[row.created_by as string];
    if (studentId === undefined || createdBy === undefined) {
      problems.push(`adjustment ${row.id}: student or admin not in identity-id-map.json, skipped`);
      continue;
    }
    const counter = await db.collection<{ _id: string; value: number }>('counters').findOneAndUpdate(
      { _id: 'score_adjustments' },
      { $inc: { value: 1 } },
      { upsert: true, returnDocument: 'after' },
    );
    await adjustments.insertOne({
      id: counter!.value,
      studentId,
      level: row.level,
      points: row.points,
      reason: typeof row.reason === 'string' && row.reason.trim() ? row.reason : null,
      createdBy,
      createdAt: when(row.created_at) ?? new Date(),
      legacyId: row.id,
    });
    added++;
  }
  console.log(`score_adjustments: ${adjustmentRows.length} in export, inserted ${added}, now ${await adjustments.countDocuments()}`);

  console.log(`problems: ${problems.length}`);
  for (const line of problems) console.log('  ' + line);
} finally {
  await client.close();
}
