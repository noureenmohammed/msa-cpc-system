import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

export const ROLES = ['student', 'staff', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export type Caller = { id: number; role: Role };

const ROLE_RANK: Record<Role, number> = { student: 0, staff: 1, admin: 2 };

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function hasRole(caller: Caller, required: Role): boolean {
  return ROLE_RANK[caller.role] >= ROLE_RANK[required];
}

export function callerOf(req: Request): Caller {
  const id = Number(req.headers['x-user-id']);
  const role = req.headers['x-user-role'];
  if (Number.isInteger(id) && id > 0 && isRole(role)) return { id, role };
  throw new UnauthorizedException('Log in to continue.');
}

export function requireRole(req: Request, role: Role): Caller {
  const caller = callerOf(req);
  if (!hasRole(caller, role)) throw new ForbiddenException('You do not have access to this.');
  return caller;
}
