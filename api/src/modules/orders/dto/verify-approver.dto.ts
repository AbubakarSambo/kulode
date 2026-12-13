import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class VerifyApproverDto {
  @ApiProperty({ description: "Supervisor's or manager's PIN" })
  @IsString()
  @IsNotEmpty()
  approverPin: string;
}
