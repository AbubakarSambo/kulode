import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { REPLY_TOPIC_FILTERS, ReplyTopicFilter, WhatsappRepliesService } from './whatsapp-replies.service';

export class ListRepliesQueryDto {
  @IsOptional()
  @IsIn(REPLY_TOPIC_FILTERS)
  topic?: ReplyTopicFilter;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;
}

@ApiTags('Platform')
@ApiBearerAuth()
@UseGuards(PlatformAdminGuard)
@Controller('platform/whatsapp')
export class WhatsappRepliesController {
  constructor(private readonly replies: WhatsappRepliesService) {}

  @Get('replies')
  @ApiOperation({ summary: 'Every message people sent to the WhatsApp number, and what they were answering' })
  list(@Query() query: ListRepliesQueryDto) {
    return this.replies.list(query);
  }
}
