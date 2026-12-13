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
exports.AnalyticsModule = exports.AnalyticsController = exports.AnalyticsService = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const client_1 = require("@prisma/client");
const auth_1 = require("../common/auth");
const hours_1 = require("../common/hours");
const util_1 = require("../common/util");
const prisma_service_1 = require("../prisma/prisma.service");
const settings_service_1 = require("../settings/settings.service");
const REVENUE = ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED'];
const pct = (cur, prev) => (prev === 0 ? (cur > 0 ? 100 : 0) : Math.round(((cur - prev) / prev) * 100));
const csvCell = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s))
        s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
let AnalyticsService = class AnalyticsService {
    prisma;
    settings;
    constructor(prisma, settings) {
        this.prisma = prisma;
        this.settings = settings;
    }
    async overview(daysRaw) {
        const days = [7, 30, 90].includes(daysRaw) ? daysRaw : 7;
        const { store } = await this.settings.getAll();
        const tz = store.timezone;
        const now = new Date();
        const since = new Date(now.getTime() - (days + 1) * 86400000);
        const orders = await this.prisma.order.findMany({
            where: { createdAt: { gte: since } },
            select: { id: true, status: true, totalMinor: true, createdAt: true, confirmedAt: true, readyAt: true, items: { select: { itemName: true, quantity: true, lineTotalMinor: true } } },
        });
        const today = (0, util_1.dayKey)(now, tz);
        const yesterday = (0, util_1.dayKey)(new Date(now.getTime() - 86400000), tz);
        const series = new Map();
        for (let i = days - 1; i >= 0; i--) {
            const k = (0, util_1.dayKey)(new Date(now.getTime() - i * 86400000), tz);
            series.set(k, { date: k, orders: 0, revenueMinor: 0 });
        }
        const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
        const top = new Map();
        const prep = [];
        let ordersToday = 0, ordersYesterday = 0, revToday = 0, revYesterday = 0;
        for (const o of orders) {
            const k = (0, util_1.dayKey)(o.createdAt, tz);
            const paid = REVENUE.includes(o.status);
            const counted = o.status !== 'CANCELLED' && o.status !== 'PAYMENT_REJECTED';
            if (k === today && counted) {
                ordersToday++;
                if (paid)
                    revToday += o.totalMinor;
            }
            if (k === yesterday && counted) {
                ordersYesterday++;
                if (paid)
                    revYesterday += o.totalMinor;
            }
            const bucket = series.get(k);
            if (bucket && counted) {
                bucket.orders++;
                if (paid)
                    bucket.revenueMinor += o.totalMinor;
                const p = (0, hours_1.localParts)(o.createdAt, tz);
                heat[hours_1.DAYS.indexOf(p.day)][Math.floor(p.minutes / 60)]++;
            }
            if (bucket && paid)
                for (const it of o.items) {
                    const t = top.get(it.itemName) ?? { name: it.itemName, quantity: 0, revenueMinor: 0 };
                    t.quantity += it.quantity;
                    t.revenueMinor += it.lineTotalMinor;
                    top.set(it.itemName, t);
                }
            if (o.confirmedAt && o.readyAt && bucket)
                prep.push((o.readyAt.getTime() - o.confirmedAt.getTime()) / 60000);
        }
        const pending = await this.prisma.order.count({ where: { status: { in: ['AWAITING_VERIFICATION', 'CANCELLATION_REQUESTED'] } } });
        return {
            currency: store.currency, locale: store.locale, days,
            kpis: {
                ordersToday, ordersTodayChange: pct(ordersToday, ordersYesterday),
                revenueTodayMinor: revToday, revenueTodayChange: pct(revToday, revYesterday),
                pendingVerifications: pending,
                avgPrepMinutes: prep.length ? Math.round(prep.reduce((a, b) => a + b, 0) / prep.length) : null,
            },
            series: Array.from(series.values()),
            topItems: Array.from(top.values()).sort((a, b) => b.quantity - a.quantity).slice(0, 8),
            heatmap: { days: hours_1.DAYS, grid: heat },
        };
    }
    async customers(q) {
        const groups = await this.prisma.order.groupBy({
            by: ['phone'], _count: { _all: true }, _sum: { totalMinor: true }, _max: { createdAt: true },
            where: q ? { OR: [{ phone: { contains: q.replace(/[^\d+]/g, '') || '__none__' } }, { customerName: { contains: q, mode: 'insensitive' } }] } : undefined,
            orderBy: { _max: { createdAt: 'desc' } }, take: 300,
        });
        const names = await this.prisma.order.findMany({
            where: { phone: { in: groups.map((g) => g.phone) } }, distinct: ['phone'], orderBy: { createdAt: 'desc' }, select: { phone: true, customerName: true },
        });
        const nameBy = new Map(names.map((n) => [n.phone, n.customerName]));
        return groups.map((g) => ({
            phone: g.phone, name: nameBy.get(g.phone) ?? '', orders: g._count._all, totalMinor: g._sum.totalMinor ?? 0, lastOrderAt: g._max.createdAt,
        }));
    }
    async ordersCsv(from, to) {
        const where = { createdAt: { gte: from ? new Date(from) : undefined, lte: to ? new Date(`${to}T23:59:59.999Z`) : undefined } };
        const rows = await this.prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, take: 20000, include: { items: true } });
        const head = ['Code', 'Created', 'Status', 'Customer', 'Phone', 'Fulfillment', 'Zone', 'Items', 'Subtotal', 'Delivery fee', 'Total'];
        const lines = rows.map((o) => [
            o.code, o.createdAt.toISOString(), o.status, o.customerName, o.phone, o.fulfillment, o.deliveryZone ?? '',
            o.items.map((i) => `${i.quantity}x ${i.itemName}`).join('; '), o.subtotalMinor / 100, o.deliveryFeeMinor / 100, o.totalMinor / 100,
        ].map(csvCell).join(','));
        return [head.join(','), ...lines].join('\n');
    }
};
exports.AnalyticsService = AnalyticsService;
exports.AnalyticsService = AnalyticsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService, settings_service_1.SettingsService])
], AnalyticsService);
let AnalyticsController = class AnalyticsController {
    a;
    constructor(a) {
        this.a = a;
    }
    overview(days = '7') { return this.a.overview(Number(days)); }
    customers(q) { return this.a.customers(q); }
    async csv(from, to, res) {
        res.setHeader('Content-Disposition', 'attachment; filename="white-house-orders.csv"');
        res.send(await this.a.ordersCsv(from, to));
    }
};
exports.AnalyticsController = AnalyticsController;
__decorate([
    (0, common_1.Get)('analytics/overview'),
    __param(0, (0, common_1.Query)('days')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AnalyticsController.prototype, "overview", null);
__decorate([
    (0, common_1.Get)('customers'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Query)('q')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], AnalyticsController.prototype, "customers", null);
__decorate([
    (0, common_1.Get)('reports/orders.csv'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    (0, common_1.Header)('Content-Type', 'text/csv; charset=utf-8'),
    __param(0, (0, common_1.Query)('from')),
    __param(1, (0, common_1.Query)('to')),
    __param(2, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], AnalyticsController.prototype, "csv", null);
exports.AnalyticsController = AnalyticsController = __decorate([
    (0, swagger_1.ApiTags)('admin/analytics'),
    (0, auth_1.AdminArea)(),
    (0, common_1.Controller)('admin'),
    __metadata("design:paramtypes", [AnalyticsService])
], AnalyticsController);
let AnalyticsModule = class AnalyticsModule {
};
exports.AnalyticsModule = AnalyticsModule;
exports.AnalyticsModule = AnalyticsModule = __decorate([
    (0, common_1.Module)({ imports: [settings_service_1.SettingsModule], providers: [AnalyticsService], controllers: [AnalyticsController] })
], AnalyticsModule);
//# sourceMappingURL=analytics.service.js.map