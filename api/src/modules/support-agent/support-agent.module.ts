import { Module } from '@nestjs/common';
import { AgentTraceService } from './agent-trace.service';
import { SupportAgentController } from './support-agent.controller';
import { SupportAgentService } from './support-agent.service';
import { DiagnoseItemPrintingTool } from './tools/diagnose-item-printing';
import { GetAccountContextTool } from './tools/get-account-context';

// The support agent: draft mode behind a platform-admin-only endpoint, off unless
// SUPPORT_AGENT_ENABLED=true. No customer channel yet (see docs/kb/PLAN.md). PrismaModule is global.
@Module({
  controllers: [SupportAgentController],
  providers: [AgentTraceService, DiagnoseItemPrintingTool, GetAccountContextTool, SupportAgentService],
  exports: [AgentTraceService, DiagnoseItemPrintingTool, GetAccountContextTool, SupportAgentService],
})
export class SupportAgentModule {}
