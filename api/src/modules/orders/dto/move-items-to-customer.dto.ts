import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';

export class MoveItemToCustomerLineDto {
  @ApiProperty({ description: 'Order item to move' })
  @IsUUID()
  itemId: string;

  @ApiPropertyOptional({ description: 'How many to move; the whole line when left out' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  quantity?: number;
}

export class MoveItemsToCustomerDto {
  @ApiProperty({ type: [MoveItemToCustomerLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => MoveItemToCustomerLineDto)
  items: MoveItemToCustomerLineDto[];

  @ApiProperty({ description: 'Customer the items should have been charged to' })
  @IsUUID()
  toCustomerId: string;

  @ApiProperty({ description: 'Why — kept on both orders and both wallet entries' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason: string;

  @ApiProperty({ description: 'Client-generated UUID for idempotent retries' })
  @IsUUID()
  clientRequestId: string;

  @ApiPropertyOptional({ description: "Supervisor's or manager's PIN, when the charge puts the customer into debt and the organisation requires approval" })
  @IsOptional()
  @IsString()
  approverPin?: string;
}
