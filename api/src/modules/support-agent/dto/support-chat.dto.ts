import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class AskSupportDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  question: string;

  @ApiPropertyOptional({ description: 'From an earlier reply in the same chat, to ask a follow-up.' })
  @IsOptional()
  @IsUUID()
  conversationId?: string;
}

export class SupportFeedbackDto {
  @ApiProperty()
  @IsBoolean()
  helped: boolean;
}
