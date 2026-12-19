import { existsSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { AppModule } from './app.module';

async function bootstrap() {
  // TCP options are needed before Nest's ConfigModule is up (Lab 7).
  if (existsSync('.env')) process.loadEnvFile();
  const host = process.env.HOST || 'localhost';
  const port = Number(process.env.PORT || 4006);

  const app = await NestFactory.create(AppModule);
  // TCP microservice: reachable by the gateway and other services, not by browsers.
  const tcp = app.connectMicroservice<MicroserviceOptions>({
    transport: Transport.TCP,
    options: { host, port },
  });
  await app.init(); // connects to MongoDB; no app.listen(), so no HTTP port
  await tcp.listen();
  console.log(`scoring-service (TCP) listening on ${host}:${port}`);
}

bootstrap().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
