import { Equals, IsIn } from 'class-validator';

export const BULK_CONSENT_SCOPES = ['REGULARS', 'ALL'] as const;
export type BulkConsentScope = (typeof BULK_CONSENT_SCOPES)[number];

export class BulkConsentDto {
  /** REGULARS: customers who have a Year in review link. ALL: every customer with a valid number. */
  @IsIn(BULK_CONSENT_SCOPES as unknown as string[])
  scope!: BulkConsentScope;

  /** The owner's statement that these customers gave their number and agreed to be messaged. */
  @Equals(true)
  confirm!: boolean;
}
