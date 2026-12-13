import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { PIN_REGEX } from '../../../common/pin';

const DISCOUNT_TYPES = ['PERCENTAGE', 'FIXED', 'TARGET_TOTAL'] as const;

export class ApplyDiscountDto {
  @ApiProperty({ enum: DISCOUNT_TYPES })
  @IsIn(DISCOUNT_TYPES)
  discountType: (typeof DISCOUNT_TYPES)[number];

  @ApiProperty({ description: 'A percentage (0-100), a fixed currency amount, or (TARGET_TOTAL) the final amount the guest should pay including VAT, service charge and delivery. 0 clears an existing discount. TARGET_TOTAL is saved as a FIXED discount.' })
  @IsNumber()
  @Min(0)
  value: number;

  @ApiProperty({ description: 'Required for audit — an unrestricted till-side discount is a fraud vector' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  reason: string;

  @ApiPropertyOptional({ description: "A supervisor/manager's PIN — required when a cashier applies a discount" })
  @IsOptional()
  @Matches(PIN_REGEX, { message: 'PIN must be 4 digits' })
  approverPin?: string;
}

export { DISCOUNT_TYPES };
