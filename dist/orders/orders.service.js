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
exports.OrdersService = void 0;
const common_1 = require("@nestjs/common");
const client_1 = require("@prisma/client");
const crypto_1 = require("crypto");
const audit_service_1 = require("../audit/audit.service");
const util_1 = require("../common/util");
const config_1 = require("../config");
const prisma_service_1 = require("../prisma/prisma.service");
const settings_service_1 = require("../settings/settings.service");
const storage_service_1 = require("../storage/storage.service");
const events_gateway_1 = require("./events.gateway");
const pricing_1 = require("./pricing");
const proof_1 = require("./proof");
const whatsapp_notifications_service_1 = require("./whatsapp-notifications.service");
const NEXT = {
    AWAITING_VERIFICATION: ['CANCELLED'],
    CANCELLATION_REQUESTED: [],
    PAYMENT_REJECTED: ['CANCELLED'],
    CONFIRMED: ['PREPARING', 'CANCELLED'],
    PREPARING: ['READY', 'CANCELLED'],
    READY: ['COMPLETED', 'CANCELLED'],
    COMPLETED: [],
    CANCELLED: [],
};
const PAY_ROLES = [client_1.Role.OWNER, client_1.Role.MANAGER];
const adminSummaryInclude = {
    items: { select: { quantity: true } },
    proofs: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, sha256: true } },
};
let OrdersService = class OrdersService {
    prisma;
    settings;
    storage;
    audit;
    gateway;
    whatsapp;
    constructor(prisma, settings, storage, audit, gateway, whatsapp) {
        this.prisma = prisma;
        this.settings = settings;
        this.storage = storage;
        this.audit = audit;
        this.gateway = gateway;
        this.whatsapp = whatsapp;
    }
    async create(dto, file) {
        if (dto.website && dto.website.trim())
            return { code: (0, util_1.genOrderCode)(), totalMinor: dto.expectedTotalMinor, status: 'AWAITING_VERIFICATION' };
        if (!file?.buffer?.length)
            throw new common_1.BadRequestException('Upload your proof of transfer to place the order');
        if (file.size > config_1.MAX_PROOF_BYTES)
            throw new common_1.PayloadTooLargeException('Proof must be 5 MB or smaller');
        const phone = (0, util_1.normalizePhone)(dto.phone);
        if (!phone)
            throw new common_1.BadRequestException('Enter a valid phone number');
        const s = await this.settings.getAll();
        const scheduled = dto.scheduledFor ? new Date(dto.scheduledFor) : null;
        if (scheduled) {
            if (scheduled.getTime() < Date.now() + 20 * 60000)
                throw new common_1.BadRequestException('Scheduled time must be at least 20 minutes from now');
            if (scheduled.getTime() > Date.now() + 7 * 86400000)
                throw new common_1.BadRequestException('Scheduled time is too far ahead');
            if (!this.settings.isOpenAt(s, scheduled))
                throw new common_1.BadRequestException('We are closed at your chosen time');
        }
        if (dto.fulfillment === 'DELIVERY' && !dto.address?.trim())
            throw new common_1.BadRequestException('Delivery address is required');
        const ids = Array.from(new Set(dto.lines.map((l) => l.itemId)));
        const items = await this.prisma.menuItem.findMany({
            where: { id: { in: ids } }, include: { category: true, optionGroups: { include: { choices: true } } },
        });
        const priced = (0, pricing_1.priceOrder)(dto, items, s.delivery);
        if (priced.totalMinor !== dto.expectedTotalMinor) {
            throw new common_1.ConflictException({ statusCode: 409, code: 'PRICE_CHANGED', message: 'Prices changed since you added these items. Review your total.', totalMinor: priced.totalMinor });
        }
        const original = (0, util_1.sha256)(file.buffer);
        const { data, mime } = await (0, proof_1.sanitiseProof)(file.buffer);
        const fileKey = `proofs/${new Date().toISOString().slice(0, 7)}/${(0, crypto_1.randomUUID)()}.${storage_service_1.MIME_EXT[mime]}`;
        await this.storage.driver.putPrivate(fileKey, data, mime);
        for (let attempt = 0; attempt < 6; attempt++) {
            const code = (0, util_1.genOrderCode)();
            try {
                const order = await this.prisma.order.create({
                    data: {
                        code, customerName: dto.customerName.trim(), phone, fulfillment: dto.fulfillment,
                        address: dto.fulfillment === 'DELIVERY' ? dto.address?.trim() : null, landmark: dto.landmark?.trim() || null,
                        deliveryZone: dto.fulfillment === 'DELIVERY' ? dto.deliveryZone || null : null, notes: dto.notes?.trim() || null,
                        scheduledFor: scheduled, subtotalMinor: priced.subtotalMinor, deliveryFeeMinor: priced.deliveryFeeMinor, totalMinor: priced.totalMinor,
                        whatsappUpdates: dto.whatsappUpdates ?? false,
                        items: { create: priced.lines.map((l) => ({
                                menuItemId: l.menuItemId, itemName: l.itemName, unitPriceMinor: l.unitPriceMinor, quantity: l.quantity,
                                selectedOptions: l.selectedOptions, note: l.note, lineTotalMinor: l.lineTotalMinor,
                            })) },
                        proofs: { create: { fileKey, mimeType: mime, size: data.length, sha256: original } },
                        events: { create: [{ type: 'CREATED', meta: { status: 'AWAITING_VERIFICATION' } }, { type: 'PROOF_UPLOADED', meta: { size: data.length } }] },
                    },
                    include: adminSummaryInclude,
                });
                this.gateway.emitAdmin('order:new', await this.summary(order));
                void this.whatsapp.sendOrderUpdate(order.phone, order.customerName, order.code, order.status, order.whatsappUpdates);
                return { code: order.code, totalMinor: order.totalMinor, status: order.status };
            }
            catch (e) {
                if (e instanceof client_1.Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
                    continue;
                await this.storage.driver.deletePrivate(fileKey).catch(() => undefined);
                throw e;
            }
        }
        await this.storage.driver.deletePrivate(fileKey).catch(() => undefined);
        throw new common_1.ConflictException('Could not generate an order code. Please try again.');
    }
    async findForCustomer(codeRaw, phoneRaw) {
        const code = (0, util_1.normalizeCode)(codeRaw);
        const phone = (0, util_1.normalizePhone)(phoneRaw);
        const order = phone && code
            ? await this.prisma.order.findFirst({ where: { code, phone }, include: { items: true, events: { orderBy: { createdAt: 'asc' } } } })
            : null;
        if (!order)
            throw new common_1.NotFoundException('We could not find that order. Check the code and phone number.');
        return order;
    }
    publicView(o) {
        const timeline = o.events
            .filter((e) => e.meta?.status)
            .map((e) => ({ status: e.meta.status, at: e.createdAt }));
        const request = o.events.filter((e) => e.type === 'CANCELLATION_REQUESTED').pop();
        const resolution = request
            ? o.events.filter((e) => e.type === 'CANCELLATION_RESOLVED' && e.createdAt > request.createdAt).pop()
            : undefined;
        const requestMeta = request?.meta;
        const resolutionMeta = resolution?.meta;
        return {
            code: o.code, status: o.status, fulfillment: o.fulfillment, customerName: o.customerName, createdAt: o.createdAt,
            scheduledFor: o.scheduledFor, rejectionReason: o.status === 'PAYMENT_REJECTED' ? o.rejectionReason : null,
            cancellationRequest: request ? {
                state: resolution ? (resolutionMeta?.approved ? 'APPROVED' : 'DECLINED') : 'PENDING',
                reason: requestMeta?.reason ?? null,
                responseReason: resolutionMeta?.approved ? null : resolutionMeta?.reason ?? null,
            } : null,
            subtotalMinor: o.subtotalMinor, deliveryFeeMinor: o.deliveryFeeMinor, totalMinor: o.totalMinor,
            items: o.items.map((i) => ({ name: i.itemName, quantity: i.quantity, lineTotalMinor: i.lineTotalMinor, options: i.selectedOptions.map((x) => x.name) })),
            timeline,
        };
    }
    async track(code, phone) { return this.publicView(await this.findForCustomer(code, phone)); }
    async reuploadProof(code, phone, file) {
        if (!file?.buffer?.length)
            throw new common_1.BadRequestException('Choose a file to upload');
        if (file.size > config_1.MAX_PROOF_BYTES)
            throw new common_1.PayloadTooLargeException('Proof must be 5 MB or smaller');
        const order = await this.findForCustomer(code, phone);
        if (order.status !== 'PAYMENT_REJECTED')
            throw new common_1.BadRequestException('This order is not waiting for a new proof');
        const original = (0, util_1.sha256)(file.buffer);
        const { data, mime } = await (0, proof_1.sanitiseProof)(file.buffer);
        const fileKey = `proofs/${new Date().toISOString().slice(0, 7)}/${(0, crypto_1.randomUUID)()}.${storage_service_1.MIME_EXT[mime]}`;
        await this.storage.driver.putPrivate(fileKey, data, mime);
        await this.prisma.$transaction([
            this.prisma.paymentProof.create({ data: { orderId: order.id, fileKey, mimeType: mime, size: data.length, sha256: original } }),
            this.prisma.order.update({ where: { id: order.id }, data: { status: 'AWAITING_VERIFICATION', rejectionReason: null } }),
            this.prisma.orderEvent.create({ data: { orderId: order.id, type: 'PROOF_UPLOADED', meta: { status: 'AWAITING_VERIFICATION', reupload: true } } }),
        ]);
        await this.broadcast(order.id);
        return this.track(code, phone);
    }
    async requestCancellation(code, phone, reason) {
        const order = await this.findForCustomer(code, phone);
        if (order.status !== 'AWAITING_VERIFICATION') {
            throw new common_1.BadRequestException('Cancellation requests are only available before payment is approved');
        }
        const why = (reason || '').trim();
        if (why.length < 3)
            throw new common_1.BadRequestException('Tell us why you are requesting cancellation');
        await this.prisma.$transaction(async (tx) => {
            const changed = await tx.order.updateMany({ where: { id: order.id, status: 'AWAITING_VERIFICATION' }, data: { status: 'CANCELLATION_REQUESTED' } });
            if (!changed.count)
                throw new common_1.ConflictException('This order was just updated. Refresh and try again.');
            await tx.orderEvent.create({ data: { orderId: order.id, type: 'CANCELLATION_REQUESTED', meta: { status: 'CANCELLATION_REQUESTED', reason: why.slice(0, 300) } } });
        });
        await this.broadcast(order.id);
        return this.track(code, phone);
    }
    async summary(o) {
        const hash = o.proofs[0]?.sha256;
        const dup = hash ? await this.prisma.paymentProof.findMany({ where: { sha256: hash, orderId: { not: o.id } }, select: { orderId: true }, distinct: ['orderId'], take: 1 }) : [];
        return {
            id: o.id, code: o.code, customerName: o.customerName, phone: o.phone, fulfillment: o.fulfillment, status: o.status,
            totalMinor: o.totalMinor, createdAt: o.createdAt, scheduledFor: o.scheduledFor, deliveryZone: o.deliveryZone,
            itemCount: o.items.reduce((s, i) => s + i.quantity, 0), proofStatus: o.proofs[0]?.status ?? null, duplicateProof: dup.length > 0,
        };
    }
    async list(q) {
        const where = {};
        if (q.status)
            where.status = { in: q.status.split(',').filter((s) => s in NEXT) };
        if (q.q?.trim()) {
            const t = q.q.trim();
            const phone = (0, util_1.normalizePhone)(t);
            where.OR = [
                { code: { contains: t.toUpperCase() } }, { customerName: { contains: t, mode: 'insensitive' } },
                { phone: { contains: phone || t.replace(/\D/g, '') || '__none__' } },
            ];
        }
        if (q.from || q.to)
            where.createdAt = { gte: q.from ? new Date(q.from) : undefined, lte: q.to ? new Date(q.to) : undefined };
        const rows = await this.prisma.order.findMany({
            where, orderBy: { createdAt: 'desc' }, take: Math.min(Number(q.take) || 200, 500), include: adminSummaryInclude,
        });
        return Promise.all(rows.map((r) => this.summary(r)));
    }
    async detail(id) {
        const o = await this.prisma.order.findUnique({
            where: { id },
            include: {
                items: true, proofs: { orderBy: { createdAt: 'desc' }, include: { reviewedBy: { select: { name: true } } } },
                events: { orderBy: { createdAt: 'asc' }, include: { actor: { select: { name: true, role: true } } } },
            },
        });
        if (!o)
            throw new common_1.NotFoundException();
        const proofs = await Promise.all(o.proofs.map(async (p) => ({
            id: p.id, status: p.status, mimeType: p.mimeType, size: p.size, createdAt: p.createdAt, reviewedAt: p.reviewedAt,
            reviewedBy: p.reviewedBy?.name ?? null, sha256: p.sha256, url: await this.storage.driver.privateUrl(p.fileKey, 300),
        })));
        const hashes = o.proofs.map((p) => p.sha256);
        const dupes = hashes.length
            ? await this.prisma.paymentProof.findMany({ where: { sha256: { in: hashes }, orderId: { not: o.id } }, select: { order: { select: { id: true, code: true } } }, take: 5 })
            : [];
        const { proofs: _p, events, ...rest } = o;
        return {
            ...rest, proofs,
            events: events.map((e) => ({ id: e.id, type: e.type, meta: e.meta, createdAt: e.createdAt, actor: e.actor?.name ?? null })),
            duplicates: Array.from(new Map(dupes.map((d) => [d.order.id, d.order])).values()),
        };
    }
    async broadcast(id) {
        const o = await this.prisma.order.findUnique({ where: { id }, include: { ...adminSummaryInclude, events: { orderBy: { createdAt: 'asc' } }, } });
        if (!o)
            return;
        this.gateway.emitAdmin('order:updated', await this.summary(o));
        const full = await this.prisma.order.findUnique({ where: { id }, include: { items: true, events: { orderBy: { createdAt: 'asc' } } } });
        if (full) {
            this.gateway.emitOrder(full.code, this.publicView(full));
            void this.whatsapp.sendOrderUpdate(full.phone, full.customerName, full.code, full.status, full.whatsappUpdates);
        }
    }
    async transition(id, from, to, actor, extra = {}, meta = {}) {
        const r = await this.prisma.order.updateMany({ where: { id, status: { in: from } }, data: { status: to, ...extra } });
        if (r.count === 0) {
            if (!(await this.prisma.order.findUnique({ where: { id }, select: { id: true } })))
                throw new common_1.NotFoundException();
            throw new common_1.ConflictException('This order was just updated by someone else. Refresh and try again.');
        }
        await this.prisma.orderEvent.create({ data: { orderId: id, type: 'STATUS', actorId: actor.id, meta: { status: to, ...meta } } });
        await this.broadcast(id);
    }
    async approvePayment(id, actor) {
        if (!PAY_ROLES.includes(actor.role))
            throw new common_1.ForbiddenException('Only managers and owners can verify payments');
        const proof = await this.prisma.paymentProof.findFirst({ where: { orderId: id }, orderBy: { createdAt: 'desc' } });
        if (!proof)
            throw new common_1.BadRequestException('No proof of transfer on this order');
        await this.transition(id, ['AWAITING_VERIFICATION'], 'CONFIRMED', actor, { confirmedAt: new Date(), rejectionReason: null });
        await this.prisma.paymentProof.update({ where: { id: proof.id }, data: { status: client_1.ProofStatus.APPROVED, reviewedById: actor.id, reviewedAt: new Date() } });
        await this.audit.log(actor.id, 'payment.approve', 'Order', id);
        return this.detail(id);
    }
    async rejectPayment(id, reason, actor) {
        if (!PAY_ROLES.includes(actor.role))
            throw new common_1.ForbiddenException('Only managers and owners can verify payments');
        const why = (reason || '').trim();
        if (why.length < 3)
            throw new common_1.BadRequestException('Give the customer a reason');
        const proof = await this.prisma.paymentProof.findFirst({ where: { orderId: id }, orderBy: { createdAt: 'desc' } });
        await this.transition(id, ['AWAITING_VERIFICATION'], 'PAYMENT_REJECTED', actor, { rejectionReason: why.slice(0, 300) }, { reason: why.slice(0, 300) });
        if (proof)
            await this.prisma.paymentProof.update({ where: { id: proof.id }, data: { status: client_1.ProofStatus.REJECTED, reviewedById: actor.id, reviewedAt: new Date() } });
        await this.audit.log(actor.id, 'payment.reject', 'Order', id, { reason: why });
        return this.detail(id);
    }
    async changeStatus(id, to, reason, actor) {
        const o = await this.prisma.order.findUnique({ where: { id }, select: { status: true } });
        if (!o)
            throw new common_1.NotFoundException();
        if (!NEXT[o.status].includes(to))
            throw new common_1.BadRequestException(`Cannot move an order from ${o.status} to ${to}`);
        if (to === 'CANCELLED' && !PAY_ROLES.includes(actor.role))
            throw new common_1.ForbiddenException('Only managers and owners can cancel orders');
        const extra = to === 'READY' ? { readyAt: new Date() } : to === 'CANCELLED' ? { rejectionReason: reason?.slice(0, 300) || null } : {};
        await this.transition(id, [o.status], to, actor, extra, reason ? { reason } : {});
        if (to === 'CANCELLED')
            await this.audit.log(actor.id, 'order.cancel', 'Order', id, { reason: reason || null });
        return this.detail(id);
    }
    async resolveCancellation(id, approved, reason, actor) {
        if (!PAY_ROLES.includes(actor.role))
            throw new common_1.ForbiddenException('Only managers and owners can review cancellation requests');
        const why = (reason || '').trim();
        if (!approved && why.length < 3)
            throw new common_1.BadRequestException('Give the customer a reason for declining');
        const to = approved ? 'CANCELLED' : 'AWAITING_VERIFICATION';
        await this.prisma.$transaction(async (tx) => {
            const changed = await tx.order.updateMany({
                where: { id, status: 'CANCELLATION_REQUESTED' },
                data: { status: to, rejectionReason: approved ? why.slice(0, 300) || null : null },
            });
            if (!changed.count) {
                if (!(await tx.order.findUnique({ where: { id }, select: { id: true } })))
                    throw new common_1.NotFoundException();
                throw new common_1.ConflictException('This cancellation request was just reviewed. Refresh and try again.');
            }
            await tx.orderEvent.create({
                data: { orderId: id, type: 'CANCELLATION_RESOLVED', actorId: actor.id, meta: { status: to, approved, reason: why.slice(0, 300) || null } },
            });
        });
        await this.audit.log(actor.id, approved ? 'order.cancellation.approve' : 'order.cancellation.decline', 'Order', id, { reason: why || null });
        await this.broadcast(id);
        return this.detail(id);
    }
    async setNotes(id, internalNotes, actor) {
        await this.prisma.order.update({ where: { id }, data: { internalNotes: internalNotes.slice(0, 1000) } }).catch(() => { throw new common_1.NotFoundException(); });
        await this.prisma.orderEvent.create({ data: { orderId: id, type: 'NOTE', actorId: actor.id } });
        return this.detail(id);
    }
};
exports.OrdersService = OrdersService;
exports.OrdersService = OrdersService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService, settings_service_1.SettingsService, storage_service_1.StorageService,
        audit_service_1.AuditService, events_gateway_1.EventsGateway,
        whatsapp_notifications_service_1.WhatsAppNotificationsService])
], OrdersService);
//# sourceMappingURL=orders.service.js.map