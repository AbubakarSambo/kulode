import { SetMetadata } from '@nestjs/common';

export const OWNER_ONLY_KEY = 'ownerOnly';

/**
 * Money settings (payout bank accounts, payment keys, billing): closed to a platform manager's
 * temporary setup access, whatever role it carries. Enforced by SetupAccessGuard.
 */
export const OwnerOnly = () => SetMetadata(OWNER_ONLY_KEY, true);
