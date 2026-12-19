import { Injectable, PipeTransform } from '@nestjs/common';
import { ids } from './validate';

@Injectable()
export class IdListPipe implements PipeTransform<unknown, number[]> {
  transform(value: unknown): number[] {
    return ids(value);
  }
}
