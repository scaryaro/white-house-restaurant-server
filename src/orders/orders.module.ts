import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.service';
import { SettingsModule } from '../settings/settings.service';
import { EventsGateway } from './events.gateway';
import { AdminOrdersController, OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { WhatsAppNotificationsService } from './whatsapp-notifications.service';

@Module({
  imports: [AuditModule, SettingsModule],
  providers: [OrdersService, EventsGateway, WhatsAppNotificationsService],
  controllers: [OrdersController, AdminOrdersController],
  exports: [OrdersService, EventsGateway],
})
export class OrdersModule {}
