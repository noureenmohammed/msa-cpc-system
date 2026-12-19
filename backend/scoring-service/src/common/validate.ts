import { RpcException } from '@nestjs/microservices';
import type { Level } from '../types';

export const fail = (status: number, message: string) => new RpcException({ status, message });

const positive = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;

export function id(value: unknown, field: string): number {
  if (!positive(value)) throw fail(400, `${field} must be a positive integer`);
  return value;
}

export function ids(value: unknown, field: string): number[] {
  if (!Array.isArray(value) || !value.every(positive)) throw fail(400, `${field} must be a list of positive integers`);
  return value;
}

export function level(value: unknown): Level {
  if (value !== 1 && value !== 2 && value !== 3) throw fail(400, 'level must be 1, 2 or 3');
  return value;
}

export function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw fail(400, `${field} is required`);
  return value.trim();
}

export function optionalDate(value: unknown, field: string): Date | null {
  if (value === undefined || value === null) return null;
  const date = typeof value === 'string' ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) throw fail(400, `${field} must be an ISO date`);
  return date;
}
