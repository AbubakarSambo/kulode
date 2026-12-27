import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Can, CurrentUser } from '../../common';
import type { CurrentUserData } from '../../common/decorators/current-user.decorator';
import { AskSupportDto, SupportFeedbackDto } from './dto/support-chat.dto';
import { SupportChatService } from './support-chat.service';

// The business always comes from the signed-in session; no route here accepts one.
@ApiTags('Support chat')
@ApiBearerAuth()
@Controller('support-chat')
export class SupportChatController {
  constructor(private readonly chat: SupportChatService) {}

  @Get('status')
  @Can('SUPPORT_CHAT')
  @ApiOperation({ summary: 'Whether this business can use the support chat' })
  status(@CurrentUser() user: CurrentUserData) {
    return this.chat.status(user);
  }

  @Post('messages')
  @Can('SUPPORT_CHAT')
  @Throttle({ global: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Ask Tarione support a question about this business' })
  ask(@Body() dto: AskSupportDto, @CurrentUser() user: CurrentUserData) {
    return this.chat.ask(user, dto);
  }

  @Post('messages/:turnId/feedback')
  @Can('SUPPORT_CHAT')
  @ApiOperation({ summary: 'Say whether an answer helped. "No" passes the question to the Tarione team' })
  feedback(@Param('turnId', ParseUUIDPipe) turnId: string, @Body() dto: SupportFeedbackDto, @CurrentUser() user: CurrentUserData) {
    return this.chat.feedback(user, turnId, dto.helped);
  }
}
