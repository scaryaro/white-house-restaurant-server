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
exports.MediaModule = exports.AdminMediaController = exports.VIDEO_LIMIT = exports.IMAGE_LIMIT = exports.MediaService = void 0;
exports.detectMediaMime = detectMediaMime;
const common_1 = require("@nestjs/common");
const platform_express_1 = require("@nestjs/platform-express");
const swagger_1 = require("@nestjs/swagger");
const client_1 = require("@prisma/client");
const class_validator_1 = require("class-validator");
const crypto_1 = require("crypto");
const sharp_1 = __importDefault(require("sharp"));
const audit_service_1 = require("../audit/audit.service");
const auth_1 = require("../common/auth");
const prisma_service_1 = require("../prisma/prisma.service");
const storage_service_1 = require("../storage/storage.service");
const IMAGE_LIMIT = 10 * 1024 * 1024;
exports.IMAGE_LIMIT = IMAGE_LIMIT;
const VIDEO_LIMIT = 8 * 1024 * 1024;
exports.VIDEO_LIMIT = VIDEO_LIMIT;
const IMAGE_WIDTHS = [800, 1600, 2400];
const VIDEO_EXTENSIONS = {
    'video/mp4': 'mp4',
    'video/webm': 'webm',
};
function detectMediaMime(buffer) {
    if (!buffer || buffer.length < 12)
        return null;
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
        return 'image/jpeg';
    if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
        return 'image/png';
    if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP')
        return 'image/webp';
    if (buffer.subarray(4, 8).toString('ascii') === 'ftyp')
        return 'video/mp4';
    if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) &&
        buffer.subarray(0, Math.min(buffer.length, 64 * 1024)).toString('latin1').toLowerCase().includes('webm'))
        return 'video/webm';
    return null;
}
function assertSupportedFile(buffer) {
    const mime = detectMediaMime(buffer);
    if (!mime) {
        const header = buffer?.subarray(0, 512).toString('utf8').replace(/^\uFEFF/, '').trimStart().toLowerCase();
        if (header?.startsWith('<svg') || (header?.startsWith('<?xml') && header.includes('<svg'))) {
            throw new common_1.BadRequestException('SVG files are not supported. Upload a JPG, PNG, WEBP, MP4 or WebM file.');
        }
        throw new common_1.BadRequestException('Unsupported file. Upload a JPG, PNG, WEBP, MP4 or WebM file.');
    }
    const limit = mime.startsWith('image/') ? IMAGE_LIMIT : VIDEO_LIMIT;
    if (buffer.length > limit) {
        throw new common_1.BadRequestException(`${mime.startsWith('image/') ? 'Image' : 'Video'} files must be ${mime.startsWith('image/') ? '10' : '8'} MB or smaller.`);
    }
    return mime;
}
class UpdateMediaAltDto {
    alt;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], UpdateMediaAltDto.prototype, "alt", void 0);
let MediaService = class MediaService {
    prisma;
    storage;
    audit;
    constructor(prisma, storage, audit) {
        this.prisma = prisma;
        this.storage = storage;
        this.audit = audit;
    }
    async list(kind, q, pageValue = '1') {
        if (kind && kind !== 'IMAGE' && kind !== 'VIDEO')
            throw new common_1.BadRequestException('kind must be IMAGE or VIDEO');
        const page = Math.max(1, Math.floor(Number(pageValue) || 1));
        const take = 40;
        const where = {
            ...(kind ? { kind } : {}),
            ...(q?.trim() ? { OR: [
                    { alt: { contains: q.trim(), mode: 'insensitive' } },
                    { url: { contains: q.trim(), mode: 'insensitive' } },
                ] } : {}),
        };
        const [rows, total] = await Promise.all([
            this.prisma.mediaAsset.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip: (page - 1) * take }),
            this.prisma.mediaAsset.count({ where }),
        ]);
        return { rows, total, page, pageSize: take };
    }
    async upload(files, actor) {
        if (!files?.length)
            throw new common_1.BadRequestException('Upload at least one file');
        if (files.length > 10)
            throw new common_1.BadRequestException('Upload no more than 10 files at once');
        const prepared = files.map((file) => {
            if (!file?.buffer)
                throw new common_1.BadRequestException('Uploaded file data is missing');
            return { file, mime: assertSupportedFile(file.buffer) };
        });
        const assets = [];
        for (const entry of prepared) {
            assets.push(await this.store(entry.file, entry.mime, actor));
        }
        return assets;
    }
    async store(file, mime, actor) {
        if (mime === 'video/mp4' || mime === 'video/webm') {
            const key = `media/${(0, crypto_1.randomUUID)()}.${VIDEO_EXTENSIONS[mime]}`;
            const url = await this.storage.driver.putPublic(key, file.buffer, mime);
            try {
                const asset = await this.prisma.mediaAsset.create({
                    data: {
                        kind: 'VIDEO', url, srcSet: {}, width: 0, height: 0,
                        alt: '', sizeBytes: file.buffer.length, createdById: actor.id,
                    },
                });
                await this.audit.log(actor.id, 'media.create', 'MediaAsset', asset.id, { kind: 'VIDEO', sizeBytes: file.buffer.length });
                return asset;
            }
            catch (error) {
                await this.storage.driver.deletePublic(key);
                throw error;
            }
        }
        let prepared;
        try {
            const metadata = await (0, sharp_1.default)(file.buffer, { limitInputPixels: 60_000_000, failOn: 'error' }).rotate().metadata();
            if (!metadata.width || !metadata.height)
                throw new Error('Image dimensions are missing');
            const stats = await (0, sharp_1.default)(file.buffer, { limitInputPixels: 60_000_000, failOn: 'error' }).stats();
            const dominantColor = `#${[stats.dominant.r, stats.dominant.g, stats.dominant.b]
                .map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
            const buffers = new Map();
            let dimensions = { width: metadata.width, height: metadata.height };
            for (const width of IMAGE_WIDTHS) {
                const result = await (0, sharp_1.default)(file.buffer, { limitInputPixels: 60_000_000, failOn: 'error' })
                    .rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 84 })
                    .toBuffer({ resolveWithObject: true });
                buffers.set(width, result.data);
                if (width === 1600)
                    dimensions = { width: result.info.width, height: result.info.height };
            }
            const blur = await (0, sharp_1.default)(file.buffer, { limitInputPixels: 60_000_000, failOn: 'error' })
                .rotate().resize({ width: 24, height: 24, fit: 'inside', withoutEnlargement: true })
                .webp({ quality: 35 }).toBuffer();
            prepared = { buffers, dimensions, dominantColor, blur };
        }
        catch {
            throw new common_1.BadRequestException('That image could not be decoded or processed. Upload a valid JPG, PNG or WEBP image.');
        }
        const keys = [];
        const variants = {};
        try {
            for (const width of IMAGE_WIDTHS) {
                const key = `media/${(0, crypto_1.randomUUID)()}-${width}.webp`;
                keys.push(key);
                variants[String(width)] = await this.storage.driver.putPublic(key, prepared.buffers.get(width), 'image/webp');
            }
            const url = variants['1600'];
            const asset = await this.prisma.mediaAsset.create({
                data: {
                    kind: 'IMAGE', url, srcSet: variants, ...prepared.dimensions,
                    blurDataUrl: `data:image/webp;base64,${prepared.blur.toString('base64')}`,
                    dominantColor: prepared.dominantColor, alt: '', sizeBytes: file.buffer.length, createdById: actor.id,
                },
            });
            await this.audit.log(actor.id, 'media.create', 'MediaAsset', asset.id, { kind: 'IMAGE', sizeBytes: file.buffer.length });
            return asset;
        }
        catch (error) {
            await Promise.all(keys.map((key) => this.storage.driver.deletePublic(key)));
            throw error;
        }
    }
    async updateAlt(id, alt, actor) {
        if (typeof alt !== 'string' || alt.length > 500)
            throw new common_1.BadRequestException('alt must be a string of 500 characters or fewer');
        if (!(await this.prisma.mediaAsset.findUnique({ where: { id } })))
            throw new common_1.NotFoundException('Media asset not found');
        const asset = await this.prisma.mediaAsset.update({ where: { id }, data: { alt } });
        await this.audit.log(actor.id, 'media.update', 'MediaAsset', id, { alt });
        return asset;
    }
    async usage(id) {
        const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
        if (!asset)
            throw new common_1.NotFoundException('Media asset not found');
        const urls = new Set([asset.url]);
        if (asset.srcSet && typeof asset.srcSet === 'object' && !Array.isArray(asset.srcSet)) {
            for (const value of Object.values(asset.srcSet)) {
                if (typeof value === 'string')
                    urls.add(value);
            }
        }
        const targets = new Set([...urls, id]);
        const uses = [];
        const [categories, items, settings] = await Promise.all([
            this.prisma.category.findMany({ select: { name: true, imageUrl: true } }),
            this.prisma.menuItem.findMany({ select: { name: true, imageUrl: true } }),
            this.prisma.setting.findMany({ select: { key: true, value: true } }),
        ]);
        for (const category of categories) {
            if (category.imageUrl && targets.has(category.imageUrl))
                uses.push({ type: 'category', name: category.name });
        }
        for (const item of items) {
            if (item.imageUrl && targets.has(item.imageUrl))
                uses.push({ type: 'menu item', name: item.name });
        }
        const visit = (value, key, path) => {
            if (typeof value === 'string') {
                if (targets.has(value))
                    uses.push({ type: 'setting', name: key, path });
            }
            else if (Array.isArray(value)) {
                value.forEach((entry, index) => visit(entry, key, `${path}[${index}]`));
            }
            else if (value && typeof value === 'object') {
                for (const [childKey, child] of Object.entries(value))
                    visit(child, key, path ? `${path}.${childKey}` : childKey);
            }
        };
        for (const setting of settings)
            visit(setting.value, setting.key, '');
        return uses;
    }
    async remove(id, actor) {
        const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
        if (!asset)
            throw new common_1.NotFoundException('Media asset not found');
        const usages = await this.usage(id);
        if (usages.length) {
            throw new common_1.ConflictException({ message: 'Media asset is in use and cannot be deleted.', usages });
        }
        await this.prisma.mediaAsset.delete({ where: { id } });
        const keys = new Set();
        for (const url of [asset.url, ...Object.values((asset.srcSet || {}))]) {
            const key = (0, storage_service_1.publicStorageKey)(url);
            if (key)
                keys.add(key);
        }
        await Promise.all([...keys].map((key) => this.storage.driver.deletePublic(key)));
        await this.audit.log(actor.id, 'media.delete', 'MediaAsset', id, { kind: asset.kind });
        return { ok: true };
    }
};
exports.MediaService = MediaService;
exports.MediaService = MediaService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService, storage_service_1.StorageService, audit_service_1.AuditService])
], MediaService);
let AdminMediaController = class AdminMediaController {
    media;
    constructor(media) {
        this.media = media;
    }
    upload(files, user) {
        return this.media.upload(files, user);
    }
    list(kind, q, page) {
        return this.media.list(kind, q, page);
    }
    usage(id) { return this.media.usage(id); }
    updateAlt(id, body, user) {
        return this.media.updateAlt(id, body.alt, user);
    }
    remove(id, user) {
        return this.media.remove(id, user);
    }
};
exports.AdminMediaController = AdminMediaController;
__decorate([
    (0, common_1.Post)(),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    (0, swagger_1.ApiConsumes)('multipart/form-data'),
    (0, common_1.UseInterceptors)((0, platform_express_1.FilesInterceptor)('files', 10, { limits: { fileSize: IMAGE_LIMIT, files: 10 } })),
    __param(0, (0, common_1.UploadedFiles)()),
    __param(1, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Array, Object]),
    __metadata("design:returntype", void 0)
], AdminMediaController.prototype, "upload", null);
__decorate([
    (0, common_1.Get)(),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Query)('kind')),
    __param(1, (0, common_1.Query)('q')),
    __param(2, (0, common_1.Query)('page')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String]),
    __metadata("design:returntype", void 0)
], AdminMediaController.prototype, "list", null);
__decorate([
    (0, common_1.Get)(':id/usage'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], AdminMediaController.prototype, "usage", null);
__decorate([
    (0, common_1.Patch)(':id'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, UpdateMediaAltDto, Object]),
    __metadata("design:returntype", void 0)
], AdminMediaController.prototype, "updateAlt", null);
__decorate([
    (0, common_1.Delete)(':id'),
    (0, auth_1.Roles)(client_1.Role.OWNER, client_1.Role.MANAGER),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], AdminMediaController.prototype, "remove", null);
exports.AdminMediaController = AdminMediaController = __decorate([
    (0, swagger_1.ApiTags)('admin/media'),
    (0, auth_1.AdminArea)(),
    (0, common_1.Controller)('admin/media'),
    __metadata("design:paramtypes", [MediaService])
], AdminMediaController);
let MediaModule = class MediaModule {
};
exports.MediaModule = MediaModule;
exports.MediaModule = MediaModule = __decorate([
    (0, common_1.Module)({
        imports: [audit_service_1.AuditModule],
        providers: [MediaService],
        controllers: [AdminMediaController],
    })
], MediaModule);
//# sourceMappingURL=media.service.js.map