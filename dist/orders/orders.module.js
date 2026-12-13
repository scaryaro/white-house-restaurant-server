"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OrdersModule = void 0;
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../audit/audit.service");
const settings_service_1 = require("../settings/settings.service");
const events_gateway_1 = require("./events.gateway");
const orders_controller_1 = require("./orders.controller");
const orders_service_1 = require("./orders.service");
const whatsapp_notifications_service_1 = require("./whatsapp-notifications.service");
let OrdersModule = class OrdersModule {
};
exports.OrdersModule = OrdersModule;
exports.OrdersModule = OrdersModule = __decorate([
    (0, common_1.Module)({
        imports: [audit_service_1.AuditModule, settings_service_1.SettingsModule],
        providers: [orders_service_1.OrdersService, events_gateway_1.EventsGateway, whatsapp_notifications_service_1.WhatsAppNotificationsService],
        controllers: [orders_controller_1.OrdersController, orders_controller_1.AdminOrdersController],
        exports: [orders_service_1.OrdersService, events_gateway_1.EventsGateway],
    })
], OrdersModule);
//# sourceMappingURL=orders.module.js.map