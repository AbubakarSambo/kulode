import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import type { ChatFilter } from '../support-inbox.service';

const FILTERS = ['all', 'needs_person', 'not_helped', 'not_reviewed'];

export class ListSupportChatsDto {
  @ApiPropertyOptional({ enum: FILTERS, default: 'all' })
  @IsOptional()
  @IsIn(FILTERS)
  filter?: ChatFilter;

  @ApiPropertyOptional({ description: 'Business name, or the reference from a WhatsApp alert' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;
}
