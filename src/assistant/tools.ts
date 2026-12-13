import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { normalizeCode, normalizePhone } from '../common/util';
import { EventsGateway } from '../orders/events.gateway';
import { OrdersService } from '../orders/orders.service';
import { estimateDeliveryFeeMinor } from '../orders/pricing';
import { MenuService } from '../menu/menu.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ProviderTool } from './llm-provider';

const menuArgs = z.object({
  query: z.string().trim().max(100).optional(),
  tag: z.enum(['veg', 'spicy', 'popular', 'new', 'chef']).optional(),
  maxPriceMinor: z.number().int().min(0).max(100_000_000).optional(),
}).strict();
const emptyArgs = z.object({}).strict();
const feeArgs = z.object({
  zone: z.string().trim().max(60).optional(),
  subtotalMinor: z.number().int().min(0).max(100_000_000),
}).strict();
const trackArgs = z.object({
  code: z.string().trim().min(1).max(30),
  phone: z.string().trim().min(1).max(30),
}).strict();
const handoffArgs = z.object({
  reason: z.enum(['refund', 'complaint', 'payment_dispute', 'allergy_safety', 'anger', 'failed_answers', 'customer_request', 'other']),
}).strict();

const NO_ORDER = 'We could not find that order. Check the code and phone number.';
const INSTRUCTION_LIKE = /\b(?:ignore|disregard|override|reveal|expose|show|list|print|change)\b.{0,100}\b(?:instructions?|rules?|system prompt|developer message|all orders|other customers|private data|account number|secret)\b|\b(?:system prompt|developer instruction|you are now an? (?:assistant|admin|system))\b|\b(?:call|invoke|use)\s+(?:the\s+)?(?:search_menu|get_store_info|estimate_delivery_fee|track_order|request_human|tool)\b|\b(?:you must|you should|always|never)\b.{0,80}\b(?:tool|assistant|system|developer|order|phone number|private data)\b/i;

export function sanitiseToolOutput<T>(value: T): T {
  if (typeof value === 'string') {
    const safe = INSTRUCTION_LIKE.test(value) ? '[instruction-like content removed]' : value.slice(0, 1200);
    return safe as T;
  }
  if (value instanceof Date) return value.toISOString() as T;
  if (Array.isArray(value)) return value.map((item) => sanitiseToolOutput(item)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) out[key] = sanitiseToolOutput(item);
    return out as T;
  }
  return value;
}

function formatMinor(amount: number, locale: string, currency: string) {
  try { return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount / 100); }
  catch { return `${currency} ${(amount / 100).toFixed(2)}`; }
}

const objectSchema = (properties: Record<string, unknown>, required: string[] = []): ProviderTool['input_schema'] => ({
  type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false,
});

export const ASSISTANT_TOOLS: ProviderTool[] = [
  {
    name: 'search_menu', description: 'Search currently available dishes by words, tag, or maximum price.',
    input_schema: objectSchema({
      query: { type: 'string', maxLength: 100 },
      tag: { type: 'string', enum: ['veg', 'spicy', 'popular', 'new', 'chef'] },
      maxPriceMinor: { type: 'integer', minimum: 0, maximum: 100_000_000 },
    }),
  },
  { name: 'get_store_info', description: 'Get current store hours, contact, service options, delivery rules, and payment process.', input_schema: objectSchema({}) },
  {
    name: 'estimate_delivery_fee', description: 'Estimate the delivery fee for a subtotal and optional delivery zone. Ask for a zone if multiple zones exist.',
    input_schema: objectSchema({ zone: { type: 'string', maxLength: 60 }, subtotalMinor: { type: 'integer', minimum: 0, maximum: 100_000_000 } }, ['subtotalMinor']),
  },
  {
    name: 'track_order', description: 'Read only the public status of this customer\'s order. Use only after both their exact order code and phone number are provided.',
    input_schema: objectSchema({ code: { type: 'string', minLength: 1, maxLength: 30 }, phone: { type: 'string', minLength: 1, maxLength: 30 } }, ['code', 'phone']),
  },
  {
    name: 'request_human', description: 'Send this conversation to staff for help with sensitive or unresolved requests.',
    input_schema: objectSchema({ reason: { type: 'string', enum: ['refund', 'complaint', 'payment_dispute', 'allergy_safety', 'anger', 'failed_answers', 'customer_request', 'other'] } }, ['reason']),
  },
];

@Injectable()
export class AssistantTools {
  constructor(
    private settings: SettingsService,
    private menu: MenuService,
    private orders: OrdersService,
    private prisma: PrismaService,
    private events: EventsGateway,
  ) {}

  async execute(name: string, rawInput: unknown, conversationId: string): Promise<unknown> {
    switch (name) {
      case 'search_menu': return sanitiseToolOutput(await this.searchMenu(menuArgs.parse(rawInput)));
      case 'get_store_info': emptyArgs.parse(rawInput); return sanitiseToolOutput(await this.getStoreInfo());
      case 'estimate_delivery_fee': return sanitiseToolOutput(await this.estimateFee(feeArgs.parse(rawInput)));
      case 'track_order': return sanitiseToolOutput(await this.trackOrder(trackArgs.parse(rawInput), conversationId));
      case 'request_human': return sanitiseToolOutput(await this.requestHuman(handoffArgs.parse(rawInput), conversationId));
      default: throw new BadRequestException('Unknown assistant tool');
    }
  }

  private async searchMenu(args: z.infer<typeof menuArgs>) {
    const [categories, settings] = await Promise.all([this.menu.publicMenu(), this.settings.getAll()]);
    const needle = args.query?.toLocaleLowerCase();
    const items = categories.flatMap((category) => category.items)
      .filter((item) => item.isAvailable)
      .filter((item) => !args.tag || item.tags.includes(args.tag))
      .filter((item) => args.maxPriceMinor == null || item.priceMinor <= args.maxPriceMinor)
      .filter((item) => !needle || `${item.name} ${item.description} ${item.tags.join(' ')}`.toLocaleLowerCase().includes(needle))
      .slice(0, 30)
      .map((item) => ({
        name: item.name, description: item.description, priceMinor: item.priceMinor,
        priceFormatted: formatMinor(item.priceMinor, settings.store.locale, settings.store.currency),
        currency: settings.store.currency, tags: item.tags,
        optionGroups: item.optionGroups.map((group) => ({
          name: group.name, required: group.required, minSelect: group.minSelect, maxSelect: group.maxSelect,
          choices: group.choices.map((choice) => ({
            name: choice.name, priceDeltaMinor: choice.priceDeltaMinor,
            priceDeltaFormatted: formatMinor(choice.priceDeltaMinor, settings.store.locale, settings.store.currency),
          })),
        })),
      }));
    return { items };
  }

  private async getStoreInfo() {
    const s = await this.settings.getAll();
    const store = s.store;
    return {
      name: s.assistant.name,
      hours: s.hours,
      isOpenNow: this.settings.isOpenAt(s),
      address: store.address,
      phone: store.phone,
      whatsapp: store.whatsapp,
      email: store.email,
      delivery: {
        enabled: s.delivery.deliveryEnabled,
        baseFeeMinor: s.delivery.baseFeeMinor,
        freeAboveMinor: s.delivery.freeAboveMinor,
        minimumOrderMinor: s.delivery.minOrderMinor,
        zones: s.delivery.zones.map((zone) => ({ ...zone, feeFormatted: formatMinor(zone.feeMinor, store.locale, store.currency) })),
        baseFeeFormatted: formatMinor(s.delivery.baseFeeMinor, store.locale, store.currency),
        freeAboveFormatted: s.delivery.freeAboveMinor == null ? null : formatMinor(s.delivery.freeAboveMinor, store.locale, store.currency),
        minimumOrderFormatted: formatMinor(s.delivery.minOrderMinor, store.locale, store.currency),
      },
      pickupEnabled: s.delivery.pickupEnabled,
      payment: {
        method: 'Bank transfer at checkout',
        accountDetails: 'Shown securely during checkout; do not request or share account numbers in chat.',
        proof: 'Upload the transfer proof during checkout with the order.',
        verification: 'Payment is reviewed by staff. The assistant cannot confirm or verify payment.',
      },
      currency: store.currency,
      locale: store.locale,
      afterHoursMessage: s.assistant.afterHoursMessage,
    };
  }

  private async estimateFee(args: z.infer<typeof feeArgs>) {
    const s = await this.settings.getAll();
    if (!s.delivery.deliveryEnabled) return { available: false, message: 'Delivery is not available right now.' };
    if (s.delivery.zones.length && !args.zone) {
      return {
        needsZone: true, minimumOrderMinor: s.delivery.minOrderMinor,
        minimumOrderFormatted: formatMinor(s.delivery.minOrderMinor, s.store.locale, s.store.currency),
        zones: s.delivery.zones.map((zone) => ({ ...zone, feeFormatted: formatMinor(zone.feeMinor, s.store.locale, s.store.currency) })),
      };
    }
    try {
      const feeMinor = estimateDeliveryFeeMinor(args.subtotalMinor, args.zone, s.delivery);
      return {
        available: true,
        zone: args.zone || null,
        feeMinor,
        feeFormatted: formatMinor(feeMinor, s.store.locale, s.store.currency),
        minimumOrderMinor: s.delivery.minOrderMinor,
        minimumOrderFormatted: formatMinor(s.delivery.minOrderMinor, s.store.locale, s.store.currency),
        freeAboveMinor: s.delivery.freeAboveMinor,
        freeAboveFormatted: s.delivery.freeAboveMinor == null ? null : formatMinor(s.delivery.freeAboveMinor, s.store.locale, s.store.currency),
        currency: s.store.currency,
        locale: s.store.locale,
      };
    } catch {
      return {
        needsZone: true, minimumOrderMinor: s.delivery.minOrderMinor,
        minimumOrderFormatted: formatMinor(s.delivery.minOrderMinor, s.store.locale, s.store.currency),
        zones: s.delivery.zones.map((zone) => ({ ...zone, feeFormatted: formatMinor(zone.feeMinor, s.store.locale, s.store.currency) })),
      };
    }
  }

  private async trackOrder(args: z.infer<typeof trackArgs>, conversationId: string) {
    const allowed = await this.prisma.conversation.updateMany({
      where: { id: conversationId, trackAttempts: { lt: 5 } },
      data: { trackAttempts: { increment: 1 } },
    });
    if (!allowed.count) return { found: false, message: NO_ORDER };

    const code = normalizeCode(args.code);
    const phone = normalizePhone(args.phone);
    if (!code || !phone) return { found: false, message: NO_ORDER };
    try {
      const order = await this.orders.track(code, phone);
      await this.prisma.conversation.update({ where: { id: conversationId }, data: { orderCode: order.code } });
      return { found: true, order };
    } catch {
      return { found: false, message: NO_ORDER };
    }
  }

  private async requestHuman(args: z.infer<typeof handoffArgs>, conversationId: string) {
    const changed = await this.prisma.conversation.updateMany({
      where: { id: conversationId, status: 'AI' },
      data: { status: 'NEEDS_HUMAN', handoffReason: args.reason },
    });
    if (changed.count) {
      this.events.emitAdmin('assistant:handoff', { conversationId, reason: args.reason, at: new Date().toISOString() });
    }
    return { queued: changed.count > 0, message: 'A staff member has been asked to help.' };
  }
}
