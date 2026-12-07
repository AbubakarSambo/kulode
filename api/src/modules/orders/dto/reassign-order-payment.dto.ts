import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsUUID, IsOptional } from 'class-validator';

export class ReassignOrderPaymentDto {
  @ApiProperty({ description: 'Customer who should actually have been charged for this order' })
  @IsUUID()
  toCustomerId: string;

  @ApiProperty({ description: 'Why this correction was made — required for audit purposes' })
  @IsString()
  @IsNotEmpty()
  reason: string;

  @ApiProperty({ description: 'Client-generated UUID for idempotent retries' })
  @IsUUID()
  clientRequestId: string;

  @ApiPropertyOptional({ description: "Supervisor's or manager's PIN, when the charge puts the customer into debt and the organisation requires approval" })
  @IsOptional()
  @IsString()
  approverPin?: string;
}
