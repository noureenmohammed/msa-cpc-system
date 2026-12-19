import { BadRequestException, ValidationPipe } from '@nestjs/common';

export const bodyPipe = new ValidationPipe({
  whitelist: true,
  exceptionFactory: (errors) =>
    new BadRequestException(Object.values(errors[0]?.constraints ?? {})[0] ?? 'Invalid request body.'),
});
