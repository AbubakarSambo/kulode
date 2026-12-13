import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface CurrentUserData {
  id: string;
  email: string;
  organizationId: string;
  roles: string[];
  firstName: string;
  lastName: string;
  isPlatformAdmin: boolean;
  isPlatformManager?: boolean;
  // Set when the caller is in this org on a platform manager's temporary setup access.
  viaSetupAccess?: boolean;
  // Set when a platform admin is viewing this org via "View as" (see ImpersonationReadOnlyGuard).
  impersonationSessionId?: string;
}

export const CurrentUser = createParamDecorator(
  (data: keyof CurrentUserData | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user as CurrentUserData;

    if (data) {
      return user[data];
    }

    return user;
  },
);
