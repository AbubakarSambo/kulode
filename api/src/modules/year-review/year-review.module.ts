import { Module } from '@nestjs/common';
import { YearReviewController } from './year-review.controller';
import { YearReviewService } from './year-review.service';

@Module({ controllers: [YearReviewController], providers: [YearReviewService] })
export class YearReviewModule {}
