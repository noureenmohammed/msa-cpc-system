import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { LoggingInterceptor } from './common/logging.interceptor';
import { DatabaseService } from './database';
import { HealthController } from './health.controller';
import { InternalController } from './internal.controller';
import { LevelsService } from './levels.service';
import { ServicesClient } from './services.client';
import { EnrollmentsController, RegistrationsController, StudentsController, YearsController } from './students.controller';
import { StudentsService } from './students.service';
import { YearsService } from './years.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ClientsModule.registerAsync([
      {
        name: 'SCORING_SERVICE',
        inject: [ConfigService],
        useFactory: (config: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: config.get<string>('SCORING_SERVICE_HOST') || 'localhost',
            port: Number(config.get<string>('SCORING_SERVICE_PORT') || 4006),
          },
        }),
      },
    ]),
  ],
  controllers: [HealthController, StudentsController, RegistrationsController, EnrollmentsController, YearsController, InternalController],
  providers: [DatabaseService, ServicesClient, YearsService, StudentsService, LevelsService, { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor }],
})
export class AppModule {}
