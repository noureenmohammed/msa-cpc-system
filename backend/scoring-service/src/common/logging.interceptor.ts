import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { TcpContext } from '@nestjs/microservices';
import { finalize } from 'rxjs';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const pattern = context.switchToRpc().getContext<TcpContext>().getPattern();
    const command = (JSON.parse(pattern) as { cmd: string }).cmd;
    const started = Date.now();
    return next.handle().pipe(finalize(() => console.log(`[scoring] ${command} ${Date.now() - started}ms`)));
  }
}
