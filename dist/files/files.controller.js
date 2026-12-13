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
exports.FilesController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const throttler_1 = require("@nestjs/throttler");
const storage_service_1 = require("../storage/storage.service");
let FilesController = class FilesController {
    storage;
    constructor(storage) {
        this.storage = storage;
    }
    async view(key, exp, sig, res) {
        if (!this.storage.isLocal)
            throw new common_1.NotFoundException();
        (0, storage_service_1.assertSafeKey)(key || '');
        if (!(0, storage_service_1.verifySignedKey)(key, Number(exp), sig))
            throw new common_1.ForbiddenException('Link expired');
        const ext = key.split('.').pop() || '';
        try {
            const buf = await this.storage.readPrivateLocal(key);
            res.setHeader('Content-Type', storage_service_1.EXT_MIME[ext] || 'application/octet-stream');
            res.setHeader('Cache-Control', 'private, max-age=60');
            res.setHeader('Content-Disposition', 'inline');
            res.send(buf);
        }
        catch {
            throw new common_1.NotFoundException();
        }
    }
};
exports.FilesController = FilesController;
__decorate([
    (0, common_1.Get)('view'),
    __param(0, (0, common_1.Query)('key')),
    __param(1, (0, common_1.Query)('exp')),
    __param(2, (0, common_1.Query)('sig')),
    __param(3, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, Object]),
    __metadata("design:returntype", Promise)
], FilesController.prototype, "view", null);
exports.FilesController = FilesController = __decorate([
    (0, swagger_1.ApiExcludeController)(),
    (0, throttler_1.SkipThrottle)(),
    (0, common_1.Controller)('files'),
    __metadata("design:paramtypes", [storage_service_1.StorageService])
], FilesController);
//# sourceMappingURL=files.controller.js.map