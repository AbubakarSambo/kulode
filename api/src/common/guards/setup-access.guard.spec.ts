import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SetupAccessGuard } from './setup-access.guard';
import { SubscriptionController } from '../../modules/subscription/subscription.controller';
import { PaystackController } from '../../modules/paystack/paystack.controller';
import { MoniepointController } from '../../modules/moniepoint/moniepoint.controller';
import { VendorsController } from '../../modules/vendors/vendors.controller';

function context(controller: any, method: string, user: object): ExecutionContext {
  return {
    getHandler: () => controller.prototype[method],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

// Every write that moves money or changes where it goes.
const MONEY_ROUTES: [any, RegExp][] = [
  [SubscriptionController, /@(Post|Patch|Delete)/],
  [PaystackController, /setup-paystack|disconnect-paystack/],
  [MoniepointController, /organizations\//],
  [VendorsController, /@(Post|Patch|Delete)/],
];

describe('SetupAccessGuard', () => {
  const guard = new SetupAccessGuard(new Reflector());

  function moneyHandlers(controller: any, pattern: RegExp) {
    return Object.getOwnPropertyNames(controller.prototype).filter((name) => {
      if (name === 'constructor') return false;
      const handler = controller.prototype[name];
      const path = Reflect.getMetadata('path', handler);
      const method = Reflect.getMetadata('method', handler);
      if (path === undefined || method === 0 /* GET */) return false;
      const verb = ['Get', 'Post', 'Put', 'Delete', 'Patch'][method];
      return pattern.test(`@${verb} ${path}`);
    });
  }

  it.each(MONEY_ROUTES)('closes the money routes of %p to setup access, not to the owner', (controller, pattern) => {
    const handlers = moneyHandlers(controller, pattern);
    expect(handlers.length).toBeGreaterThan(0);
    for (const name of handlers) {
      expect(() => guard.canActivate(context(controller, name, { viaSetupAccess: true }))).toThrow(ForbiddenException);
      expect(guard.canActivate(context(controller, name, {}))).toBe(true);
    }
  });
});
