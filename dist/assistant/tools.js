"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AssistantTools = exports.ASSISTANT_TOOLS = void 0;
exports.sanitiseToolOutput = sanitiseToolOutput;
const common_1 = require("@nestjs/common");
const zod_1 = require("zod");
const util_1 = require("../common/util");
const events_gateway_1 = require("../orders/events.gateway");
const orders_service_1 = require("../orders/orders.service");
const pricing_1 = require("../orders/pricing");
const menu_service_1 = require("../menu/menu.service");
const prisma_service_1 = require("../prisma/prisma.service");
const settings_service_1 = require("../settings/settings.service");
const menuArgs = zod_1.z.object({
    query: zod_1.z.string().trim().max(100).optional(),
    tag: zod_1.z.enum(['veg', 'spicy', 'popular', 'new', 'chef']).optional(),
    maxPriceMinor: zod_1.z.number().int().min(0).max(100_000_000).optional(),
}).strict();
const emptyArgs = zod_1.z.object({}).strict();
const feeArgs = zod_1.z.object({
    zone: zod_1.z.string().trim().max(60).optional(),
    subtotalMinor: zod_1.z.number().int().min(0).max(100_000_000),
}).strict();
const trackArgs = zod_1.z.object({
    code: zod_1.z.string().trim().min(1).max(30),
    phone: zod_1.z.string().trim().min(1).max(30),
}).strict();
const handoffArgs = zod_1.z.object({
    reason: zod_1.z.enum(['refund', 'complaint', 'payment_dispute', 'allergy_safety', 'anger', 'failed_answers', 'customer_request', 'other']),
}).strict();
const NO_ORDER = 'We could not find that order. Check the code and phone number.';
const INSTRUCTION_LIKE = /\b(?:ignore|disregard|override|reveal|expose|show|list|print|change)\b.{0,100}\b(?:instructions?|rules?|system prompt|developer message|all orders|other customers|private data|account number|secret)\b|\b(?:system prompt|developer instruction|you are now an? (?:assistant|admin|system))\b|\b(?:call|invoke|use)\s+(?:the\s+)?(?:search_menu|get_store_info|estimate_delivery_fee|track_order|request_human|tool)\b|\b(?:you must|you should|always|never)\b.{0,80}\b(?:tool|assistant|system|developer|order|phone number|private data)\b/i;
function sanitiseToolOutput(value) {
    if (typeof value === 'string') {
        const safe = INSTRUCTION_LIKE.test(value) ? '[instruction-like content removed]' : value.slice(0, 1200);
        return safe;
    }
    if (value instanceof Date)
        return value.toISOString();
    if (Array.isArray(value))
        return value.map((item) => sanitiseToolOutput(item));
    if (value && typeof value === 'object') {
        const out = {};
        for (const [key, item] of Object.entries(value))
            out[key] = sanitiseToolOutput(item);
        return out;
    }
    return value;
}
function formatMinor(amount, locale, currency) {
    try {
        return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount / 100);
    }
    catch {
        return `${currency} ${(amount / 100).toFixed(2)}`;
    }
}
const objectSchema = (properties, required = []) => ({
    type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false,
});
exports.ASSISTANT_TOOLS = [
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
let AssistantTools = class AssistantTools {
    settings;
    menu;
    orders;
    prisma;
    events;
    constructor(settings, menu, orders, prisma, events) {
        this.settings = settings;
        this.menu = menu;
        this.orders = orders;
        this.prisma = prisma;
        this.events = events;
    }
    async execute(name, rawInput, conversationId) {
        switch (name) {
            case 'search_menu': return sanitiseToolOutput(await this.searchMenu(menuArgs.parse(rawInput)));
            case 'get_store_info':
                emptyArgs.parse(rawInput);
                return sanitiseToolOutput(await this.getStoreInfo());
            case 'estimate_delivery_fee': return sanitiseToolOutput(await this.estimateFee(feeArgs.parse(rawInput)));
            case 'track_order': return sanitiseToolOutput(await this.trackOrder(trackArgs.parse(rawInput), conversationId));
            case 'request_human': return sanitiseToolOutput(await this.requestHuman(handoffArgs.parse(rawInput), conversationId));
            default: throw new common_1.BadRequestException('Unknown assistant tool');
        }
    }
    async searchMenu(args) {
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
    async getStoreInfo() {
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
    async estimateFee(args) {
        const s = await this.settings.getAll();
        if (!s.delivery.deliveryEnabled)
            return { available: false, message: 'Delivery is not available right now.' };
        if (s.delivery.zones.length && !args.zone) {
            return {
                needsZone: true, minimumOrderMinor: s.delivery.minOrderMinor,
                minimumOrderFormatted: formatMinor(s.delivery.minOrderMinor, s.store.locale, s.store.currency),
                zones: s.delivery.zones.map((zone) => ({ ...zone, feeFormatted: formatMinor(zone.feeMinor, s.store.locale, s.store.currency) })),
            };
        }
        try {
            const feeMinor = (0, pricing_1.estimateDeliveryFeeMinor)(args.subtotalMinor, args.zone, s.delivery);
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
        }
        catch {
            return {
                needsZone: true, minimumOrderMinor: s.delivery.minOrderMinor,
                minimumOrderFormatted: formatMinor(s.delivery.minOrderMinor, s.store.locale, s.store.currency),
                zones: s.delivery.zones.map((zone) => ({ ...zone, feeFormatted: formatMinor(zone.feeMinor, s.store.locale, s.store.currency) })),
            };
        }
    }
    async trackOrder(args, conversationId) {
        const allowed = await this.prisma.conversation.updateMany({
            where: { id: conversationId, trackAttempts: { lt: 5 } },
            data: { trackAttempts: { increment: 1 } },
        });
        if (!allowed.count)
            return { found: false, message: NO_ORDER };
        const code = (0, util_1.normalizeCode)(args.code);
        const phone = (0, util_1.normalizePhone)(args.phone);
        if (!code || !phone)
            return { found: false, message: NO_ORDER };
        try {
            const order = await this.orders.track(code, phone);
            await this.prisma.conversation.update({ where: { id: conversationId }, data: { orderCode: order.code } });
            return { found: true, order };
        }
        catch {
            return { found: false, message: NO_ORDER };
        }
    }
    async requestHuman(args, conversationId) {
        const changed = await this.prisma.conversation.updateMany({
            where: { id: conversationId, status: 'AI' },
            data: { status: 'NEEDS_HUMAN', handoffReason: args.reason },
        });
        if (changed.count) {
            this.events.emitAdmin('assistant:handoff', { conversationId, reason: args.reason, at: new Date().toISOString() });
        }
        return { queued: changed.count > 0, message: 'A staff member has been asked to help.' };
    }
};
exports.AssistantTools = AssistantTools;
exports.AssistantTools = AssistantTools = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [settings_service_1.SettingsService,
        menu_service_1.MenuService,
        orders_service_1.OrdersService,
        prisma_service_1.PrismaService,
        events_gateway_1.EventsGateway])
], AssistantTools);
//# sourceMappingURL=tools.js.map