import { Module } from '@nestjs/common';
import { WrappedController } from './wrapped.controller';
import { WrappedPublicController } from './wrapped-public.controller';
import { WrappedService } from './wrapped.service';

@Module({
  controllers: [WrappedController, WrappedPublicController],
  providers: [WrappedService],
  exports: [WrappedService],
})
export class WrappedModule {}
