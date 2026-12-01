import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { OWNER_ONLY_KEY } from '../decorators/owner-only.decorator';

export const OWNER_ONLY_MESSAGE = 'Only the business owner can change payment, bank or billing settings.';

@Injectable()
export class SetupAccessGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const ownerOnly = this.reflector.getAllAndOverride<boolean>(OWNER_ONLY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!ownerOnly) return true;

    const { user } = context.switchToHttp().getRequest();
    if (user?.viaSetupAccess) {
      throw new ForbiddenException({ statusCode: 403, code: 'OWNER_ONLY', message: OWNER_ONLY_MESSAGE });
    }
    return true;
  }
}
