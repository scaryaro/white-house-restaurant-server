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
exports.AdminAssistantController = exports.AssistantController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const throttler_1 = require("@nestjs/throttler");
const auth_1 = require("../common/auth");
const assistant_service_1 = require("./assistant.service");
const assistant_dto_1 = require("./assistant.dto");
let AssistantController = class AssistantController {
    assistant;
    constructor(assistant) {
        this.assistant = assistant;
    }
    create() { return this.assistant.createConversation(); }
    async message(id, token, body, response) {
        await this.assistant.assertAccess(id, token);
        response.status(200);
        response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        response.setHeader('Cache-Control', 'no-cache, no-transform');
        response.setHeader('Connection', 'keep-alive');
        response.setHeader('X-Accel-Buffering', 'no');
        response.flushHeaders();
        const abort = new AbortController();
        response.on('close', () => { if (!response.writableEnded)
            abort.abort(); });
        const send = (event, payload) => {
            if (!response.writableEnded && !response.destroyed)
                response.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
        };
        try {
            const result = await this.assistant.handleMessage(id, token, body.content, (text) => send('token', { text }), abort.signal);
            send('done', result);
        }
        catch {
            send('error', { message: 'This chat could not be completed. Please contact the store team.' });
        }
        finally {
            if (!response.writableEnded)
                response.end();
        }
    }
    history(id, token) {
        return this.assistant.history(id, token);
    }
};
exports.AssistantController = AssistantController;
__decorate([
    (0, common_1.Post)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AssistantController.prototype, "create", null);
__decorate([
    (0, common_1.Post)(':id/messages'),
    (0, common_1.HttpCode)(200),
    (0, throttler_1.Throttle)({ default: { limit: 15, ttl: 60_000 } }),
    (0, swagger_1.ApiHeader)({ name: 'x-chat-token', required: true }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Headers)('x-chat-token')),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, assistant_dto_1.CustomerMessageDto, Object]),
    __metadata("design:returntype", Promise)
], AssistantController.prototype, "message", null);
__decorate([
    (0, common_1.Get)(':id'),
    (0, swagger_1.ApiHeader)({ name: 'x-chat-token', required: true }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Headers)('x-chat-token')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], AssistantController.prototype, "history", null);
exports.AssistantController = AssistantController = __decorate([
    (0, swagger_1.ApiTags)('assistant'),
    (0, common_1.Controller)('assistant/conversations'),
    __metadata("design:paramtypes", [assistant_service_1.AssistantService])
], AssistantController);
let AdminAssistantController = class AdminAssistantController {
    assistant;
    constructor(assistant) {
        this.assistant = assistant;
    }
    list(status) {
        return this.assistant.adminList(status);
    }
    detail(id) { return this.assistant.adminDetail(id); }
    takeOver(id, staff) { return this.assistant.takeOver(id, staff); }
    reply(id, body, staff) {
        return this.assistant.staffReply(id, body.content, staff);
    }
    close(id) { return this.assistant.close(id); }
};
exports.AdminAssistantController = AdminAssistantController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Query)('status')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], AdminAssistantController.prototype, "list", null);
__decorate([
    (0, common_1.Get)(':id'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], AdminAssistantController.prototype, "detail", null);
__decorate([
    (0, common_1.Post)(':id/take-over'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], AdminAssistantController.prototype, "takeOver", null);
__decorate([
    (0, common_1.Post)(':id/reply'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, assistant_dto_1.StaffReplyDto, Object]),
    __metadata("design:returntype", void 0)
], AdminAssistantController.prototype, "reply", null);
__decorate([
    (0, common_1.Post)(':id/close'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], AdminAssistantController.prototype, "close", null);
exports.AdminAssistantController = AdminAssistantController = __decorate([
    (0, swagger_1.ApiTags)('admin/assistant'),
    (0, auth_1.AdminArea)(),
    (0, common_1.Controller)('admin/assistant/conversations'),
    __metadata("design:paramtypes", [assistant_service_1.AssistantService])
], AdminAssistantController);
//# sourceMappingURL=assistant.controller.js.map