import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class LinkCustomerDto {
  @ApiProperty({ description: 'The existing customer this transfer payer really is' })
  @IsUUID()
  targetCustomerId: string;
}
