import { GUARDS_METADATA } from '@nestjs/common/constants';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { SupportAgentController } from './support-agent.controller';

describe('SupportAgentController', () => {
  it('is only for platform admins, on every route', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, SupportAgentController)).toContain(PlatformAdminGuard);
  });

  it('lives under platform/support-agent, away from anything a customer can reach', () => {
    expect(Reflect.getMetadata('path', SupportAgentController)).toBe('platform/support-agent');
  });
});
