import { BadRequestException } from '@nestjs/common';
import type { Level, Semester } from '../types';

export type Body = Record<string, unknown>;

export function bad(message: string): never {
  throw new BadRequestException(message);
}

export const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
export const optional = (value: unknown): string | null => text(value) || null;

export function positive(value: unknown, field: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) bad(`${field} must be a positive integer`);
  return number;
}

export function idList(value: unknown, field: string): number[] {
  if (!Array.isArray(value) || value.length === 0) bad(`${field} must be a non-empty list`);
  return [...new Set(value.map((item) => positive(item, field)))];
}

export function ids(value: unknown): number[] {
  return text(value).split(',').filter(Boolean).map((part) => positive(part, 'ids'));
}

export function level(value: unknown): Level {
  const number = Number(value);
  if (number !== 1 && number !== 2 && number !== 3) bad('level must be 1, 2 or 3');
  return number;
}

export function semester(value: unknown): Semester {
  if (value !== 'first' && value !== 'second') bad('semester must be first or second');
  return value;
}

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export const FACULTIES = ['Computer Science', 'Engineering', 'Arts & Design', 'Mass Communication', 'Business', 'Other'];

export function checkFullName(name: string, script: 'latin' | 'arabic'): string {
  const label = script === 'latin' ? 'English' : 'Arabic';
  const tokens = name.split(/\s+/).filter(Boolean);
  if (tokens.length !== 4) bad(`Full name (${label}): Must be exactly 4 names.`);
  const pattern = script === 'latin' ? /^[A-Za-z'-]+$/ : /^[\u0600-\u06FF]+$/;
  if (!tokens.every((token) => pattern.test(token))) bad(`Full name (${label}): Must be written in ${label} letters only.`);
  return tokens.join(' ');
}

export function isOldEnough(dateOfBirth: string, minAge = 16, now = new Date()): boolean {
  if (!isDate(dateOfBirth)) return false;
  const limit = new Date(now);
  limit.setUTCFullYear(limit.getUTCFullYear() - minAge);
  return dateOfBirth <= limit.toISOString().slice(0, 10);
}
