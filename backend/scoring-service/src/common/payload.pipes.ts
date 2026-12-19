import { Injectable, PipeTransform, ValidationPipe } from '@nestjs/common';
import * as check from './validate';

@Injectable()
export class IdPipe implements PipeTransform<unknown, number> {
  constructor(private readonly field: string) {}

  transform(value: unknown): number {
    return check.id(value, this.field);
  }
}

@Injectable()
export class LevelPipe implements PipeTransform {
  transform(value: unknown) {
    return check.level(value);
  }
}

export const payloadPipe = new ValidationPipe({
  whitelist: true,
  validateCustomDecorators: true,
  exceptionFactory: (errors) =>
    check.fail(400, Object.values(errors[0]?.constraints ?? {})[0] ?? 'Invalid payload.'),
});
