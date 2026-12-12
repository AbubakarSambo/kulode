import { Logger } from '@nestjs/common';
import type { PrismaService } from '../modules/prisma/prisma.service';

/** How stale "last active" may get before it is written again, so requests don't each cause a write. */
export const SEEN_WRITE_INTERVAL_MS = 5 * 60 * 1000;

const logger = new Logger('UserActivity');

// The columns hold UTC with no zone, so the time is converted explicitly: left alone, it would be
// written in whatever zone the database session is in.
//
// Raw SQL on purpose: a Prisma update would also move `updated_at`, which means the record was edited.
// Failures are logged and swallowed: noting that someone was here must never stop them getting in.
async function note(write: () => Promise<unknown>): Promise<void> {
  try {
    await write();
  } catch (error) {
    logger.warn(`Could not record user activity: ${(error as Error).message}`);
  }
}

export function recordSignIn(prisma: PrismaService, userId: string, now = new Date()) {
  return note(() => prisma.$executeRaw`UPDATE users SET last_login_at = (${now}::timestamptz AT TIME ZONE 'UTC'),
    last_seen_at = (${now}::timestamptz AT TIME ZONE 'UTC') WHERE id = ${userId}`);
}

/**
 * `organizationId` is the business being used: the user's own (kept on the user), or another they
 * are a member of (kept on that membership).
 */
export function recordSeen(
  prisma: PrismaService,
  seen: { userId: string; organizationId: string; isHomeOrganization: boolean; lastSeenAt: Date | null | undefined },
  now = new Date(),
) {
  if (seen.lastSeenAt && now.getTime() - seen.lastSeenAt.getTime() < SEEN_WRITE_INTERVAL_MS) return Promise.resolve();
  return note(() =>
    seen.isHomeOrganization
      ? prisma.$executeRaw`UPDATE users SET last_seen_at = (${now}::timestamptz AT TIME ZONE 'UTC') WHERE id = ${seen.userId}`
      : prisma.$executeRaw`UPDATE user_organizations SET last_seen_at = (${now}::timestamptz AT TIME ZONE 'UTC')
          WHERE user_id = ${seen.userId} AND organization_id = ${seen.organizationId}`,
  );
}
