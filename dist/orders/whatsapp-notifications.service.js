"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var WhatsAppNotificationsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.WhatsAppNotificationsService = void 0;
const common_1 = require("@nestjs/common");
const util_1 = require("../common/util");
const config_1 = require("../config");
const STATUS_TEXT = {
    AWAITING_VERIFICATION: 'Awaiting payment verification',
    CANCELLATION_REQUESTED: 'Cancellation request sent for review',
    CONFIRMED: 'Payment confirmed',
    PREPARING: 'Preparing',
    READY: 'Ready',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled',
    PAYMENT_REJECTED: 'Payment proof needs attention',
};
let WhatsAppNotificationsService = WhatsAppNotificationsService_1 = class WhatsAppNotificationsService {
    logger = new common_1.Logger(WhatsAppNotificationsService_1.name);
    async sendOrderUpdate(phone, customerName, code, status, optedIn) {
        if (!optedIn)
            return;
        const config = (0, config_1.whatsappConfig)();
        if (!config)
            return;
        const recipient = (0, util_1.normalizePhone)(phone);
        if (!recipient) {
            this.logger.warn('WhatsApp order update skipped because the recipient phone number is invalid');
            return;
        }
        try {
            const response = await fetch(`https://graph.facebook.com/${config.graphApiVersion}/${config.phoneNumberId}/messages`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${config.accessToken}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    messaging_product: 'whatsapp',
                    to: recipient.slice(1),
                    type: 'template',
                    template: {
                        name: config.templateName,
                        language: { code: config.templateLanguage },
                        components: [{
                                type: 'body',
                                parameters: [
                                    { type: 'text', text: customerName },
                                    { type: 'text', text: code },
                                    { type: 'text', text: STATUS_TEXT[status] },
                                ],
                            }],
                    },
                }),
            });
            if (!response.ok)
                this.logger.warn(`WhatsApp order update failed with HTTP ${response.status}`);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.error(`WhatsApp order update request failed: ${message}`);
        }
    }
};
exports.WhatsAppNotificationsService = WhatsAppNotificationsService;
exports.WhatsAppNotificationsService = WhatsAppNotificationsService = WhatsAppNotificationsService_1 = __decorate([
    (0, common_1.Injectable)()
], WhatsAppNotificationsService);
//# sourceMappingURL=whatsapp-notifications.service.js.map