import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Matches } from 'class-validator';

export class SetOrderDeliveryDto {
  @ApiPropertyOptional({ description: 'Omit to take delivery off the order' })
  @IsOptional()
  @IsUUID()
  areaId?: string;

  @ApiPropertyOptional({ description: "A supervisor's PIN, when making the bill smaller" })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}$/)
  approverPin?: string;
}
