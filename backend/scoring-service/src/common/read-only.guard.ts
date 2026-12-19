import { CanActivate, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { fail } from './validate';

@Injectable()
export class ReadOnlyGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(): boolean {
    if (this.config.get<string>('SCORING_READ_ONLY') === 'true') throw fail(503, 'Scores are frozen right now.');
    return true;
  }
}
