import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { AgentTraceService } from './agent-trace.service';
import { DraftSupportReplyDto, RecordSupportOutcomeDto } from './dto/draft-support-reply.dto';
import { SupportAgentService } from './support-agent.service';

// Draft mode only: a platform admin pastes a customer's question and picks the business it is about.
// Nothing here is reachable by a customer, and nothing is sent to one.
@ApiTags('Platform')
@ApiBearerAuth()
@Controller('platform/support-agent')
@UseGuards(PlatformAdminGuard)
export class SupportAgentController {
  constructor(
    private readonly agent: SupportAgentService,
    private readonly trace: AgentTraceService,
  ) {}

  @Post('draft')
  @ApiOperation({ summary: 'Draft a reply to a customer question about one business. Off unless SUPPORT_AGENT_ENABLED=true' })
  draft(@Body() dto: DraftSupportReplyDto, @CurrentUser('id') userId: string) {
    return this.agent.draft({ organizationId: dto.organizationId, question: dto.question, source: dto.source, userId });
  }

  @Get('turns/:turnId')
  @ApiOperation({ summary: 'One drafted turn with its steps (questions and answers are stored redacted)' })
  getTurn(@Param('turnId', ParseUUIDPipe) turnId: string) {
    return this.trace.getTurn(turnId);
  }

  @Patch('turns/:turnId')
  @ApiOperation({ summary: 'Record whether the draft was right, edited or wrong, and what was actually sent' })
  async recordOutcome(@Param('turnId', ParseUUIDPipe) turnId: string, @Body() dto: RecordSupportOutcomeDto) {
    await this.trace.recordOutcome(turnId, dto);
    return { ok: true };
  }
}
