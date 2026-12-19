import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { GatewayService } from './gateway.service';
import { HealthController } from './health.controller';
import { LoggerMiddleware } from './logger.middleware';
import { ProxyController } from './proxy.controller';
import { RolesGuard } from './roles.guard';
import { ScoringController } from './scoring.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // scoring-service is a TCP microservice (Lab 7); every other service is HTTP.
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
  // Add one thin controller per feature here. Each one only calls gateway.forward(...).
  controllers: [HealthController, ScoringController, ProxyController],
  providers: [GatewayService, RolesGuard],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(LoggerMiddleware).forRoutes('*');
  }
}
