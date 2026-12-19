import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { fail } from './common/validate';
import type { ScoreData } from './scoring/formula';

export type ScoreInputs = Omit<ScoreData, 'adjustments'>;

const TIMEOUT_MS = 5000;

@Injectable()
export class InputsClient {
  private cached?: { at: number; inputs: Promise<ScoreInputs> };

  constructor(private readonly config: ConfigService) {}

  load(): Promise<ScoreInputs> {
    const maxAge = Number(this.config.get('SCORE_CACHE_SECONDS') ?? 30) * 1000;
    if (this.cached && Date.now() - this.cached.at < maxAge) return this.cached.inputs;

    const inputs = this.fetchAll();
    const entry = { at: Date.now(), inputs };
    this.cached = entry;
    inputs.catch(() => {
      if (this.cached === entry) this.cached = undefined;
    });
    return inputs;
  }

  private async fetchAll(): Promise<ScoreInputs> {
    const [training, competitions] = await Promise.all([
      this.get('TRAINING_SERVICE_URL', 'training-service', ['attendance', 'problemsets', 'completions']),
      this.get('COMPETITIONS_SERVICE_URL', 'competitions-service', ['competitions', 'results', 'eventAttendance']),
    ]);
    return { ...training, ...competitions } as ScoreInputs;
  }

  private async get(variable: string, name: string, lists: string[]) {
    try {
      const url = this.config.getOrThrow<string>(variable);
      const response = await fetch(`${url}/internal/score-inputs`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = (await response.json()) as Record<string, unknown>;
      if (!lists.every((list) => Array.isArray(body[list]))) throw new Error('unexpected response shape');
      return body;
    } catch (error) {
      console.error(`${name} score inputs failed: ${(error as Error).message}`);
      throw fail(503, `${name} is unavailable, so scores cannot be computed`);
    }
  }
}
