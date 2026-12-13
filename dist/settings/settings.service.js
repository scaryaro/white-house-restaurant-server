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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SettingsModule = exports.AdminSettingsController = exports.PublicSettingsController = exports.SettingsService = exports.DEFAULTS = exports.schemas = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const client_1 = require("@prisma/client");
const zod_1 = require("zod");
const auth_1 = require("../common/auth");
const hours_1 = require("../common/hours");
const audit_service_1 = require("../audit/audit.service");
const prisma_service_1 = require("../prisma/prisma.service");
const config_1 = require("../config");
const hhmm = zod_1.z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const day = zod_1.z.object({ closed: zod_1.z.boolean(), open: hhmm, close: hhmm });
exports.schemas = {
    bank: zod_1.z.object({
        bankName: zod_1.z.string().trim().min(2).max(80),
        accountNumber: zod_1.z.string().trim().min(6).max(30),
        accountName: zod_1.z.string().trim().min(2).max(100),
        note: zod_1.z.string().max(300).default(''),
    }),
    store: zod_1.z.object({
        isOpen: zod_1.z.boolean(),
        currency: zod_1.z.string().length(3),
        locale: zod_1.z.string().min(2).max(20),
        timezone: zod_1.z.string().min(3).max(60),
        announcement: zod_1.z.object({ enabled: zod_1.z.boolean(), text: zod_1.z.string().max(240) }),
        phone: zod_1.z.string().max(30).default(''),
        whatsapp: zod_1.z.string().max(30).default(''),
        email: zod_1.z.string().max(120).default(''),
        address: zod_1.z.string().max(240).default(''),
        prepMinutes: zod_1.z.number().int().min(5).max(240).default(35),
    }),
    delivery: zod_1.z.object({
        deliveryEnabled: zod_1.z.boolean(),
        pickupEnabled: zod_1.z.boolean(),
        baseFeeMinor: zod_1.z.number().int().min(0),
        freeAboveMinor: zod_1.z.number().int().min(0).nullable(),
        minOrderMinor: zod_1.z.number().int().min(0),
        zones: zod_1.z.array(zod_1.z.object({ name: zod_1.z.string().trim().min(1).max(60), feeMinor: zod_1.z.number().int().min(0) })).max(40),
    }),
    hours: zod_1.z.object({ sun: day, mon: day, tue: day, wed: day, thu: day, fri: day, sat: day }),
    brand: zod_1.z.object({
        tagline: zod_1.z.string().max(160).default(''),
        logoImage: zod_1.z.string().max(500).default(''),
        heroImage: zod_1.z.string().max(500).default(''),
        aboutImage: zod_1.z.string().max(500).default(''),
    }),
    assistant: zod_1.z.object({
        enabled: zod_1.z.boolean(),
        name: zod_1.z.string().trim().min(1).max(80),
        tone: zod_1.z.string().trim().min(1).max(500),
        afterHoursMessage: zod_1.z.string().trim().max(240),
    }),
};
const open = { closed: false, open: '10:00', close: '22:00' };
exports.DEFAULTS = {
    bank: { bankName: 'Set your bank in Admin > Settings', accountNumber: '0000000000', accountName: 'White House', note: 'Use your name or phone number as the transfer narration.' },
    store: {
        isOpen: true, currency: 'NGN', locale: 'en-NG', timezone: 'Africa/Lagos',
        announcement: { enabled: false, text: '' }, phone: '', whatsapp: '', email: '', address: '', prepMinutes: 35,
    },
    delivery: { deliveryEnabled: true, pickupEnabled: true, baseFeeMinor: 150000, freeAboveMinor: null, minOrderMinor: 0, zones: [] },
    hours: { sun: open, mon: open, tue: open, wed: open, thu: open, fri: open, sat: open },
    brand: { tagline: 'A table, a house, a welcome.', logoImage: '', heroImage: '', aboutImage: '' },
    assistant: {
        enabled: true,
        name: 'White House Assistant',
        tone: 'Warm, helpful, concise, and respectful.',
        afterHoursMessage: 'We are currently closed. Our team will be happy to help during opening hours.',
    },
};
let SettingsService = class SettingsService {
    prisma;
    audit;
    constructor(prisma, audit) {
        this.prisma = prisma;
        this.audit = audit;
    }
    async getAll() {
        const rows = await this.prisma.setting.findMany();
        const out = {};
        for (const k of Object.keys(exports.schemas)) {
            const row = rows.find((r) => r.key === k);
            const merged = { ...exports.DEFAULTS[k], ...(row?.value || {}) };
            const parsed = exports.schemas[k].safeParse(merged);
            out[k] = parsed.success ? parsed.data : exports.DEFAULTS[k];
        }
        return out;
    }
    isOpenAt(s, date = new Date()) {
        return s.store.isOpen && (0, hours_1.isWithinHours)(s.hours, s.store.timezone, date);
    }
    async publicView() {
        const s = await this.getAll();
        return { ...s, isOpenNow: this.isOpenAt(s), whatsappUpdatesEnabled: !!(0, config_1.whatsappConfig)(), serverTime: new Date().toISOString() };
    }
    async update(key, value, actor) {
        const schema = exports.schemas[key];
        if (!schema)
            throw new common_1.BadRequestException('Unknown setting');
        const parsed = schema.safeParse(value);
        if (!parsed.success)
            throw new common_1.BadRequestException(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
        const before = (await this.getAll())[key];
        await this.prisma.setting.upsert({ where: { key }, create: { key, value: parsed.data }, update: { value: parsed.data } });
        await this.audit.log(actor.id, `settings.${key}.update`, 'Setting', key, { before, after: parsed.data });
        return parsed.data;
    }
};
exports.SettingsService = SettingsService;
exports.SettingsService = SettingsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService, audit_service_1.AuditService])
], SettingsService);
let PublicSettingsController = class PublicSettingsController {
    settings;
    constructor(settings) {
        this.settings = settings;
    }
    get() { return this.settings.publicView(); }
};
exports.PublicSettingsController = PublicSettingsController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], PublicSettingsController.prototype, "get", null);
exports.PublicSettingsController = PublicSettingsController = __decorate([
    (0, swagger_1.ApiTags)('settings'),
    (0, common_1.Controller)('settings'),
    __metadata("design:paramtypes", [SettingsService])
], PublicSettingsController);
let AdminSettingsController = class AdminSettingsController {
    settings;
    constructor(settings) {
        this.settings = settings;
    }
    all() { return this.settings.getAll(); }
    put(key, body, user) {
        return this.settings.update(key, body, user);
    }
};
exports.AdminSettingsController = AdminSettingsController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AdminSettingsController.prototype, "all", null);
__decorate([
    (0, common_1.Put)(':key'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Param)('key')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", void 0)
], AdminSettingsController.prototype, "put", null);
exports.AdminSettingsController = AdminSettingsController = __decorate([
    (0, swagger_1.ApiTags)('admin/settings'),
    (0, auth_1.AdminArea)(),
    (0, common_1.Controller)('admin/settings'),
    __metadata("design:paramtypes", [SettingsService])
], AdminSettingsController);
let SettingsModule = class SettingsModule {
};
exports.SettingsModule = SettingsModule;
exports.SettingsModule = SettingsModule = __decorate([
    (0, common_1.Module)({
        imports: [audit_service_1.AuditModule],
        providers: [SettingsService],
        controllers: [PublicSettingsController, AdminSettingsController],
        exports: [SettingsService],
    })
], SettingsModule);
//# sourceMappingURL=settings.service.js.map