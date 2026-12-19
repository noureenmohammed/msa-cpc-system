import { HttpException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';

const TIMEOUT_MS = 5000;

@Injectable()
export class ServicesClient {
  constructor(
    private readonly config: ConfigService,
    @Inject('SCORING_SERVICE') private readonly scoring: ClientProxy,
  ) {}

  private async http(variable: string, name: string, method: string, path: string, body?: unknown) {
    try {
      return await fetch(`${this.config.getOrThrow<string>(variable)}${path}`, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new ServiceUnavailableException(`${name} is unavailable`);
    }
  }

  private async tcp<T>(cmd: string, data: unknown): Promise<T> {
    try {
      return await firstValueFrom(this.scoring.send<T>({ cmd }, data).pipe(timeout(TIMEOUT_MS)));
    } catch {
      throw new ServiceUnavailableException('scoring-service is unavailable');
    }
  }

  upsertStanding(standing: Record<string, unknown>) {
    return this.tcp('standings.upsert', standing);
  }

  scores(studentIds: number[]) {
    return this.tcp<Record<string, number>>('scores.forStudents', { studentIds });
  }

  purgeScores(studentId: number) {
    return this.tcp('scoring.purgeStudent', { studentId });
  }

  async levelComplete(level: number, academicYearId: number, semester: string): Promise<boolean> {
    const query = new URLSearchParams({ level: String(level), academicYearId: String(academicYearId), semester });
    const response = await this.http('CURRICULUM_SERVICE_URL', 'curriculum-service', 'GET', `/internal/curriculum/level-complete?${query}`);
    if (!response.ok) throw new ServiceUnavailableException('curriculum-service is unavailable');
    const body = (await response.json()) as { complete?: unknown };
    return body.complete === true;
  }

  async changeEmail(accountId: number, email: string) {
    const response = await this.http('IDENTITY_SERVICE_URL', 'identity-service', 'PATCH', `/internal/profiles/${accountId}/email`, { email });
    if (response.ok) return;
    if (response.status === 400 || response.status === 409) {
      throw new HttpException((await response.json()) as object, response.status);
    }
    throw new ServiceUnavailableException('identity-service is unavailable');
  }

  private async remove(variable: string, name: string, path: string) {
    const response = await this.http(variable, name, 'DELETE', path);
    if (!response.ok && response.status !== 404) throw new ServiceUnavailableException(`${name} is unavailable`);
  }

  removeData(service: 'ecpc-teams' | 'competitions' | 'training', studentId: number) {
    const variable = { 'ecpc-teams': 'ECPC_TEAMS_SERVICE_URL', competitions: 'COMPETITIONS_SERVICE_URL', training: 'TRAINING_SERVICE_URL' }[service];
    return this.remove(variable, `${service}-service`, `/internal/students/${studentId}/data`);
  }

  removeAccount(accountId: number) {
    return this.remove('IDENTITY_SERVICE_URL', 'identity-service', `/internal/profiles/${accountId}`);
  }
}
