import { Injectable, Logger } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { normalizePhone } from '../common/util';
import { whatsappConfig } from '../config';

const STATUS_TEXT: Record<OrderStatus, string> = {
  AWAITING_VERIFICATION: 'Awaiting payment verification',
  CANCELLATION_REQUESTED: 'Cancellation request sent for review',
  CONFIRMED: 'Payment confirmed',
  PREPARING: 'Preparing',
  READY: 'Ready',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  PAYMENT_REJECTED: 'Payment proof needs attention',
};

@Injectable()
export class WhatsAppNotificationsService {
  private readonly logger = new Logger(WhatsAppNotificationsService.name);

  async sendOrderUpdate(phone: string, customerName: string, code: string, status: OrderStatus, optedIn: boolean) {
    if (!optedIn) return;
    const config = whatsappConfig();
    if (!config) return;
    const recipient = normalizePhone(phone);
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
      if (!response.ok) this.logger.warn(`WhatsApp order update failed with HTTP ${response.status}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`WhatsApp order update request failed: ${message}`);
    }
  }
}
