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
exports.AuditModule = exports.AuditController = exports.AuditService = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const client_1 = require("@prisma/client");
const auth_1 = require("../common/auth");
const prisma_service_1 = require("../prisma/prisma.service");
let AuditService = class AuditService {
    prisma;
    constructor(prisma) {
        this.prisma = prisma;
    }
    log(actorId, action, entity, entityId, diff) {
        return this.prisma.auditLog
            .create({ data: { actorId, action, entity, entityId: entityId ?? null, diff } })
            .catch(() => undefined);
    }
};
exports.AuditService = AuditService;
exports.AuditService = AuditService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], AuditService);
let AuditController = class AuditController {
    prisma;
    constructor(prisma) {
        this.prisma = prisma;
    }
    async list(page = '1', entity) {
        const take = 50;
        const skip = (Math.max(1, Number(page) || 1) - 1) * take;
        const where = entity ? { entity } : {};
        const [rows, total] = await Promise.all([
            this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip, include: { actor: { select: { name: true, role: true } } } }),
            this.prisma.auditLog.count({ where }),
        ]);
        return { rows, total, page: Number(page) || 1, pageSize: take };
    }
};
exports.AuditController = AuditController;
__decorate([
    (0, common_1.Get)(),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Query)('page')),
    __param(1, (0, common_1.Query)('entity')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], AuditController.prototype, "list", null);
exports.AuditController = AuditController = __decorate([
    (0, swagger_1.ApiTags)('admin/audit'),
    (0, auth_1.AdminArea)(),
    (0, common_1.Controller)('admin/audit'),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], AuditController);
let AuditModule = class AuditModule {
};
exports.AuditModule = AuditModule;
exports.AuditModule = AuditModule = __decorate([
    (0, common_1.Module)({ providers: [AuditService], controllers: [AuditController], exports: [AuditService] })
], AuditModule);
//# sourceMappingURL=audit.service.js.map