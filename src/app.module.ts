import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AnalyticsModule } from './analytics/analytics.service';
import { AssistantModule } from './assistant/assistant.module';
import { AuditModule } from './audit/audit.service';
import { AuthModule } from './auth/auth.service';
import { FilesController } from './files/files.controller';
import { HealthController } from './health/health.controller';
import { MenuModule } from './menu/menu.service';
import { MediaModule } from './media/media.service';
import { OrdersModule } from './orders/orders.module';
import { PrismaModule } from './prisma/prisma.service';
import { SettingsModule } from './settings/settings.service';
import { StaffModule } from './staff/staff.service';
import { StorageModule } from './storage/storage.service';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 200 }]),
    PrismaModule, StorageModule, AuthModule, AuditModule, SettingsModule, MenuModule, MediaModule, OrdersModule, StaffModule, AnalyticsModule, AssistantModule,
  ],
  controllers: [HealthController, FilesController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
