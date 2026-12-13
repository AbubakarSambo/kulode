import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateOrderItemDto {
  @ApiPropertyOptional({ description: 'A restaurant-menu item (RESTAURANT posMode). Exactly one of menuItemId/inventoryItemId is required.' })
  @IsOptional()
  @IsUUID()
  menuItemId?: string;

  @ApiPropertyOptional({ description: 'A retail catalog item sold directly, e.g. scanned by barcode (RETAIL posMode). Exactly one of menuItemId/inventoryItemId is required.' })
  @IsOptional()
  @IsUUID()
  inventoryItemId?: string;

  @ApiProperty({ example: 2 })
  @IsNumber()
  @Min(0.01)
  quantity: number;

  @ApiPropertyOptional({ example: 'No pepper' })
  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateOrderDto {
  @ApiPropertyOptional({ description: 'Required for order types with requiresTable set (e.g. Dine In)' })
  @IsOptional()
  @IsUUID()
  tableId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  waiterId?: string;

  @ApiPropertyOptional({ description: 'Name of an active OrderType for this org', default: 'Dine In' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  source?: string;

  @ApiProperty({ type: [CreateOrderItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items: CreateOrderItemDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ description: 'Adds that delivery area\'s fee to the order' })
  @IsOptional()
  @IsUUID()
  deliveryAreaId?: string;

  @ApiPropertyOptional({ description: 'Apply VAT to this order. Defaults to the org setting when omitted; has no effect if the org hasn\'t enabled VAT.' })
  @IsOptional()
  @IsBoolean()
  applyVat?: boolean;

  @ApiPropertyOptional({ description: 'Apply entertainment/consumption tax to this order. Defaults to the org setting when omitted; has no effect if the org hasn\'t enabled it.' })
  @IsOptional()
  @IsBoolean()
  applyEntertainmentTax?: boolean;

  @ApiPropertyOptional({ description: 'Apply the service charge to this order. Defaults to the org setting when omitted; has no effect if the org hasn\'t enabled it.' })
  @IsOptional()
  @IsBoolean()
  applyServiceCharge?: boolean;

  @ApiProperty({ description: 'Client-generated UUID for idempotent retries (e.g. from the offline queue)' })
  @IsNotEmpty()
  @IsUUID()
  clientRequestId: string;
}
