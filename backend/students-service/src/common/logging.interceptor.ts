import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { finalize } from 'rxjs';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const { method, path } = context.switchToHttp().getRequest<Request>();
    const started = Date.now();
    return next.handle().pipe(finalize(() => console.log(`[students] ${method} ${path} ${Date.now() - started}ms`)));
  }
}
