import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class DraftSupportReplyDto {
  @ApiProperty({ description: 'The business the question is about. The agent only ever reads this business.' })
  @IsUUID()
  organizationId: string;

  @ApiProperty({ description: "The customer's message, as pasted." })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  question: string;

  @ApiPropertyOptional({ description: 'From an earlier reply in the same chat, to ask a follow-up.' })
  @IsOptional()
  @IsUUID()
  conversationId?: string;

  @ApiPropertyOptional({ enum: ['real', 'synthetic'], default: 'real' })
  @IsOptional()
  @IsIn(['real', 'synthetic'])
  source?: 'real' | 'synthetic';
}

export class RecordSupportOutcomeDto {
  @ApiPropertyOptional({ enum: ['right', 'edited', 'wrong'] })
  @IsOptional()
  @IsIn(['right', 'edited', 'wrong'])
  verdict?: 'right' | 'edited' | 'wrong';

  @ApiPropertyOptional({ description: 'What was actually sent to the customer, if it differs from the draft.' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  finalAnswerSent?: string;
}
