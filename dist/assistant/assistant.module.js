"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AssistantModule = void 0;
const common_1 = require("@nestjs/common");
const menu_service_1 = require("../menu/menu.service");
const orders_module_1 = require("../orders/orders.module");
const settings_service_1 = require("../settings/settings.service");
const anthropic_provider_1 = require("./anthropic.provider");
const assistant_controller_1 = require("./assistant.controller");
const assistant_service_1 = require("./assistant.service");
const llm_provider_1 = require("./llm-provider");
const tools_1 = require("./tools");
let AssistantModule = class AssistantModule {
};
exports.AssistantModule = AssistantModule;
exports.AssistantModule = AssistantModule = __decorate([
    (0, common_1.Module)({
        imports: [menu_service_1.MenuModule, orders_module_1.OrdersModule, settings_service_1.SettingsModule],
        providers: [assistant_service_1.AssistantService, tools_1.AssistantTools, anthropic_provider_1.AnthropicProvider, { provide: llm_provider_1.LLM_PROVIDER, useExisting: anthropic_provider_1.AnthropicProvider }],
        controllers: [assistant_controller_1.AssistantController, assistant_controller_1.AdminAssistantController],
    })
], AssistantModule);
//# sourceMappingURL=assistant.module.js.map