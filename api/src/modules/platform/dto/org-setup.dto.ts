import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PosMode } from '@prisma/client';
import { IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class SetupOwnerDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  ownerFirstName: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  ownerLastName: string;

  @ApiProperty()
  @IsEmail()
  ownerEmail: string;
}

export class CreateOrgSetupDto extends SetupOwnerDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  organizationName: string;

  @ApiPropertyOptional({ enum: PosMode })
  @IsOptional()
  @IsEnum(PosMode)
  posMode?: PosMode;
}

export class AddPlatformManagerDto {
  @ApiProperty()
  @IsEmail()
  email: string;
}
