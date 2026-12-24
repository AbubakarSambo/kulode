import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';

export class VoidDuplicateOrderDto {
  @ApiProperty({ description: 'The order that stands: the one this order is a second entry of' })
  @IsUUID()
  originalOrderId: string;

  @ApiProperty({ description: 'Why it is a duplicate, kept for audit' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  reason: string;
}
