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
exports.EventsGateway = void 0;
const common_1 = require("@nestjs/common");
const jwt_1 = require("@nestjs/jwt");
const websockets_1 = require("@nestjs/websockets");
const socket_io_1 = require("socket.io");
const config_1 = require("../config");
const util_1 = require("../common/util");
const prisma_service_1 = require("../prisma/prisma.service");
let EventsGateway = class EventsGateway {
    jwt;
    prisma;
    server;
    constructor(jwt, prisma) {
        this.jwt = jwt;
        this.prisma = prisma;
    }
    async handleConnection(client) {
        const token = client.handshake.auth?.token;
        if (!token)
            return;
        try {
            const p = await this.jwt.verifyAsync(token, { secret: (0, config_1.secret)('JWT_SOCKET_SECRET') });
            if (p.typ !== 'socket')
                throw new Error('bad token');
            client.join('admins');
        }
        catch {
            client.disconnect(true);
        }
    }
    async onTrack(body, client) {
        const d = client.data;
        const now = Date.now();
        if (!d.windowStart || now - d.windowStart > 60_000) {
            d.windowStart = now;
            d.tries = 0;
        }
        if ((d.tries = (d.tries || 0) + 1) > 10)
            return { ok: false };
        const code = (0, util_1.normalizeCode)(body?.code || '');
        const phone = (0, util_1.normalizePhone)(body?.phone || '');
        if (!code || !phone)
            return { ok: false };
        const order = await this.prisma.order.findFirst({ where: { code, phone }, select: { code: true } });
        if (!order)
            return { ok: false };
        client.join(`order:${order.code}`);
        return { ok: true };
    }
    emitAdmin(event, payload) { this.server?.to('admins').emit(event, payload); }
    emitOrder(code, payload) { this.server?.to(`order:${code}`).emit('order:update', payload); }
};
exports.EventsGateway = EventsGateway;
__decorate([
    (0, websockets_1.WebSocketServer)(),
    __metadata("design:type", socket_io_1.Server)
], EventsGateway.prototype, "server", void 0);
__decorate([
    (0, websockets_1.SubscribeMessage)('track'),
    __param(0, (0, websockets_1.MessageBody)()),
    __param(1, (0, websockets_1.ConnectedSocket)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, socket_io_1.Socket]),
    __metadata("design:returntype", Promise)
], EventsGateway.prototype, "onTrack", null);
exports.EventsGateway = EventsGateway = __decorate([
    (0, common_1.Injectable)(),
    (0, websockets_1.WebSocketGateway)({
        cors: { origin: (origin, cb) => cb(null, !origin || (0, config_1.allowedOrigins)().includes(origin)), credentials: true },
    }),
    __metadata("design:paramtypes", [jwt_1.JwtService, prisma_service_1.PrismaService])
], EventsGateway);
//# sourceMappingURL=events.gateway.js.map