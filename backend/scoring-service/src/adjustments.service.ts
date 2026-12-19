import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import * as check from './common/validate';
import { DatabaseService } from './database';
import { StandingsService } from './standings.service';
import { Adjustment, HIDDEN } from './types';

@Injectable()
export class AdjustmentsService implements OnApplicationBootstrap {
  constructor(
    private readonly db: DatabaseService,
    private readonly standings: StandingsService,
  ) {}

  async onApplicationBootstrap() {
    await this.adjustments.createIndex({ id: 1 }, { unique: true });
    await this.adjustments.createIndex({ studentId: 1 });
  }

  private get adjustments() {
    return this.db.collection<Adjustment>('score_adjustments');
  }

  forStudents(studentIds: number[]) {
    return this.adjustments.find({ studentId: { $in: studentIds } }, { projection: HIDDEN }).toArray();
  }

  async list(studentId: number) {
    const standing = await this.standings.find(studentId);
    if (!standing?.currentLevel) return [];
    const since = standing.currentLevelStartedAt;
    return this.adjustments
      .find(
        { studentId, level: standing.currentLevel, ...(since && { createdAt: { $gte: since } }) },
        { projection: HIDDEN },
      )
      .sort({ createdAt: -1, id: -1 })
      .toArray();
  }

  async create(data: Record<string, unknown>) {
    const studentId = check.id(data.studentId, 'studentId');
    const createdBy = check.id(data.createdBy, 'createdBy');
    const points = data.points;
    if (typeof points !== 'number' || !Number.isInteger(points) || points === 0) {
      throw check.fail(400, 'points must be a non-zero integer');
    }
    const standing = await this.standings.find(studentId);
    if (!standing?.currentLevel) {
      throw check.fail(400, 'Assign this student a level before adjusting their score.');
    }
    const adjustment: Adjustment = {
      id: await this.db.nextId('score_adjustments'),
      studentId,
      level: standing.currentLevel,
      points,
      reason: typeof data.reason === 'string' && data.reason.trim() ? data.reason.trim() : null,
      createdBy,
      createdAt: new Date(),
    };
    await this.adjustments.insertOne({ ...adjustment });
    return adjustment;
  }

  async remove(adjustmentId: number, studentId: number) {
    const { deletedCount } = await this.adjustments.deleteOne({ id: adjustmentId, studentId });
    if (!deletedCount) throw check.fail(404, 'Adjustment does not exist');
    return { removed: true };
  }

  async purge(studentId: number) {
    await this.adjustments.deleteMany({ studentId });
  }
}
