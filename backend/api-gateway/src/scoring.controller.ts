import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { GatewayService } from './gateway.service';
import { CurrentCaller, MinRole, RolesGuard } from './roles.guard';
import type { Caller } from './roles.guard';

@Controller()
@UseGuards(RolesGuard)
export class ScoringController {
  constructor(private readonly gateway: GatewayService) {}

  @Get('leaderboard')
  @MinRole('student')
  leaderboard() {
    return this.gateway.sendToScoring('leaderboard.global');
  }

  @Get('leaderboard/:level')
  @MinRole('student')
  levelBoard(@Param('level', ParseIntPipe) level: number) {
    return this.gateway.sendToScoring('leaderboard.level', { level });
  }

  @Get('scores/me')
  @MinRole('student')
  myScore(@CurrentCaller() caller: Caller, @Res() response: Response) {
    return this.score(caller.id, response);
  }

  @Get('scores/students/:id')
  @MinRole('staff')
  studentScore(@Param('id', ParseIntPipe) studentId: number, @Res() response: Response) {
    return this.score(studentId, response);
  }

  private async score(studentId: number, response: Response) {
    response.json(await this.gateway.sendToScoring('scores.forStudent', { studentId }));
  }

  @Get('students/:id/score-adjustments')
  @MinRole('admin')
  adjustments(@Param('id', ParseIntPipe) studentId: number) {
    return this.gateway.sendToScoring('adjustments.list', { studentId });
  }

  @Post('students/:id/score-adjustments')
  @MinRole('admin')
  createAdjustment(
    @Param('id', ParseIntPipe) studentId: number,
    @Body() body: { points?: unknown; reason?: unknown } | undefined,
    @CurrentCaller() caller: Caller,
  ) {
    return this.gateway.sendToScoring('adjustments.create', {
      studentId,
      points: body?.points,
      reason: body?.reason,
      createdBy: caller.id,
    });
  }

  @Delete('students/:id/score-adjustments/:adjustmentId')
  @MinRole('admin')
  deleteAdjustment(
    @Param('id', ParseIntPipe) studentId: number,
    @Param('adjustmentId', ParseIntPipe) id: number,
  ) {
    return this.gateway.sendToScoring('adjustments.delete', { id, studentId });
  }
}
