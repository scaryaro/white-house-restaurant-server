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
exports.StaffModule = exports.StaffController = exports.StaffService = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const client_1 = require("@prisma/client");
const class_validator_1 = require("class-validator");
const crypto_1 = require("crypto");
const audit_service_1 = require("../audit/audit.service");
const auth_service_1 = require("../auth/auth.service");
const auth_1 = require("../common/auth");
const prisma_service_1 = require("../prisma/prisma.service");
class CreateStaffDto {
    name;
    email;
    role;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(2),
    (0, class_validator_1.MaxLength)(80),
    __metadata("design:type", String)
], CreateStaffDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsEmail)(),
    (0, class_validator_1.MaxLength)(160),
    __metadata("design:type", String)
], CreateStaffDto.prototype, "email", void 0);
__decorate([
    (0, class_validator_1.IsEnum)(client_1.Role),
    __metadata("design:type", String)
], CreateStaffDto.prototype, "role", void 0);
class UpdateStaffDto {
    name;
    role;
    isActive;
}
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(2),
    (0, class_validator_1.MaxLength)(80),
    __metadata("design:type", String)
], UpdateStaffDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsEnum)(client_1.Role),
    __metadata("design:type", String)
], UpdateStaffDto.prototype, "role", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], UpdateStaffDto.prototype, "isActive", void 0);
const tempPassword = () => `${(0, crypto_1.randomBytes)(9).toString('base64url')}#${Math.floor(10 + Math.random() * 89)}`;
const select = { id: true, name: true, email: true, role: true, isActive: true, lastLoginAt: true, createdAt: true };
let StaffService = class StaffService {
    prisma;
    audit;
    constructor(prisma, audit) {
        this.prisma = prisma;
        this.audit = audit;
    }
    list() { return this.prisma.adminUser.findMany({ select, orderBy: { createdAt: 'asc' } }); }
    async create(dto, actor) {
        const email = dto.email.toLowerCase().trim();
        if (await this.prisma.adminUser.findUnique({ where: { email } }))
            throw new common_1.BadRequestException('That email already has an account');
        const password = tempPassword();
        const u = await this.prisma.adminUser.create({ data: { name: dto.name.trim(), email, role: dto.role, passwordHash: await (0, auth_service_1.hashPassword)(password) }, select });
        await this.audit.log(actor.id, 'staff.create', 'AdminUser', u.id, { email, role: dto.role });
        return { user: u, temporaryPassword: password };
    }
    async update(id, dto, actor) {
        const target = await this.prisma.adminUser.findUnique({ where: { id } });
        if (!target)
            throw new common_1.NotFoundException();
        const losingOwner = target.role === 'OWNER' && ((dto.role && dto.role !== 'OWNER') || dto.isActive === false);
        if (losingOwner) {
            if (id === actor.id)
                throw new common_1.BadRequestException('You cannot demote or deactivate yourself');
            const owners = await this.prisma.adminUser.count({ where: { role: 'OWNER', isActive: true } });
            if (owners <= 1)
                throw new common_1.BadRequestException('There must be at least one active owner');
        }
        if (id === actor.id && dto.isActive === false)
            throw new common_1.BadRequestException('You cannot deactivate yourself');
        const u = await this.prisma.adminUser.update({ where: { id }, data: dto, select });
        if (dto.isActive === false || dto.role)
            await this.prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
        await this.audit.log(actor.id, 'staff.update', 'AdminUser', id, dto);
        return u;
    }
    async resetPassword(id, actor) {
        if (!(await this.prisma.adminUser.findUnique({ where: { id } })))
            throw new common_1.NotFoundException();
        const password = tempPassword();
        await this.prisma.adminUser.update({ where: { id }, data: { passwordHash: await (0, auth_service_1.hashPassword)(password), failedAttempts: 0, lockedUntil: null } });
        await this.prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
        await this.audit.log(actor.id, 'staff.reset_password', 'AdminUser', id);
        return { temporaryPassword: password };
    }
};
exports.StaffService = StaffService;
exports.StaffService = StaffService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService, audit_service_1.AuditService])
], StaffService);
let StaffController = class StaffController {
    staff;
    constructor(staff) {
        this.staff = staff;
    }
    list() { return this.staff.list(); }
    create(dto, u) { return this.staff.create(dto, u); }
    update(id, dto, u) { return this.staff.update(id, dto, u); }
    reset(id, u) { return this.staff.resetPassword(id, u); }
};
exports.StaffController = StaffController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], StaffController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreateStaffDto, Object]),
    __metadata("design:returntype", void 0)
], StaffController.prototype, "create", null);
__decorate([
    (0, common_1.Patch)(':id'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, UpdateStaffDto, Object]),
    __metadata("design:returntype", void 0)
], StaffController.prototype, "update", null);
__decorate([
    (0, common_1.Post)(':id/reset-password'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], StaffController.prototype, "reset", null);
exports.StaffController = StaffController = __decorate([
    (0, swagger_1.ApiTags)('admin/staff'),
    (0, auth_1.AdminArea)(),
    (0, auth_1.Roles)(client_1.Role.OWNER),
    (0, common_1.Controller)('admin/staff'),
    __metadata("design:paramtypes", [StaffService])
], StaffController);
let StaffModule = class StaffModule {
};
exports.StaffModule = StaffModule;
exports.StaffModule = StaffModule = __decorate([
    (0, common_1.Module)({ imports: [audit_service_1.AuditModule], providers: [StaffService], controllers: [StaffController] })
], StaffModule);
//# sourceMappingURL=staff.service.js.map