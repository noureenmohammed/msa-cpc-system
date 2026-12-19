import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import type { Side } from '../types';

@Injectable()
export class SidePipe implements PipeTransform<string, Side> {
  transform(value: string): Side {
    if (value !== 'front' && value !== 'back') throw new BadRequestException('side must be front or back');
    return value;
  }
}
