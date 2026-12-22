import { Module } from '@nestjs/common';
import { APP_GUARD, APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { SentryModule } from '@sentry/nestjs/setup';
import { ConfigModule } from './config';
import { PrismaModule } from './modules/prisma';
import { AnalyticsModule } from './modules/analytics';
import { AuthModule } from './modules/auth';
import { UsersModule } from './modules/users';
import { OrganizationsModule } from './modules/organizations';
import { ClientsModule } from './modules/clients';
import { InvoicesModule } from './modules/invoices';
import { PaymentsModule } from './modules/payments';
import { ExpensesModule } from './modules/expenses';
import { PaystackModule } from './modules/paystack';
import { MoniepointModule } from './modules/moniepoint';
import { ReconciliationModule } from './modules/reconciliation/reconciliation.module';
import { ReportsModule } from './modules/reports';
import { VendorsModule } from './modules/vendors';
import { PlatformModule } from './modules/platform';
import { EmailModule } from './modules/email';
import { SubscriptionModule } from './modules/subscription';
import { InventoryModule } from './modules/inventory';
import { TaxModule } from './modules/tax';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { DebugController } from './common/debug/debug.controller';
import { AiModule } from './modules/ai/ai.module';
import { MenuModule } from './modules/menu';
import { TablesModule } from './modules/tables';
import { OrdersModule } from './modules/orders';
import { GroupDashboardModule } from './modules/group-dashboard';
import { WrappedModule } from './modules/wrapped';
import { YearReviewModule } from './modules/year-review';
import { ShiftsModule } from './modules/shifts';
import { CustomersModule } from './modules/customers';
import { WalletModule } from './modules/wallet';
import { GoogleSheetsModule } from './modules/google-sheets';
import { SheetSyncModule } from './modules/sheet-sync';
import { PosReportsModule } from './modules/pos-reports';
import { LeaderboardModule } from './modules/leaderboard';
import { CollectionModule } from './modules/collection';
import { InvoiceCollectionsModule } from './modules/invoice-collections';
import { LoyaltyModule } from './modules/loyalty';
import { PrintersModule } from './modules/printers';
import { SupportAgentModule } from './modules/support-agent/support-agent.module';
import { OnlineOrderingModule } from './modules/online-ordering/online-ordering.module';
import { DeliveryAreasModule } from './modules/delivery-areas/delivery-areas.module';
import { OrderTypesModule } from './modules/order-types';
import { HeldSalesModule } from './modules/held-sales';
import { PaymentTypesModule } from './modules/payment-types';
import { FeedModule } from './modules/feed';
import { DemoModule } from './modules/demo';
import {
  JwtAuthGuard,
  RolesGuard,
  GlobalExceptionFilter,
  TransformInterceptor,
  LoggingInterceptor,
  SubscriptionReadOnlyGuard,
  ImpersonationReadOnlyGuard,
  SetupAccessGuard,
} from './common';



@Module({
  imports: [
    // Must be the first module — wires up Sentry's request-lifecycle instrumentation (no-ops if
    // instrument.ts didn't call Sentry.init(), i.e. SENTRY_DSN isn't set).
    SentryModule.forRoot(),
    ConfigModule,
    ThrottlerModule.forRoot([{ name: 'global', ttl: 60000, limit: 60 }]),
    // SCHEDULER_DISABLED=true starts the API with no @Cron/@Interval jobs running, so a second
    // copy can be brought up next to the live one (e.g. while moving the service) without every
    // scheduled job firing twice. Leave it unset everywhere else.
    ScheduleModule.forRoot(
      process.env.SCHEDULER_DISABLED === 'true'
        ? { cronJobs: false, intervals: false, timeouts: false }
        : {},
    ),
    PrismaModule,
    AnalyticsModule,
    EmailModule,
    AuthModule,
    UsersModule,
    OrganizationsModule,
    ClientsModule,
    CustomersModule,
    InvoicesModule,
    PaymentsModule,
    ExpensesModule,
    PaystackModule,
    MoniepointModule,
    ReconciliationModule,
    ReportsModule,
    VendorsModule,
    PlatformModule,
    InventoryModule,
    SubscriptionModule,
    TaxModule,
    MaintenanceModule,
    AiModule,
    MenuModule,
    TablesModule,
    OrdersModule,
    GroupDashboardModule,
    WrappedModule,
    YearReviewModule,
    ShiftsModule,
    WalletModule,
    GoogleSheetsModule,
    SheetSyncModule,
    PosReportsModule,
    LeaderboardModule,
    CollectionModule,
    InvoiceCollectionsModule,
    LoyaltyModule,
    PrintersModule,
    SupportAgentModule,
    OrderTypesModule,
    OnlineOrderingModule,
    DeliveryAreasModule,
    HeldSalesModule,
    PaymentTypesModule,
    FeedModule,
    DemoModule,
  ],
  controllers: [DebugController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    // Global JWT Auth Guard
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    // "View as" sessions are read-only — runs right after auth so it wins over role/plan errors
    {
      provide: APP_GUARD,
      useClass: ImpersonationReadOnlyGuard,
    },
    // Global Roles Guard
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    // Money settings are closed to a platform manager's setup access
    {
      provide: APP_GUARD,
      useClass: SetupAccessGuard,
    },
    // Global Subscription Read-Only Guard
    {
      provide: APP_GUARD,
      useClass: SubscriptionReadOnlyGuard,
    },
    // Global Exception Filter
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
    // Global Response Transform
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },
    // Logs method/path/status/duration per request — visible in Railway's log viewer.
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
  ],
})
export class AppModule {}
