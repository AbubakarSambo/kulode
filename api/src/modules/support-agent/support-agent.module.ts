import { Module } from '@nestjs/common';
import { AgentTraceService } from './agent-trace.service';
import { DiagnoseItemPrintingTool } from './tools/diagnose-item-printing';

// The support agent's tools and trace recorder. No controller yet: nothing is reachable from
// outside until a channel is built (see docs/kb/PLAN.md). PrismaModule is global.
@Module({
  providers: [AgentTraceService, DiagnoseItemPrintingTool],
  exports: [AgentTraceService, DiagnoseItemPrintingTool],
})
export class SupportAgentModule {}
