import { BadRequestException, NotFoundException } from '@nestjs/common';
import { WrappedService } from './wrapped.service';

describe('WrappedService', () => {
  const makePrisma = () => ({
    organization: { findUnique: jest.fn(), update: jest.fn() },
    customerWrapped: { findUnique: jest.fn(), count: jest.fn(), aggregate: jest.fn(), updateMany: jest.fn() },
  });

  const service = (prisma: ReturnType<typeof makePrisma>) => new WrappedService(prisma as never);

  describe('getPublic', () => {
    const row = (overrides: Record<string, unknown> = {}, orgOverrides: Record<string, unknown> = {}) => ({
      token: 't',
      revokedAt: null,
      data: { year: 2026, firstName: 'Ada', visits: 12 },
      organization: { name: 'The Courtyard', logo: null, wrappedEnabled: true, ...orgOverrides },
      ...overrides,
    });

    it('returns the snapshot with the restaurant name', async () => {
      const prisma = makePrisma();
      prisma.customerWrapped.findUnique.mockResolvedValue(row());
      await expect(service(prisma).getPublic('t')).resolves.toEqual({
        restaurant: { name: 'The Courtyard', logo: null },
        year: 2026,
        firstName: 'Ada',
        visits: 12,
      });
    });

    it('is a plain 404 for an unknown token', async () => {
      const prisma = makePrisma();
      prisma.customerWrapped.findUnique.mockResolvedValue(null);
      await expect(service(prisma).getPublic('nope')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('is a plain 404 once the link is revoked', async () => {
      const prisma = makePrisma();
      prisma.customerWrapped.findUnique.mockResolvedValue(row({ revokedAt: new Date() }));
      await expect(service(prisma).getPublic('t')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('is a plain 404 when the restaurant has switched the feature off', async () => {
      const prisma = makePrisma();
      prisma.customerWrapped.findUnique.mockResolvedValue(row({}, { wrappedEnabled: false }));
      await expect(service(prisma).getPublic('t')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('generate', () => {
    it('refuses until the restaurant has switched it on', async () => {
      const prisma = makePrisma();
      prisma.organization.findUnique.mockResolvedValue({ posMode: 'RESTAURANT', wrappedEnabled: false, timezone: 'Africa/Lagos' });
      await expect(service(prisma).generate('org-1', 2026)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses for a shop', async () => {
      const prisma = makePrisma();
      prisma.organization.findUnique.mockResolvedValue({ posMode: 'RETAIL', wrappedEnabled: true, timezone: 'Africa/Lagos' });
      await expect(service(prisma).generate('org-1', 2026)).rejects.toThrow('restaurants');
    });

    it('rejects a year in the future', async () => {
      const prisma = makePrisma();
      await expect(service(prisma).generate('org-1', new Date().getFullYear() + 1)).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  it('switching on is refused for a shop', async () => {
    const prisma = makePrisma();
    prisma.organization.findUnique.mockResolvedValue({ posMode: 'RETAIL', wrappedEnabled: false, timezone: 'Africa/Lagos' });
    await expect(service(prisma).setEnabled('org-1', true)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.organization.update).not.toHaveBeenCalled();
  });

  it('revoking an unknown customer is a 404', async () => {
    const prisma = makePrisma();
    prisma.customerWrapped.updateMany.mockResolvedValue({ count: 0 });
    await expect(service(prisma).revoke('org-1', 'cust-1', 2026)).rejects.toBeInstanceOf(NotFoundException);
  });
});
