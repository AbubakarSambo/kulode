import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { pinLookupFor } from '../../common/pin-lookup';

describe('AuthService — pinLogin', () => {
  const organizationId = 'org-1';
  const organization = { id: organizationId, name: 'Acme' };
  let prisma: { user: { findMany: jest.Mock; update: jest.Mock } };
  let service: AuthService;
  let compare: jest.SpyInstance;

  const staff = async (id: string, pin: string, pinLookup: string | null) => ({
    id,
    roles: ['WAITER'],
    organizationId,
    organization,
    pinHash: await bcrypt.hash(pin, 4),
    pinLookup,
  });

  beforeAll(() => {
    process.env.JWT_SECRET ??= 'test-secret';
  });

  beforeEach(() => {
    prisma = { user: { findMany: jest.fn(), update: jest.fn().mockResolvedValue({}) } };
    const jwt = { sign: jest.fn().mockReturnValue('token') };
    service = new AuthService(prisma as any, jwt as any, {} as any, {} as any);
    compare = jest.spyOn(bcrypt, 'compare');
  });

  afterEach(() => compare.mockRestore());

  const signIn = (pin: string) => service.pinLogin({ organizationId, pin });

  it("checks only the PIN's owner when the lookup finds them", async () => {
    const owner = await staff('a', '1111', pinLookupFor(organizationId, '1111'));
    prisma.user.findMany.mockResolvedValue([await staff('b', '2222', null), owner]);

    await expect(signIn('1111')).resolves.toMatchObject({ user: { id: 'a' } });
    expect(compare).toHaveBeenCalledTimes(1);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('signs in a PIN set before lookups existed, and records its lookup', async () => {
    prisma.user.findMany.mockResolvedValue([await staff('b', '2222', null)]);

    await expect(signIn('2222')).resolves.toMatchObject({ user: { id: 'b' } });
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'b' },
      data: { pinLookup: pinLookupFor(organizationId, '2222') },
    });
  });

  it('replaces a lookup made with an old key', async () => {
    prisma.user.findMany.mockResolvedValue([await staff('b', '2222', 'oldkey00:abc')]);

    await expect(signIn('2222')).resolves.toMatchObject({ user: { id: 'b' } });
    expect(prisma.user.update).toHaveBeenCalled();
  });

  it('still needs bcrypt to agree with the lookup', async () => {
    prisma.user.findMany.mockResolvedValue([await staff('a', '9999', pinLookupFor(organizationId, '1111'))]);

    await expect(signIn('1111')).rejects.toThrow(UnauthorizedException);
  });
});
