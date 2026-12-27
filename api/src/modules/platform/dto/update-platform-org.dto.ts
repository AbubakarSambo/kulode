import { ApiPropertyOptional } from '@nestjs/swagger';
import { PlanTier, SubscriptionStatus, OrgModule, PosMode } from '@prisma/client';
import {
  IsOptional,
  IsEnum,
  IsBoolean,
  IsNumber,
  Min,
  Max,
} from 'class-validator';

export class UpdatePlatformOrgDto {
  @ApiPropertyOptional({ enum: PlanTier, example: PlanTier.PRO })
  @IsOptional()
  @IsEnum(PlanTier)
  planTier?: PlanTier;

  @ApiPropertyOptional({ enum: SubscriptionStatus, example: SubscriptionStatus.ACTIVE })
  @IsOptional()
  @IsEnum(SubscriptionStatus)
  subscriptionStatus?: SubscriptionStatus;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isGrandfathered?: boolean;

  @ApiPropertyOptional({ example: 1.5, description: 'Custom platform fee percentage (0.00 to 100.00)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  platformFeePercent?: number;

  @ApiPropertyOptional({
    enum: OrgModule,
    example: OrgModule.INVOICING,
    description: 'Which feature modules (POS, invoicing, or both) this org has access to',
  })
  @IsOptional()
  @IsEnum(OrgModule)
  enabledModules?: OrgModule;

  @ApiPropertyOptional({
    example: false,
    description: 'Internal/QA org — excluded from platform-admin analytics (GMV, org counts, top orgs, etc.)',
  })
  @IsOptional()
  @IsBoolean()
  isTestAccount?: boolean;

  @ApiPropertyOptional({
    example: false,
    description: 'Whether this org\'s closed POS sales appear in the public accounting feed (GET /public/feed/sales)',
  })
  @IsOptional()
  @IsBoolean()
  isAccountingFeedEnabled?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Whether this org\'s Super Admins and Admins can use the in-app support chat' })
  @IsOptional()
  @IsBoolean()
  supportChatEnabled?: boolean;

  @ApiPropertyOptional({
    enum: PosMode,
    example: PosMode.RETAIL,
    description: 'Business type this org is registered as (restaurant/bar vs retail/supermarket)',
  })
  @IsOptional()
  @IsEnum(PosMode)
  posMode?: PosMode;
}
