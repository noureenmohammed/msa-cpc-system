import { Controller, Get } from '@nestjs/common';
import { GatewayService } from './gateway.service';

@Controller('health')
export class HealthController {
  constructor(private readonly gateway: GatewayService) {}

  @Get()
  check() {
    return { service: 'api-gateway', status: 'ok' };
  }

  // Proves the TCP link to scoring-service: { service, transport: 'tcp', status }
  @Get('scoring')
  scoring() {
    return this.gateway.sendToScoring('scoring.health');
  }
}
