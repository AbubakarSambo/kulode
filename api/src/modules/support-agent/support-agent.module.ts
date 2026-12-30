import { Module } from '@nestjs/common';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { AgentTraceService } from './agent-trace.service';
import { SupportAgentController } from './support-agent.controller';
import { SupportAgentService } from './support-agent.service';
import { SupportChatController } from './support-chat.controller';
import { SupportChatService } from './support-chat.service';
import { SupportHandoverCron } from './support-handover.cron';
import { SupportHandoverService } from './support-handover.service';
import { SupportInboxService } from './support-inbox.service';
import { DiagnoseItemPrintingTool } from './tools/diagnose-item-printing';
import { DiagnoseOrderClosingTool } from './tools/diagnose-order-closing';
import { DiagnoseStockDeductionTool } from './tools/diagnose-stock-deduction';
import { GetAccountContextTool } from './tools/get-account-context';

// The support agent: draft mode behind a platform-admin-only endpoint, off unless
// SUPPORT_AGENT_ENABLED=true, and the in-app chat for a business's admins, which also needs
// SUPPORT_CHAT_ENABLED=true and the business switched on. PrismaModule is global.
@Module({
  imports: [WhatsappModule],
  controllers: [SupportAgentController, SupportChatController],
  providers: [AgentTraceService, DiagnoseItemPrintingTool, DiagnoseOrderClosingTool, DiagnoseStockDeductionTool, GetAccountContextTool, SupportAgentService, SupportHandoverService, SupportHandoverCron, SupportChatService, SupportInboxService],
  exports: [AgentTraceService, DiagnoseItemPrintingTool, DiagnoseOrderClosingTool, DiagnoseStockDeductionTool, GetAccountContextTool, SupportAgentService, SupportHandoverService, SupportChatService],
})
export class SupportAgentModule {}
