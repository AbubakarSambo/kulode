import { Module } from '@nestjs/common';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { AgentTraceService } from './agent-trace.service';
import { SupportAgentController } from './support-agent.controller';
import { SupportAgentService } from './support-agent.service';
import { SupportHandoverService } from './support-handover.service';
import { DiagnoseItemPrintingTool } from './tools/diagnose-item-printing';
import { DiagnoseOrderClosingTool } from './tools/diagnose-order-closing';
import { DiagnoseStockDeductionTool } from './tools/diagnose-stock-deduction';
import { GetAccountContextTool } from './tools/get-account-context';

// The support agent: draft mode behind a platform-admin-only endpoint, off unless
// SUPPORT_AGENT_ENABLED=true. No customer channel yet (see docs/kb/PLAN.md). PrismaModule is global.
@Module({
  imports: [WhatsappModule],
  controllers: [SupportAgentController],
  providers: [AgentTraceService, DiagnoseItemPrintingTool, DiagnoseOrderClosingTool, DiagnoseStockDeductionTool, GetAccountContextTool, SupportAgentService, SupportHandoverService],
  exports: [AgentTraceService, DiagnoseItemPrintingTool, DiagnoseOrderClosingTool, DiagnoseStockDeductionTool, GetAccountContextTool, SupportAgentService, SupportHandoverService],
})
export class SupportAgentModule {}
