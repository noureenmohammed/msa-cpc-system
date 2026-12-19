import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // No CORS here: this service is called by the API Gateway, not the browser.
  const config = app.get(ConfigService);
  const port = Number(config.get<string>('PORT') || 4002);
  await app.listen(port);
  console.log('students-service running at http://localhost:' + port);
}

bootstrap().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
