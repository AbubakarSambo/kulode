import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';

@Injectable()
export class PlatformManagerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { user } = context.switchToHttp().getRequest();

    if (!user || !(user.isPlatformManager || user.isPlatformAdmin)) {
      throw new ForbiddenException('Platform manager access required');
    }

    return true;
  }
}
