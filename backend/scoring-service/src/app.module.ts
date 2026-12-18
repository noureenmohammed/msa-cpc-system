import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AdjustmentsService } from './adjustments.service';
import { DatabaseService } from './database';
import { InputsClient } from './inputs.client';
import { LeaderboardService } from './leaderboard.service';
import { ScoringController } from './scoring.controller';
import { StandingsService } from './standings.service';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true })],
  controllers: [ScoringController],
  providers: [DatabaseService, InputsClient, StandingsService, AdjustmentsService, LeaderboardService],
})
export class AppModule {}
