import { Controller, Get, Header, Param } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common';
import { WrappedService } from './wrapped.service';

// The link a diner opens. No login: the token in the URL is the only key, so it is long and random,
// the lookup is rate-limited, and the response is never cached or indexed.
@ApiExcludeController()
@Public()
@Controller('public/wrapped')
export class WrappedPublicController {
  constructor(private readonly wrapped: WrappedService) {}

  @Get(':token')
  @Throttle({ global: { limit: 30, ttl: 60000 } })
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  get(@Param('token') token: string) {
    return this.wrapped.getPublic(token);
  }
}
