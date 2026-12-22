import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';

export class MissedNotificationsQueryDto {
  @ApiProperty({ description: 'First business date, YYYY-MM-DD' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from: string;

  @ApiProperty({ description: 'Last business date, YYYY-MM-DD' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to: string;
}
