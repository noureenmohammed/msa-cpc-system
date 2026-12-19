import {
  BadGatewayException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';

// Only these destinations can be reached through the gateway (fixed allow-list).
// service name -> env key holding that service's base URL.
const SERVICE_URL_KEYS = {
  identity: 'IDENTITY_SERVICE_URL',
  students: 'STUDENTS_SERVICE_URL',
  training: 'TRAINING_SERVICE_URL',
  curriculum: 'CURRICULUM_SERVICE_URL',
  competitions: 'COMPETITIONS_SERVICE_URL',
  'ecpc-teams': 'ECPC_TEAMS_SERVICE_URL',
  content: 'CONTENT_SERVICE_URL',
} as const;

export type HttpServiceName = keyof typeof SERVICE_URL_KEYS;

@Injectable()
export class GatewayService {
  constructor(
    private readonly config: ConfigService,
    @Inject('SCORING_SERVICE') private readonly scoring: ClientProxy,
  ) {}

  // Forward one request to an HTTP service and return its JSON body.
  // `path` is the full downstream path, e.g. `/auth/login` or
  // `/students/${encodeURIComponent(id)}`. Always encodeURIComponent() any
  // value that comes from the URL before putting it in `path`.
  async forward(service: HttpServiceName, method: string, path = '', body?: unknown) {
    // /internal/* is for service-to-service calls only; never proxy it.
    if (path.startsWith('/internal')) throw new NotFoundException();

    const baseUrl = this.config.get<string>(SERVICE_URL_KEYS[service]);
    if (!baseUrl) throw new InternalServerErrorException('Missing service URL configuration');

    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new ServiceUnavailableException(`${service} service is unavailable`);
    }

    let result: unknown;
    try {
      result = await response.json();
    } catch {
      throw new BadGatewayException('Service returned an invalid response');
    }

    // Pass downstream errors through with the same status and body.
    if (!response.ok) throw new HttpException(result as object, response.status);
    return result;
  }

  async verify(authorization: string): Promise<{ id: number; role: 'student' | 'staff' | 'admin' }> {
    const baseUrl = this.config.get<string>(SERVICE_URL_KEYS.identity);
    if (!baseUrl) throw new InternalServerErrorException('Missing service URL configuration');
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/internal/auth/verify`, {
        headers: { Authorization: authorization },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new ServiceUnavailableException('identity service is unavailable');
    }
    if (response.status === 401) throw new UnauthorizedException('Your session has expired. Please log in again.');
    if (!response.ok) throw new ServiceUnavailableException('identity service is unavailable');
    const caller = (await response.json().catch(() => null)) as { id?: unknown; role?: unknown } | null;
    if (!Number.isInteger(caller?.id) || !['student', 'staff', 'admin'].includes(caller?.role as string)) {
      throw new BadGatewayException('Service returned an invalid response');
    }
    return caller as { id: number; role: 'student' | 'staff' | 'admin' };
  }

  // Send a TCP message to scoring-service (Lab 7). send() is lazy, so it is
  // wrapped in firstValueFrom(). A dead service times out after 5 s -> 503.
  async sendToScoring(cmd: string, data: unknown = {}) {
    try {
      return await firstValueFrom(this.scoring.send({ cmd }, data).pipe(timeout(5000)));
    } catch (error) {
      const e = error as { statusCode?: number; status?: number; message?: string };
      const status = e?.statusCode ?? e?.status;
      if (typeof status === 'number') throw new HttpException(e, status);
      throw new ServiceUnavailableException('scoring service is unavailable');
    }
  }
}
