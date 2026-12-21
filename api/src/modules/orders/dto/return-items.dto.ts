import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';

export class ReturnItemLineDto {
  @ApiProperty({ description: 'Order item being brought back' })
  @IsUUID()
  itemId: string;

  @ApiProperty({ description: 'How many are coming back' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  quantity: number;

  @ApiProperty({ description: 'true: back on the shelf. false: written off (damaged, expired, opened)' })
  @IsBoolean()
  restock: boolean;
}

export class ReturnItemsDto {
  @ApiProperty({ type: [ReturnItemLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReturnItemLineDto)
  items: ReturnItemLineDto[];

  @ApiProperty({ description: 'Why the goods came back — kept on the return' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason: string;

  @ApiProperty({ description: 'How the money goes back: a payment method name (e.g. CASH), or WALLET for store credit' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  refundMethod: string;

  @ApiProperty({ description: 'Client-generated UUID for idempotent retries' })
  @IsUUID()
  clientRequestId: string;

  @ApiPropertyOptional({ description: "Supervisor's or manager's PIN, when a cashier makes the return" })
  @IsOptional()
  @IsString()
  approverPin?: string;
}
