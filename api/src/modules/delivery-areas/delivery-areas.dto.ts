import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsNotEmpty, IsNumber, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class DeliveryAreaDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  price!: number;
}

export class ImportDeliveryItemDto extends DeliveryAreaDto {
  @IsUUID()
  menuItemId!: string;
}

export class ImportDeliveryAreasDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ImportDeliveryItemDto)
  items!: ImportDeliveryItemDto[];
}
