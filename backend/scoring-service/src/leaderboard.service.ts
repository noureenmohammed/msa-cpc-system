import { Injectable } from '@nestjs/common';
import { AdjustmentsService } from './adjustments.service';
import { InputsClient } from './inputs.client';
import { computeScores } from './scoring/formula';
import { StandingsService } from './standings.service';
import type { Level, Standing } from './types';

@Injectable()
export class LeaderboardService {
  constructor(
    private readonly standings: StandingsService,
    private readonly adjustments: AdjustmentsService,
    private readonly inputs: InputsClient,
  ) {}

  private async score(standings: Standing[]) {
    if (!standings.length) return [];
    const [inputs, adjustments] = await Promise.all([
      this.inputs.load(),
      this.adjustments.forStudents(standings.map((s) => s.studentId)),
    ]);
    const scores = computeScores(
      { ...inputs, adjustments },
      standings.map((s) => ({ studentId: s.studentId, level: s.currentLevel!, startedAt: s.currentLevelStartedAt })),
    );
    return standings
      .map((s) => ({
        studentId: s.studentId,
        name: s.fullNameEn,
        level: s.currentLevel!,
        isMaster: s.isMaster,
        score: scores.get(s.studentId)!,
      }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.studentId - b.studentId);
  }

  async global() {
    return this.score(await this.standings.ranked());
  }

  async level(level: Level) {
    return this.score(await this.standings.ranked({ currentLevel: level, isMaster: false }));
  }

  async top(count: number, studentIds?: number[]) {
    const board = await this.score(await this.standings.ranked({}, studentIds));
    return board.slice(0, count).map(({ name: _name, ...entry }) => entry);
  }

  async forStudent(studentId: number) {
    const [entry] = await this.score(await this.standings.ranked({}, [studentId]));
    return entry ? { level: entry.level, score: entry.score } : null;
  }

  async forStudents(studentIds: number[]) {
    const board = await this.score(await this.standings.ranked({}, studentIds));
    return Object.fromEntries(board.map((entry) => [entry.studentId, entry.score]));
  }
}
