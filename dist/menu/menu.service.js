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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MenuModule = exports.AdminMenuController = exports.PublicMenuController = exports.MenuService = exports.CategoryDto = exports.ItemDto = void 0;
const common_1 = require("@nestjs/common");
const platform_express_1 = require("@nestjs/platform-express");
const swagger_1 = require("@nestjs/swagger");
const client_1 = require("@prisma/client");
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const crypto_1 = require("crypto");
const sharp_1 = __importDefault(require("sharp"));
const audit_service_1 = require("../audit/audit.service");
const auth_1 = require("../common/auth");
const util_1 = require("../common/util");
const prisma_service_1 = require("../prisma/prisma.service");
const storage_service_1 = require("../storage/storage.service");
const proof_1 = require("../orders/proof");
const TAGS = ['veg', 'spicy', 'popular', 'new', 'chef'];
class ChoiceDto {
    name;
    priceDeltaMinor;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(80),
    __metadata("design:type", String)
], ChoiceDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(-10_000_000),
    (0, class_validator_1.Max)(10_000_000),
    __metadata("design:type", Number)
], ChoiceDto.prototype, "priceDeltaMinor", void 0);
class GroupDto {
    name;
    required;
    minSelect;
    maxSelect;
    choices;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(80),
    __metadata("design:type", String)
], GroupDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], GroupDto.prototype, "required", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    (0, class_validator_1.Max)(20),
    __metadata("design:type", Number)
], GroupDto.prototype, "minSelect", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(20),
    __metadata("design:type", Number)
], GroupDto.prototype, "maxSelect", void 0);
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayMaxSize)(40),
    (0, class_validator_1.ValidateNested)({ each: true }),
    (0, class_transformer_1.Type)(() => ChoiceDto),
    __metadata("design:type", Array)
], GroupDto.prototype, "choices", void 0);
class ItemDto {
    categoryId;
    name;
    description;
    priceMinor;
    imageUrl;
    isAvailable;
    isFeatured;
    tags;
    optionGroups;
}
exports.ItemDto = ItemDto;
__decorate([
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], ItemDto.prototype, "categoryId", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(2),
    (0, class_validator_1.MaxLength)(120),
    __metadata("design:type", String)
], ItemDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(600),
    __metadata("design:type", String)
], ItemDto.prototype, "description", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    (0, class_validator_1.Max)(100_000_000),
    __metadata("design:type", Number)
], ItemDto.prototype, "priceMinor", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", Object)
], ItemDto.prototype, "imageUrl", void 0);
__decorate([
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], ItemDto.prototype, "isAvailable", void 0);
__decorate([
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], ItemDto.prototype, "isFeatured", void 0);
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsIn)(TAGS, { each: true }),
    __metadata("design:type", Array)
], ItemDto.prototype, "tags", void 0);
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayMaxSize)(12),
    (0, class_validator_1.ValidateNested)({ each: true }),
    (0, class_transformer_1.Type)(() => GroupDto),
    __metadata("design:type", Array)
], ItemDto.prototype, "optionGroups", void 0);
class CategoryDto {
    name;
    isActive;
}
exports.CategoryDto = CategoryDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(2),
    (0, class_validator_1.MaxLength)(60),
    __metadata("design:type", String)
], CategoryDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], CategoryDto.prototype, "isActive", void 0);
class ReorderDto {
    ids;
}
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsString)({ each: true }),
    __metadata("design:type", Array)
], ReorderDto.prototype, "ids", void 0);
class BulkDto {
    ids;
    action;
    categoryId;
}
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayMaxSize)(200),
    (0, class_validator_1.IsString)({ each: true }),
    __metadata("design:type", Array)
], BulkDto.prototype, "ids", void 0);
__decorate([
    (0, class_validator_1.IsIn)(['available', 'unavailable', 'feature', 'unfeature', 'delete', 'move']),
    __metadata("design:type", String)
], BulkDto.prototype, "action", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], BulkDto.prototype, "categoryId", void 0);
const itemInclude = { optionGroups: { orderBy: { sortOrder: 'asc' }, include: { choices: { orderBy: { sortOrder: 'asc' } } } } };
let MenuService = class MenuService {
    prisma;
    audit;
    storage;
    constructor(prisma, audit, storage) {
        this.prisma = prisma;
        this.audit = audit;
        this.storage = storage;
    }
    publicMenu() {
        return this.prisma.category.findMany({
            where: { isActive: true }, orderBy: { sortOrder: 'asc' },
            include: { items: { orderBy: { sortOrder: 'asc' }, include: itemInclude } },
        });
    }
    adminMenu() {
        return this.prisma.category.findMany({
            orderBy: { sortOrder: 'asc' }, include: { items: { orderBy: { sortOrder: 'asc' }, include: itemInclude } },
        });
    }
    async uniqueSlug(table, base, exceptId) {
        let slug = (0, util_1.slugify)(base);
        for (let i = 2;; i++) {
            const found = await this.prisma[table].findUnique({ where: { slug } });
            if (!found || found.id === exceptId)
                return slug;
            slug = `${(0, util_1.slugify)(base)}-${i}`;
        }
    }
    validateGroups(groups) {
        for (const g of groups) {
            if (g.minSelect > g.maxSelect)
                throw new common_1.BadRequestException(`"${g.name}": minimum cannot exceed maximum`);
            if (g.choices.length === 0)
                throw new common_1.BadRequestException(`"${g.name}" needs at least one choice`);
            if (g.maxSelect > g.choices.length)
                throw new common_1.BadRequestException(`"${g.name}": maximum exceeds the number of choices`);
        }
    }
    groupsData(groups) {
        return groups.map((g, gi) => ({
            name: g.name, required: g.required, minSelect: g.minSelect, maxSelect: g.maxSelect, sortOrder: gi,
            choices: { create: g.choices.map((c, ci) => ({ name: c.name, priceDeltaMinor: c.priceDeltaMinor, sortOrder: ci })) },
        }));
    }
    async createCategory(dto, actor) {
        const max = await this.prisma.category.aggregate({ _max: { sortOrder: true } });
        const c = await this.prisma.category.create({
            data: { name: dto.name, isActive: dto.isActive, slug: await this.uniqueSlug('category', dto.name), sortOrder: (max._max.sortOrder ?? -1) + 1 },
        });
        await this.audit.log(actor.id, 'category.create', 'Category', c.id, { name: c.name });
        return c;
    }
    async updateCategory(id, dto, actor) {
        const c = await this.prisma.category.update({ where: { id }, data: { name: dto.name, isActive: dto.isActive } }).catch(() => null);
        if (!c)
            throw new common_1.NotFoundException();
        await this.audit.log(actor.id, 'category.update', 'Category', id, dto);
        return c;
    }
    async deleteCategory(id, actor) {
        const n = await this.prisma.menuItem.count({ where: { categoryId: id } });
        if (n)
            throw new common_1.BadRequestException('Move or delete the items in this category first');
        await this.prisma.category.delete({ where: { id } }).catch(() => { throw new common_1.NotFoundException(); });
        await this.audit.log(actor.id, 'category.delete', 'Category', id);
    }
    async reorderCategories(ids) {
        await this.prisma.$transaction(ids.map((id, i) => this.prisma.category.update({ where: { id }, data: { sortOrder: i } })));
        return { ok: true };
    }
    async reorderItems(ids) {
        await this.prisma.$transaction(ids.map((id, i) => this.prisma.menuItem.update({ where: { id }, data: { sortOrder: i } })));
        return { ok: true };
    }
    async createItem(dto, actor) {
        this.validateGroups(dto.optionGroups);
        if (!(await this.prisma.category.findUnique({ where: { id: dto.categoryId } })))
            throw new common_1.BadRequestException('Unknown category');
        const max = await this.prisma.menuItem.aggregate({ where: { categoryId: dto.categoryId }, _max: { sortOrder: true } });
        const item = await this.prisma.menuItem.create({
            data: {
                categoryId: dto.categoryId, name: dto.name, slug: await this.uniqueSlug('menuItem', dto.name), description: dto.description,
                priceMinor: dto.priceMinor, imageUrl: dto.imageUrl || null, isAvailable: dto.isAvailable, isFeatured: dto.isFeatured,
                tags: dto.tags, sortOrder: (max._max.sortOrder ?? -1) + 1, optionGroups: { create: this.groupsData(dto.optionGroups) },
            },
            include: itemInclude,
        });
        await this.audit.log(actor.id, 'item.create', 'MenuItem', item.id, { name: item.name, priceMinor: item.priceMinor });
        return item;
    }
    async updateItem(id, dto, actor) {
        this.validateGroups(dto.optionGroups);
        const existing = await this.prisma.menuItem.findUnique({ where: { id } });
        if (!existing)
            throw new common_1.NotFoundException();
        const item = await this.prisma.$transaction(async (tx) => {
            await tx.optionGroup.deleteMany({ where: { menuItemId: id } });
            return tx.menuItem.update({
                where: { id },
                data: {
                    categoryId: dto.categoryId, name: dto.name, description: dto.description, priceMinor: dto.priceMinor,
                    imageUrl: dto.imageUrl || null, isAvailable: dto.isAvailable, isFeatured: dto.isFeatured, tags: dto.tags,
                    optionGroups: { create: this.groupsData(dto.optionGroups) },
                },
                include: itemInclude,
            });
        });
        if (existing.priceMinor !== dto.priceMinor) {
            await this.audit.log(actor.id, 'item.price_change', 'MenuItem', id, { name: dto.name, from: existing.priceMinor, to: dto.priceMinor });
        }
        else
            await this.audit.log(actor.id, 'item.update', 'MenuItem', id, { name: dto.name });
        return item;
    }
    async setAvailability(id, isAvailable, actor) {
        const item = await this.prisma.menuItem.update({ where: { id }, data: { isAvailable } }).catch(() => null);
        if (!item)
            throw new common_1.NotFoundException();
        await this.audit.log(actor.id, 'item.availability', 'MenuItem', id, { isAvailable });
        return item;
    }
    async deleteItem(id, actor) {
        await this.prisma.menuItem.delete({ where: { id } }).catch(() => { throw new common_1.NotFoundException(); });
        await this.audit.log(actor.id, 'item.delete', 'MenuItem', id);
    }
    async bulk(dto, actor) {
        const where = { id: { in: dto.ids } };
        if (dto.action === 'available' || dto.action === 'unavailable')
            await this.prisma.menuItem.updateMany({ where, data: { isAvailable: dto.action === 'available' } });
        else if (dto.action === 'feature' || dto.action === 'unfeature')
            await this.prisma.menuItem.updateMany({ where, data: { isFeatured: dto.action === 'feature' } });
        else if (dto.action === 'delete')
            await this.prisma.menuItem.deleteMany({ where });
        else if (dto.action === 'move') {
            if (!dto.categoryId || !(await this.prisma.category.findUnique({ where: { id: dto.categoryId } })))
                throw new common_1.BadRequestException('Choose a category');
            await this.prisma.menuItem.updateMany({ where, data: { categoryId: dto.categoryId } });
        }
        await this.audit.log(actor.id, `item.bulk.${dto.action}`, 'MenuItem', null, { ids: dto.ids });
        return { ok: true, count: dto.ids.length };
    }
    async uploadImage(file) {
        if (!file)
            throw new common_1.BadRequestException('No file');
        const mime = (0, proof_1.detectMime)(file.buffer);
        if (!mime || mime === 'application/pdf')
            throw new common_1.BadRequestException('Upload a JPG, PNG or WEBP image');
        const out = await (0, sharp_1.default)(file.buffer, { limitInputPixels: 60_000_000 })
            .rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toBuffer();
        const url = await this.storage.driver.putPublic(`menu/${(0, crypto_1.randomUUID)()}.webp`, out, 'image/webp');
        return { url };
    }
};
exports.MenuService = MenuService;
exports.MenuService = MenuService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService, audit_service_1.AuditService, storage_service_1.StorageService])
], MenuService);
let PublicMenuController = class PublicMenuController {
    menu;
    constructor(menu) {
        this.menu = menu;
    }
    list() { return this.menu.publicMenu(); }
};
exports.PublicMenuController = PublicMenuController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], PublicMenuController.prototype, "list", null);
exports.PublicMenuController = PublicMenuController = __decorate([
    (0, swagger_1.ApiTags)('menu'),
    (0, common_1.Controller)('menu'),
    __metadata("design:paramtypes", [MenuService])
], PublicMenuController);
let AdminMenuController = class AdminMenuController {
    menu;
    constructor(menu) {
        this.menu = menu;
    }
    list() { return this.menu.adminMenu(); }
    createCategory(dto, u) { return this.menu.createCategory(dto, u); }
    reorderCategories(dto) { return this.menu.reorderCategories(dto.ids); }
    updateCategory(id, dto, u) { return this.menu.updateCategory(id, dto, u); }
    deleteCategory(id, u) { return this.menu.deleteCategory(id, u); }
    createItem(dto, u) { return this.menu.createItem(dto, u); }
    reorderItems(dto) { return this.menu.reorderItems(dto.ids); }
    bulk(dto, u) { return this.menu.bulk(dto, u); }
    updateItem(id, dto, u) { return this.menu.updateItem(id, dto, u); }
    availability(id, body, u) {
        return this.menu.setAvailability(id, !!body.isAvailable, u);
    }
    deleteItem(id, u) { return this.menu.deleteItem(id, u); }
    upload(file) { return this.menu.uploadImage(file); }
};
exports.AdminMenuController = AdminMenuController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "list", null);
__decorate([
    (0, common_1.Post)('categories'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CategoryDto, Object]),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "createCategory", null);
__decorate([
    (0, common_1.Put)('categories/reorder'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ReorderDto]),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "reorderCategories", null);
__decorate([
    (0, common_1.Put)('categories/:id'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, CategoryDto, Object]),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "updateCategory", null);
__decorate([
    (0, common_1.Delete)('categories/:id'),
    (0, common_1.HttpCode)(204),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "deleteCategory", null);
__decorate([
    (0, common_1.Post)('items'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ItemDto, Object]),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "createItem", null);
__decorate([
    (0, common_1.Put)('items/reorder'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ReorderDto]),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "reorderItems", null);
__decorate([
    (0, common_1.Post)('items/bulk'),
    (0, common_1.HttpCode)(200),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [BulkDto, Object]),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "bulk", null);
__decorate([
    (0, common_1.Put)('items/:id'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, ItemDto, Object]),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "updateItem", null);
__decorate([
    (0, common_1.Patch)('items/:id/availability'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "availability", null);
__decorate([
    (0, common_1.Delete)('items/:id'),
    (0, common_1.HttpCode)(204),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "deleteItem", null);
__decorate([
    (0, common_1.Post)('upload'),
    (0, common_1.HttpCode)(200),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    (0, swagger_1.ApiConsumes)('multipart/form-data'),
    (0, common_1.UseInterceptors)((0, platform_express_1.FileInterceptor)('file', { limits: { fileSize: 8 * 1024 * 1024, files: 1 } })),
    __param(0, (0, common_1.UploadedFile)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminMenuController.prototype, "upload", null);
exports.AdminMenuController = AdminMenuController = __decorate([
    (0, swagger_1.ApiTags)('admin/menu'),
    (0, auth_1.AdminArea)(),
    (0, common_1.Controller)('admin/menu'),
    __metadata("design:paramtypes", [MenuService])
], AdminMenuController);
let MenuModule = class MenuModule {
};
exports.MenuModule = MenuModule;
exports.MenuModule = MenuModule = __decorate([
    (0, common_1.Module)({
        imports: [audit_service_1.AuditModule],
        providers: [MenuService],
        controllers: [PublicMenuController, AdminMenuController],
        exports: [MenuService],
    })
], MenuModule);
//# sourceMappingURL=menu.service.js.map