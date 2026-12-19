import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import * as check from './common/validate';
import { DatabaseService } from './database';
import { HIDDEN, Standing } from './types';

@Injectable()
export class StandingsService implements OnApplicationBootstrap {
  constructor(private readonly db: DatabaseService) {}

  async onApplicationBootstrap() {
    await this.standings.createIndex({ studentId: 1 }, { unique: true });
  }

  private get standings() {
    return this.db.collection<Standing>('leaderboard_standings');
  }

  find(studentId: number) {
    return this.standings.findOne({ studentId }, { projection: HIDDEN });
  }

  ranked(filter: Partial<Pick<Standing, 'currentLevel' | 'isMaster'>> = {}, studentIds?: number[]) {
    return this.standings
      .find(
        { currentLevel: { $ne: null }, ...filter, ...(studentIds && { studentId: { $in: studentIds } }) },
        { projection: HIDDEN },
      )
      .toArray();
  }

  async upsert(data: Record<string, unknown>) {
    const studentId = check.id(data.studentId, 'studentId');
    const standing: Standing = {
      studentId,
      fullNameEn: check.text(data.fullNameEn, 'fullNameEn'),
      currentLevel: data.currentLevel === null ? null : check.level(data.currentLevel),
      currentLevelStartedAt: check.optionalDate(data.currentLevelStartedAt, 'currentLevelStartedAt'),
      isMaster: data.isMaster === true,
      updatedAt: new Date(),
    };
    await this.standings.updateOne({ studentId }, { $set: standing }, { upsert: true });
    return standing;
  }

  async remove(studentId: number) {
    await this.standings.deleteOne({ studentId });
    return { removed: true };
  }
}
