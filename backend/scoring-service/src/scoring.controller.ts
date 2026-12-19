import { Controller, UseGuards } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { AdjustmentsService } from './adjustments.service';
import { IdPipe, LevelPipe, payloadPipe } from './common/payload.pipes';
import { ReadOnlyGuard } from './common/read-only.guard';
import * as check from './common/validate';
import { CreateAdjustmentDto } from './dto/adjustment.dto';
import { UpsertStandingDto } from './dto/standing.dto';
import type { Level } from './types';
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
  @UseGuards(ReadOnlyGuard)
  upsertStanding(@Payload(payloadPipe) data: UpsertStandingDto) {
    return this.standings.upsert(data as object as Data);
  }

  @MessagePattern({ cmd: 'standings.remove' })
  @UseGuards(ReadOnlyGuard)
  removeStanding(@Payload('studentId', new IdPipe('studentId')) studentId: number) {
    return this.standings.remove(studentId);
  }

  @MessagePattern({ cmd: 'leaderboard.global' })
  global() {
    return this.leaderboard.global();
  }

  @MessagePattern({ cmd: 'leaderboard.level' })
  level(@Payload('level', LevelPipe) level: Level) {
    return this.leaderboard.level(level);
  }

  @MessagePattern({ cmd: 'leaderboard.top' })
  top(@Payload() data: Data) {
    const studentIds = data.studentIds === undefined ? undefined : check.ids(data.studentIds, 'studentIds');
    return this.leaderboard.top(check.id(data.count, 'count'), studentIds);
  }

  @MessagePattern({ cmd: 'scores.forStudent' })
  scoreFor(@Payload('studentId', new IdPipe('studentId')) studentId: number) {
    return this.leaderboard.forStudent(studentId);
  }

  @MessagePattern({ cmd: 'scores.forStudents' })
  scoresFor(@Payload() data: Data) {
    return this.leaderboard.forStudents(check.ids(data.studentIds, 'studentIds'));
  }

  @MessagePattern({ cmd: 'adjustments.list' })
  listAdjustments(@Payload('studentId', new IdPipe('studentId')) studentId: number) {
    return this.adjustments.list(studentId);
  }

  @MessagePattern({ cmd: 'adjustments.create' })
  @UseGuards(ReadOnlyGuard)
  createAdjustment(@Payload(payloadPipe) data: CreateAdjustmentDto) {
    return this.adjustments.create(data as object as Data);
  }

  @MessagePattern({ cmd: 'adjustments.delete' })
  @UseGuards(ReadOnlyGuard)
  deleteAdjustment(
    @Payload('id', new IdPipe('id')) id: number,
    @Payload('studentId', new IdPipe('studentId')) studentId: number,
  ) {
    return this.adjustments.remove(id, studentId);
  }

  @MessagePattern({ cmd: 'scoring.purgeStudent' })
  @UseGuards(ReadOnlyGuard)
  async purge(@Payload('studentId', new IdPipe('studentId')) studentId: number) {
    await this.adjustments.purge(studentId);
    return this.standings.remove(studentId);
  }
}
