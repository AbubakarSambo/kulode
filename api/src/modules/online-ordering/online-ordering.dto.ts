import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CheckoutItemDto {
  @IsUUID()
  menuItemId!: string;

  @IsInt()
  @Min(1)
  @Max(50)
  quantity!: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  notes?: string;
}

export class CheckoutDto {
  /** Generated once per checkout by the menu page, so a double tap can't create two orders. */
  @IsUUID()
  clientRequestId!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name!: string;

  @IsString()
  @MaxLength(25)
  phone!: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsIn(['PICKUP', 'DELIVERY'])
  fulfilment!: 'PICKUP' | 'DELIVERY';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  /** Required for delivery when the restaurant has set up areas. */
  @IsOptional()
  @IsUUID()
  deliveryAreaId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  notes?: string;

  @IsOptional()
  @Matches(/^[a-z0-9_-]{1,40}$/)
  source?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemDto)
  items!: CheckoutItemDto[];
}

export class UpdateOnlineOrderingSettingsDto {
  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsBoolean()
  pickupEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  deliveryEnabled?: boolean;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  deliveryFee?: number;

  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  opensAt?: string;

  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  closesAt?: string;

  @IsOptional()
  @IsBoolean()
  applyServiceCharge?: boolean;

  /** Empty clears it. */
  @IsOptional()
  @IsString()
  @MaxLength(25)
  alertPhone?: string;

  /** Menu item added once per portion on online orders; null stops charging for packs. */
  @IsOptional()
  @IsUUID()
  defaultTakeoutPackId?: string | null;
}

export class DeclineOnlineOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
