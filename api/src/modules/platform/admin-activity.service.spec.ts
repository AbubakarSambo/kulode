import { PrismaService } from '../prisma/prisma.service';
import { AdminActivityService } from './admin-activity.service';

const person = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  firstName: id,
  lastName: 'Person',
  email: `${id}@example.com`,
  hasPlaceholderEmail: false,
  lastLoginAt: null,
  ...over,
});

describe('AdminActivityService', () => {
  it('lists each org\'s admins, counting members from elsewhere once, newest activity first', async () => {
    const early = new Date('2026-12-01T10:00:00Z');
    const late = new Date('2026-12-12T10:00:00Z');
    const prisma = {
      organization: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'quiet', name: 'Quiet', users: [{ ...person('q'), roles: ['ADMIN'], lastSeenAt: null }], userMemberships: [] },
          {
            id: 'busy',
            name: 'Busy',
            users: [{ ...person('owner'), roles: ['ADMIN', 'SUPER_ADMIN'], lastSeenAt: early }],
            userMemberships: [
              { roles: ['SUPER_ADMIN'], lastSeenAt: null, user: person('owner', { organizationId: 'busy' }) },
              { roles: ['ADMIN'], lastSeenAt: late, user: person('visitor', { organizationId: 'quiet' }) },
            ],
          },
        ]),
      },
    };

    const { organizations } = await new AdminActivityService(prisma as unknown as PrismaService).getAdminActivity();

    expect(organizations.map((o) => [o.id, o.lastSeenAt])).toEqual([['busy', late], ['quiet', null]]);
    expect(organizations[0].admins.map((a) => [a.id, a.role])).toEqual([['visitor', 'ADMIN'], ['owner', 'SUPER_ADMIN']]);
  });
});
