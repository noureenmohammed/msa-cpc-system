import type { Level } from '../types';

export type ScoreTarget = { studentId: number; level: Level; startedAt: Date | null };

export type ScoreData = {
  attendance: { studentId: number; level: Level; sessionDate: string }[];
  problemsets: { id: number; level: Level; createdAt: string }[];
  completions: { problemsetId: number; studentId: number; solvedCount: number }[];
  competitions: { id: number; level: Level | null; heldOn: string; scoreMultiplier: number; completionBonusPoints: number }[];
  results: { competitionId: number; studentId: number; solvedCount: number }[];
  eventAttendance: { studentId: number; attendanceCount: number; recordedAt: string }[];
  adjustments: { studentId: number; level: Level; points: number; createdAt: Date }[];
};

const ATTENDANCE_POINTS = 5;
const EVENT_POINTS = 10;
const BONUS_BY_PLACE = [10, 7, 5, 3, 3];

function groupBy<T>(rows: T[], key: (row: T) => number): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

function rankBonuses(entries: { studentId: number; solvedCount: number }[]): Map<number, number> {
  const sorted = [...entries].sort((a, b) => b.solvedCount - a.solvedCount);
  const bonuses = new Map<number, number>();
  let place = 0;
  sorted.forEach((entry, index) => {
    if (index === 0 || entry.solvedCount !== sorted[index - 1].solvedCount) place = index;
    bonuses.set(entry.studentId, entry.solvedCount > 0 ? (BONUS_BY_PLACE[place] ?? 0) : 0);
  });
  return bonuses;
}

export function computeScores(data: ScoreData, targets: ScoreTarget[]): Map<number, number> {
  const attendance = groupBy(data.attendance, (r) => r.studentId);
  const completions = groupBy(data.completions, (r) => r.studentId);
  const results = groupBy(data.results, (r) => r.studentId);
  const events = groupBy(data.eventAttendance, (r) => r.studentId);
  const adjustments = groupBy(data.adjustments, (r) => r.studentId);
  const problemsets = new Map(data.problemsets.map((p) => [p.id, p]));
  const competitions = new Map(data.competitions.map((c) => [c.id, c]));
  const bonuses = new Map(
    [...groupBy(data.completions, (r) => r.problemsetId)].map(([id, rows]) => [id, rankBonuses(rows)]),
  );

  return new Map(
    targets.map(({ studentId, level, startedAt }) => {
      const from = startedAt?.getTime() ?? 0;
      const fromDate = new Date(from).toISOString().slice(0, 10);
      let score = 0;

      for (const row of attendance.get(studentId) ?? []) {
        if (row.level === level && row.sessionDate >= fromDate) score += ATTENDANCE_POINTS;
      }
      for (const row of completions.get(studentId) ?? []) {
        const set = problemsets.get(row.problemsetId);
        if (!set || set.level !== level || Date.parse(set.createdAt) < from) continue;
        score += row.solvedCount + (bonuses.get(set.id)?.get(studentId) ?? 0);
      }
      for (const row of results.get(studentId) ?? []) {
        const contest = competitions.get(row.competitionId);
        if (!contest) continue;
        if (contest.level !== null && (contest.level !== level || contest.heldOn < fromDate)) continue;
        score += row.solvedCount * contest.scoreMultiplier + contest.completionBonusPoints;
      }
      for (const row of events.get(studentId) ?? []) {
        if (Date.parse(row.recordedAt) >= from) score += row.attendanceCount * EVENT_POINTS;
      }
      for (const row of adjustments.get(studentId) ?? []) {
        if (row.level === level && row.createdAt.getTime() >= from) score += row.points;
      }
      return [studentId, score];
    }),
  );
}
