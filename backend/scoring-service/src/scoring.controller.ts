import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { AdjustmentsService } from './adjustments.service';
import * as check from './common/validate';
import { LeaderboardService } from './leaderboard.service';
import { StandingsService } from './standings.service';

type Data = Record<string, unknown>;

// No URLs here: every handler answers a TCP message pattern.
@Controller()
export class ScoringController {
  constructor(
    private readonly standings: StandingsService,
    private readonly adjustments: AdjustmentsService,
    private readonly leaderboard: LeaderboardService,
  ) {}

  @MessagePattern({ cmd: 'scoring.health' })
  health() {
    return { service: 'scoring-service', transport: 'tcp', status: 'ok' };
  }

  @MessagePattern({ cmd: 'standings.upsert' })
  upsertStanding(@Payload() data: Data) {
    return this.standings.upsert(data);
  }

  @MessagePattern({ cmd: 'standings.remove' })
  removeStanding(@Payload() data: Data) {
    return this.standings.remove(check.id(data.studentId, 'studentId'));
  }

  @MessagePattern({ cmd: 'leaderboard.global' })
  global() {
    return this.leaderboard.global();
  }

  @MessagePattern({ cmd: 'leaderboard.level' })
  level(@Payload() data: Data) {
    return this.leaderboard.level(check.level(data.level));
  }

  @MessagePattern({ cmd: 'leaderboard.top' })
  top(@Payload() data: Data) {
    const studentIds = data.studentIds === undefined ? undefined : check.ids(data.studentIds, 'studentIds');
    return this.leaderboard.top(check.id(data.count, 'count'), studentIds);
  }

  @MessagePattern({ cmd: 'scores.forStudent' })
  scoreFor(@Payload() data: Data) {
    return this.leaderboard.forStudent(check.id(data.studentId, 'studentId'));
  }

  @MessagePattern({ cmd: 'scores.forStudents' })
  scoresFor(@Payload() data: Data) {
    return this.leaderboard.forStudents(check.ids(data.studentIds, 'studentIds'));
  }

  @MessagePattern({ cmd: 'adjustments.list' })
  listAdjustments(@Payload() data: Data) {
    return this.adjustments.list(check.id(data.studentId, 'studentId'));
  }

  @MessagePattern({ cmd: 'adjustments.create' })
  createAdjustment(@Payload() data: Data) {
    return this.adjustments.create(data);
  }

  @MessagePattern({ cmd: 'adjustments.delete' })
  deleteAdjustment(@Payload() data: Data) {
    return this.adjustments.remove(check.id(data.id, 'id'), check.id(data.studentId, 'studentId'));
  }

  @MessagePattern({ cmd: 'scoring.purgeStudent' })
  async purge(@Payload() data: Data) {
    const studentId = check.id(data.studentId, 'studentId');
    await this.adjustments.purge(studentId);
    return this.standings.remove(studentId);
  }
}
