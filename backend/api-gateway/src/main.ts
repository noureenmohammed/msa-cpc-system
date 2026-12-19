import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  // CORS is enabled only here: the browser talks to the gateway, never to a service.
  app.enableCors({ origin: config.get<string>('FRONTEND_ORIGIN') || 'http://localhost:3000' });
  const port = Number(config.get<string>('PORT') || 4000);
  await app.listen(port);
  console.log('api-gateway running at http://localhost:' + port);
}

bootstrap().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
