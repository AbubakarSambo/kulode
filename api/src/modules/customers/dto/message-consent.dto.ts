import { IsBoolean } from 'class-validator';

export class MessageConsentDto {
  @IsBoolean()
  consent!: boolean;
}
