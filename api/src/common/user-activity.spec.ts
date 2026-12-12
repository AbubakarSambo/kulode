import type { PrismaService } from '../modules/prisma/prisma.service';
import { recordSeen, recordSignIn } from './user-activity';

const now = new Date('2026-12-12T12:00:00Z');
const prismaWith = (executeRaw: jest.Mock) => ({ $executeRaw: executeRaw }) as unknown as PrismaService;
const seen = { userId: 'u', organizationId: 'o', isHomeOrganization: true };

describe('user activity', () => {
  it('writes "last active" only once it is five minutes old', async () => {
    const executeRaw = jest.fn().mockResolvedValue(1);

    await recordSeen(prismaWith(executeRaw), { ...seen, lastSeenAt: new Date('2026-12-12T11:56:00Z') }, now);
    expect(executeRaw).not.toHaveBeenCalled();

    await recordSeen(prismaWith(executeRaw), { ...seen, lastSeenAt: new Date('2026-12-12T11:55:00Z') }, now);
    await recordSeen(prismaWith(executeRaw), { ...seen, lastSeenAt: null }, now);
    expect(executeRaw).toHaveBeenCalledTimes(2);
  });

  it('never fails the sign-in it is recording', async () => {
    const executeRaw = jest.fn().mockRejectedValue(new Error('database is down'));

    await expect(recordSignIn(prismaWith(executeRaw), 'u', now)).resolves.toBeUndefined();
  });
});
