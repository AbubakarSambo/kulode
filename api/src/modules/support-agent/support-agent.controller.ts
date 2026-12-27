import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { AgentTraceService } from './agent-trace.service';
import { DraftSupportReplyDto, RecordSupportOutcomeDto } from './dto/draft-support-reply.dto';
import { ListSupportChatsDto } from './dto/list-support-chats.dto';
import { SupportAgentService } from './support-agent.service';
import { SupportHandoverService } from './support-handover.service';
import { SupportInboxService } from './support-inbox.service';

// The platform admin's side: drafting a reply to a pasted question, and reading businesses' own
// support chats. Nothing here is reachable by a customer, and nothing is sent to one. The handover alert goes to the
// TariOne team's own numbers.
@ApiTags('Platform')
@ApiBearerAuth()
@Controller('platform/support-agent')
@UseGuards(PlatformAdminGuard)
export class SupportAgentController {
  constructor(
    private readonly agent: SupportAgentService,
    private readonly trace: AgentTraceService,
    private readonly handover: SupportHandoverService,
    private readonly inbox: SupportInboxService,
  ) {}

  @Get('chats')
  @ApiOperation({ summary: "Businesses' in-app support chats, newest first (stored redacted)" })
  chats(@Query() query: ListSupportChatsDto) {
    return this.inbox.list(query);
  }

  @Post('draft')
  @ApiOperation({ summary: 'Draft a reply to a customer question about one business. Off unless SUPPORT_AGENT_ENABLED=true' })
  draft(@Body() dto: DraftSupportReplyDto, @CurrentUser('id') userId: string) {
    return this.agent.draft({ organizationId: dto.organizationId, question: dto.question, conversationId: dto.conversationId, source: dto.source, userId });
  }

  @Get('turns/:turnId')
  @ApiOperation({ summary: 'One drafted turn with its steps (questions and answers are stored redacted)' })
  getTurn(@Param('turnId', ParseUUIDPipe) turnId: string) {
    return this.trace.getTurn(turnId);
  }

  @Post('turns/:turnId/handover')
  @ApiOperation({ summary: 'Send the TariOne team the WhatsApp alert for a turn that needs a person. Off unless SUPPORT_HANDOVER_ENABLED=true' })
  sendHandover(@Param('turnId', ParseUUIDPipe) turnId: string) {
    return this.handover.alert(turnId);
  }

  @Patch('turns/:turnId')
  @ApiOperation({ summary: 'Record whether the draft was right, edited or wrong, and what was actually sent' })
  async recordOutcome(@Param('turnId', ParseUUIDPipe) turnId: string, @Body() dto: RecordSupportOutcomeDto) {
    await this.trace.recordOutcome(turnId, dto);
    return { ok: true };
  }
}
