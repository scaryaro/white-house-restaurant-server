"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const throttler_1 = require("@nestjs/throttler");
const analytics_service_1 = require("./analytics/analytics.service");
const assistant_module_1 = require("./assistant/assistant.module");
const audit_service_1 = require("./audit/audit.service");
const auth_service_1 = require("./auth/auth.service");
const files_controller_1 = require("./files/files.controller");
const health_controller_1 = require("./health/health.controller");
const menu_service_1 = require("./menu/menu.service");
const media_service_1 = require("./media/media.service");
const orders_module_1 = require("./orders/orders.module");
const prisma_service_1 = require("./prisma/prisma.service");
const settings_service_1 = require("./settings/settings.service");
const staff_service_1 = require("./staff/staff.service");
const storage_service_1 = require("./storage/storage.service");
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            throttler_1.ThrottlerModule.forRoot([{ ttl: 60_000, limit: 200 }]),
            prisma_service_1.PrismaModule, storage_service_1.StorageModule, auth_service_1.AuthModule, audit_service_1.AuditModule, settings_service_1.SettingsModule, menu_service_1.MenuModule, media_service_1.MediaModule, orders_module_1.OrdersModule, staff_service_1.StaffModule, analytics_service_1.AnalyticsModule, assistant_module_1.AssistantModule,
        ],
        controllers: [health_controller_1.HealthController, files_controller_1.FilesController],
        providers: [{ provide: core_1.APP_GUARD, useClass: throttler_1.ThrottlerGuard }],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map