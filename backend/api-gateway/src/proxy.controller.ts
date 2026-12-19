import { All, BadGatewayException, Controller, NotFoundException, Req, Res, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { GatewayService } from './gateway.service';

const ROUTES: Record<string, string> = {
  auth: 'IDENTITY_SERVICE_URL',
  profiles: 'IDENTITY_SERVICE_URL',
  students: 'STUDENTS_SERVICE_URL',
  registrations: 'STUDENTS_SERVICE_URL',
  enrollments: 'STUDENTS_SERVICE_URL',
  'academic-years': 'STUDENTS_SERVICE_URL',
  sessions: 'TRAINING_SERVICE_URL',
  attendance: 'TRAINING_SERVICE_URL',
  problemsets: 'TRAINING_SERVICE_URL',
  curriculum: 'CURRICULUM_SERVICE_URL',
  competitions: 'COMPETITIONS_SERVICE_URL',
  events: 'COMPETITIONS_SERVICE_URL',
  files: 'COMPETITIONS_SERVICE_URL',
  ecpc: 'ECPC_TEAMS_SERVICE_URL',
  landing: 'CONTENT_SERVICE_URL',
};

const PUBLIC: [string, RegExp][] = [
  ['POST', /^\/auth\/(login|signup)$/],
  ['GET', /^\/landing$/],
  ['GET', /^\/landing\/images\/[^/]+$/],
  ['GET', /^\/files\/[^/]+$/],
];

const RESPONSE_HEADERS = ['content-type', 'content-disposition', 'cache-control', 'x-content-type-options'];

@Controller()
export class ProxyController {
  constructor(
    private readonly gateway: GatewayService,
    private readonly config: ConfigService,
  ) {}

  @All(Object.keys(ROUTES).flatMap((prefix) => [prefix, `${prefix}/*path`]))
  async proxy(@Req() req: Request, @Res() res: Response) {
    const target = new URL(req.originalUrl, 'http://gateway');
    const prefix = target.pathname.split('/')[1]?.toLowerCase();
    let decoded: string;
    try {
      decoded = decodeURIComponent(target.pathname);
    } catch {
      throw new NotFoundException();
    }
    if (target.pathname !== req.originalUrl.split('?')[0] || /(^|[/\\])(\.\.?|internal)([/\\]|$)/i.test(decoded)) {
      throw new NotFoundException();
    }
    const variable = ROUTES[prefix ?? ''];
    if (!variable) throw new NotFoundException();

    const headers: Record<string, string> = {};
    const isPublic = PUBLIC.some(([method, path]) => method === req.method && path.test(target.pathname.replace(/\/$/, '')));
    if (!isPublic) {
      const authorization = req.headers.authorization;
      if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException('Log in to continue.');
      const caller = await this.gateway.verify(authorization);
      headers['X-User-Id'] = String(caller.id);
      headers['X-User-Role'] = caller.role;
      if (variable === 'IDENTITY_SERVICE_URL') headers.Authorization = authorization;
    }

    const type = req.headers['content-type'] ?? '';
    const multipart = type.toLowerCase().startsWith('multipart/form-data');
    let body: string | ReadableStream | undefined;
    if (multipart) {
      headers['Content-Type'] = type;
      if (req.headers['content-length']) headers['Content-Length'] = req.headers['content-length'];
      body = Readable.toWeb(req) as ReadableStream;
    } else if (req.method !== 'GET' && req.method !== 'HEAD' && req.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(req.body);
    }

    let response: globalThis.Response;
    try {
      const init: RequestInit & { duplex?: 'half' } = {
        method: req.method,
        headers,
        body,
        duplex: 'half',
        redirect: 'manual',
        signal: AbortSignal.timeout(multipart || /\.csv$|archive|images?|files|materials/.test(target.pathname) ? 60_000 : 5000),
      };
      response = await fetch(`${this.config.getOrThrow<string>(variable)}${target.pathname}${target.search}`, init);
    } catch {
      throw new ServiceUnavailableException(`${prefix} is unavailable`);
    }

    if (response.status >= 400 && !response.headers.get('content-type')?.includes('json')) {
      throw new BadGatewayException('Service returned an invalid response');
    }
    res.status(response.status);
    for (const name of RESPONSE_HEADERS) {
      const value = response.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    if (!response.body) return void res.end();
    await pipeline(Readable.fromWeb(response.body as never), res).catch(() => res.destroy());
  }
}
