import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { GatewayService } from './gateway.service';

const ROLE_RANK = { student: 0, staff: 1, admin: 2 } as const;
export type Role = keyof typeof ROLE_RANK;
export type Caller = { id: number; role: Role };

type CallerRequest = Request & { caller?: Caller };

export const MinRole = (role: Role) => SetMetadata('minRole', role);

export const CurrentCaller = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<CallerRequest>().caller,
);

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly gateway: GatewayService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<CallerRequest>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Log in to continue.');

    const caller = await this.gateway.verify(header);
    const needed = this.reflector.getAllAndOverride<Role>('minRole', [context.getHandler(), context.getClass()]) ?? 'admin';
    if (!(ROLE_RANK[caller.role] >= ROLE_RANK[needed])) {
      throw new ForbiddenException('You do not have access to this.');
    }
    request.caller = caller;
    return true;
  }
}
