import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeScores } from '../dist/scoring/formula.js';

const data = (over = {}) => ({
  attendance: [], problemsets: [], completions: [], competitions: [], results: [], eventAttendance: [], adjustments: [], ...over,
});
const target = (studentId = 1, level = 1, startedAt = '2026-03-10T15:00:00.000Z') => ({
  studentId, level, startedAt: startedAt && new Date(startedAt),
});
const score = (over, t = target()) => computeScores(data(over), [t]).get(t.studentId);

test('a student with no activity scores 0', () => {
  assert.equal(score({}), 0);
});

test('attendance: 5 per session at this level on or after the UTC date of the window start', () => {
  const attendance = [
    { studentId: 1, level: 1, sessionDate: '2026-03-10' },
    { studentId: 1, level: 1, sessionDate: '2026-03-09' },
    { studentId: 1, level: 2, sessionDate: '2026-03-20' },
    { studentId: 2, level: 1, sessionDate: '2026-03-20' },
  ];
  assert.equal(score({ attendance }), 5);
});

test('problemsets: solved count plus rank bonus 10/7/5/3/3, ties share a place, 0 solved gets none', () => {
  const problemsets = [{ id: 1, level: 1, createdAt: '2026-03-11T00:00:00.000Z' }];
  const solved = { 1: 9, 2: 9, 3: 7, 4: 6, 5: 5, 6: 4, 7: 0 };
  const completions = Object.entries(solved).map(([id, n]) => ({ problemsetId: 1, studentId: Number(id), solvedCount: n }));
  const targets = Object.keys(solved).map((id) => target(Number(id)));
  const scores = computeScores(data({ problemsets, completions }), targets);
  assert.deepEqual([...scores.values()], [19, 19, 12, 9, 8, 4, 0]);
});

test('problemsets created before the window or at another level do not count', () => {
  const problemsets = [
    { id: 1, level: 1, createdAt: '2026-03-10T14:59:59.000Z' },
    { id: 2, level: 2, createdAt: '2026-04-01T00:00:00.000Z' },
  ];
  const completions = [1, 2].map((problemsetId) => ({ problemsetId, studentId: 1, solvedCount: 4 }));
  assert.equal(score({ problemsets, completions }), 0);
});

test('contests: classic always count; level contests only at this level inside the window', () => {
  const contest = (id, level, heldOn) => ({ id, level, heldOn, scoreMultiplier: 5, completionBonusPoints: 2 });
  const competitions = [
    contest(1, null, '2020-01-01'),
    contest(2, 1, '2026-03-10'),
    contest(3, 1, '2026-03-09'),
    contest(4, 2, '2026-04-01'),
  ];
  const results = [1, 2, 3, 4, 99].map((competitionId) => ({ competitionId, studentId: 1, solvedCount: 3 }));
  assert.equal(score({ competitions, results }), 34);
});

test('events: 10 per attendance count recorded at or after the window start instant', () => {
  const eventAttendance = [
    { studentId: 1, attendanceCount: 2, recordedAt: '2026-03-10T15:00:00.000Z' },
    { studentId: 1, attendanceCount: 5, recordedAt: '2026-03-10T14:00:00.000Z' },
  ];
  assert.equal(score({ eventAttendance }), 20);
});

test('adjustments: signed points at this level inside the window', () => {
  const adjustment = (level, points, createdAt) => ({ studentId: 1, level, points, createdAt: new Date(createdAt) });
  const adjustments = [
    adjustment(1, 20, '2026-03-11'),
    adjustment(1, -7, '2026-03-12'),
    adjustment(2, 100, '2026-03-12'),
    adjustment(1, 100, '2026-03-01'),
  ];
  assert.equal(score({ adjustments }), 13);
});

test('no window start counts everything', () => {
  const attendance = [{ studentId: 1, level: 1, sessionDate: '1999-01-01' }];
  assert.equal(score({ attendance }, target(1, 1, null)), 5);
});
