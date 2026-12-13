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
exports.AdminOrdersController = exports.OrdersController = void 0;
const common_1 = require("@nestjs/common");
const platform_express_1 = require("@nestjs/platform-express");
const swagger_1 = require("@nestjs/swagger");
const throttler_1 = require("@nestjs/throttler");
const client_1 = require("@prisma/client");
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const auth_1 = require("../common/auth");
const config_1 = require("../config");
const orders_dto_1 = require("./orders.dto");
const orders_service_1 = require("./orders.service");
const upload = () => (0, platform_express_1.FileInterceptor)('proof', { limits: { fileSize: config_1.MAX_PROOF_BYTES, files: 1, fields: 4 } });
class StatusDto {
    status;
    reason;
}
__decorate([
    (0, class_validator_1.IsIn)(['PREPARING', 'READY', 'COMPLETED', 'CANCELLED']),
    __metadata("design:type", String)
], StatusDto.prototype, "status", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(300),
    __metadata("design:type", String)
], StatusDto.prototype, "reason", void 0);
class ReasonDto {
    reason;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(300),
    __metadata("design:type", String)
], ReasonDto.prototype, "reason", void 0);
class NotesDto {
    internalNotes;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(1000),
    __metadata("design:type", String)
], NotesDto.prototype, "internalNotes", void 0);
class CancellationRequestDto {
    phone;
    reason;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(30),
    __metadata("design:type", String)
], CancellationRequestDto.prototype, "phone", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(3),
    (0, class_validator_1.MaxLength)(300),
    __metadata("design:type", String)
], CancellationRequestDto.prototype, "reason", void 0);
class CancellationResolutionDto {
    approved;
    reason;
}
__decorate([
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], CancellationResolutionDto.prototype, "approved", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(300),
    __metadata("design:type", String)
], CancellationResolutionDto.prototype, "reason", void 0);
let OrdersController = class OrdersController {
    orders;
    constructor(orders) {
        this.orders = orders;
    }
    async create(payload, proof) {
        let raw;
        try {
            raw = JSON.parse(payload);
        }
        catch {
            throw new common_1.BadRequestException('Invalid order payload');
        }
        const dto = (0, class_transformer_1.plainToInstance)(orders_dto_1.CreateOrderDto, raw);
        const errors = await (0, class_validator_1.validate)(dto, { whitelist: true, forbidNonWhitelisted: true });
        if (errors.length)
            throw new common_1.BadRequestException(errors.flatMap((e) => Object.values(e.constraints || {})).slice(0, 3).join('. '));
        return this.orders.create(dto, proof);
    }
    track(code, phone) { return this.orders.track(code, phone); }
    reupload(code, phone, proof) {
        return this.orders.reuploadProof(code, phone, proof);
    }
    requestCancellation(code, dto) {
        return this.orders.requestCancellation(code, dto.phone, dto.reason);
    }
};
exports.OrdersController = OrdersController;
__decorate([
    (0, common_1.Post)(),
    (0, swagger_1.ApiConsumes)('multipart/form-data'),
    (0, throttler_1.Throttle)({ default: { limit: 6, ttl: 60_000 } }),
    (0, common_1.UseInterceptors)(upload()),
    __param(0, (0, common_1.Body)('payload')),
    __param(1, (0, common_1.UploadedFile)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], OrdersController.prototype, "create", null);
__decorate([
    (0, common_1.Get)('track'),
    (0, throttler_1.Throttle)({ default: { limit: 12, ttl: 60_000 } }),
    __param(0, (0, common_1.Query)('code')),
    __param(1, (0, common_1.Query)('phone')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], OrdersController.prototype, "track", null);
__decorate([
    (0, common_1.Post)(':code/proof'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiConsumes)('multipart/form-data'),
    (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 60_000 } }),
    (0, common_1.UseInterceptors)(upload()),
    __param(0, (0, common_1.Param)('code')),
    __param(1, (0, common_1.Body)('phone')),
    __param(2, (0, common_1.UploadedFile)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", void 0)
], OrdersController.prototype, "reupload", null);
__decorate([
    (0, common_1.Post)(':code/cancellation-request'),
    (0, common_1.HttpCode)(200),
    (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 60_000 } }),
    __param(0, (0, common_1.Param)('code')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, CancellationRequestDto]),
    __metadata("design:returntype", void 0)
], OrdersController.prototype, "requestCancellation", null);
exports.OrdersController = OrdersController = __decorate([
    (0, swagger_1.ApiTags)('orders'),
    (0, common_1.Controller)('orders'),
    __metadata("design:paramtypes", [orders_service_1.OrdersService])
], OrdersController);
let AdminOrdersController = class AdminOrdersController {
    orders;
    constructor(orders) {
        this.orders = orders;
    }
    list(q) { return this.orders.list(q); }
    detail(id) { return this.orders.detail(id); }
    approve(id, u) { return this.orders.approvePayment(id, u); }
    reject(id, dto, u) { return this.orders.rejectPayment(id, dto.reason, u); }
    resolveCancellation(id, dto, u) {
        return this.orders.resolveCancellation(id, dto.approved, dto.reason, u);
    }
    status(id, dto, u) { return this.orders.changeStatus(id, dto.status, dto.reason, u); }
    notes(id, dto, u) { return this.orders.setNotes(id, dto.internalNotes, u); }
};
exports.AdminOrdersController = AdminOrdersController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminOrdersController.prototype, "list", null);
__decorate([
    (0, common_1.Get)(':id'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], AdminOrdersController.prototype, "detail", null);
__decorate([
    (0, common_1.Post)(':id/payment/approve'),
    (0, common_1.HttpCode)(200),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], AdminOrdersController.prototype, "approve", null);
__decorate([
    (0, common_1.Post)(':id/payment/reject'),
    (0, common_1.HttpCode)(200),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, ReasonDto, Object]),
    __metadata("design:returntype", void 0)
], AdminOrdersController.prototype, "reject", null);
__decorate([
    (0, common_1.Post)(':id/cancellation/resolve'),
    (0, common_1.HttpCode)(200),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, CancellationResolutionDto, Object]),
    __metadata("design:returntype", void 0)
], AdminOrdersController.prototype, "resolveCancellation", null);
__decorate([
    (0, common_1.Patch)(':id/status'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, StatusDto, Object]),
    __metadata("design:returntype", void 0)
], AdminOrdersController.prototype, "status", null);
__decorate([
    (0, common_1.Patch)(':id/notes'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, NotesDto, Object]),
    __metadata("design:returntype", void 0)
], AdminOrdersController.prototype, "notes", null);
exports.AdminOrdersController = AdminOrdersController = __decorate([
    (0, swagger_1.ApiTags)('admin/orders'),
    (0, auth_1.AdminArea)(),
    (0, common_1.Controller)('admin/orders'),
    __metadata("design:paramtypes", [orders_service_1.OrdersService])
], AdminOrdersController);
//# sourceMappingURL=orders.controller.js.map