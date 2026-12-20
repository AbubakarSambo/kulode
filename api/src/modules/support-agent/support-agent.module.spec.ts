import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { SupportAgentController } from './support-agent.controller';
import { SupportAgentModule } from './support-agent.module';
import { SupportAgentService } from './support-agent.service';

// PrismaModule is global in the app; stand in for it so this checks only that the module's own
// providers and controller can be wired, which the unit tests (plain `new`) don't.
@Global()
@Module({ providers: [{ provide: PrismaService, useValue: {} }], exports: [PrismaService] })
class FakePrismaModule {}

describe('SupportAgentModule', () => {
  it('wires the controller and service', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [FakePrismaModule, SupportAgentModule] }).compile();
    expect(moduleRef.get(SupportAgentService)).toBeDefined();
    expect(moduleRef.get(SupportAgentController)).toBeDefined();
  });
});
