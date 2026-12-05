import { IsIn, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export const WRITE_OFF_REASONS = ['DISPUTED', 'GOODWILL', 'BAD_DEBT', 'OTHER'] as const;
export type WriteOffReasonValue = (typeof WRITE_OFF_REASONS)[number];

export class WriteOffInvoiceDto {
  /** How much of the balance to write off. Leave out to write off the whole balance. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount?: number;

  @IsIn(WRITE_OFF_REASONS as unknown as string[])
  reason!: WriteOffReasonValue;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
