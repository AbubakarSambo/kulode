import { Body, Controller, Get, Header, HttpCode, Param, Post } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { WrappedService } from './wrapped.service';
import { WrappedAnalyticsService } from './wrapped.analytics.service';
import { MAX_CARD_INDEX, SHAREABLE_CARDS, WRAPPED_EVENT_TYPES, WrappedEventType } from './wrapped.analytics';

class WrappedEventDto {
  @IsIn(WRAPPED_EVENT_TYPES as unknown as string[])
  type!: WrappedEventType;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_CARD_INDEX)
  card?: number;

  @IsOptional()
  @IsIn(SHAREABLE_CARDS as unknown as string[])
  cardKey?: string;
}

// The link a diner opens. No login: the token in the URL is the only key, so it is long and random,
// the lookup is rate-limited, and the response is never cached or indexed.
@ApiExcludeController()
@Public()
@Controller('public/wrapped')
export class WrappedPublicController {
  constructor(
    private readonly wrapped: WrappedService,
    private readonly analytics: WrappedAnalyticsService,
  ) {}

  @Get(':token')
  @Throttle({ global: { limit: 30, ttl: 60000 } })
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  get(@Param('token') token: string) {
    return this.wrapped.getPublic(token);
  }

  // Signals from the page as the diner watches (which card they reached, finished, shared). Always
  // answers 204, whether or not the token is real, so it reveals nothing. Carries no name or amount.
  @Post(':token/event')
  @HttpCode(204)
  @Throttle({ global: { limit: 120, ttl: 60000 } })
  async event(@Param('token') token: string, @Body() dto: WrappedEventDto): Promise<void> {
    await this.analytics.record(token, dto.type, dto.card, dto.cardKey);
  }
}
