"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthModule = exports.AuthSessionController = exports.AuthController = exports.AuthService = exports.hashPassword = exports.ChangePasswordDto = exports.LoginDto = void 0;
const common_1 = require("@nestjs/common");
const jwt_1 = require("@nestjs/jwt");
const swagger_1 = require("@nestjs/swagger");
const throttler_1 = require("@nestjs/throttler");
const class_validator_1 = require("class-validator");
const argon2 = __importStar(require("argon2"));
const crypto_1 = require("crypto");
const config_1 = require("../config");
const auth_1 = require("../common/auth");
const util_1 = require("../common/util");
const prisma_service_1 = require("../prisma/prisma.service");
const common_2 = require("@nestjs/common");
const ACCESS_TTL_S = 15 * 60;
const REFRESH_TTL_MS = 7 * 24 * 3600 * 1000;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const HASH_OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
let dummyHash;
class LoginDto {
    email;
    password;
}
exports.LoginDto = LoginDto;
__decorate([
    (0, class_validator_1.IsEmail)(),
    (0, class_validator_1.MaxLength)(160),
    __metadata("design:type", String)
], LoginDto.prototype, "email", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], LoginDto.prototype, "password", void 0);
class ChangePasswordDto {
    currentPassword;
    newPassword;
}
exports.ChangePasswordDto = ChangePasswordDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], ChangePasswordDto.prototype, "currentPassword", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(10),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], ChangePasswordDto.prototype, "newPassword", void 0);
const hashPassword = (pw) => argon2.hash(pw, HASH_OPTS);
exports.hashPassword = hashPassword;
let AuthService = class AuthService {
    prisma;
    jwt;
    constructor(prisma, jwt) {
        this.prisma = prisma;
        this.jwt = jwt;
    }
    publicUser(u) {
        return { id: u.id, name: u.name, email: u.email, role: u.role };
    }
    async login(emailRaw, password, ua) {
        const email = emailRaw.toLowerCase().trim();
        const user = await this.prisma.adminUser.findUnique({ where: { email } });
        dummyHash ??= (0, exports.hashPassword)('not-a-real-password');
        const ok = await argon2.verify(user?.passwordHash ?? (await dummyHash), password).catch(() => false);
        if (user?.lockedUntil && user.lockedUntil > new Date()) {
            throw new common_1.HttpException('Too many failed attempts. Try again in a few minutes.', 429);
        }
        if (!user || !ok || !user.isActive) {
            if (user) {
                const fails = user.failedAttempts + 1;
                await this.prisma.adminUser.update({
                    where: { id: user.id },
                    data: fails >= MAX_FAILS
                        ? { failedAttempts: 0, lockedUntil: new Date(Date.now() + LOCK_MS) }
                        : { failedAttempts: fails },
                });
            }
            throw new common_1.UnauthorizedException('Invalid email or password');
        }
        const stale = (() => { try {
            return argon2.needsRehash(user.passwordHash, HASH_OPTS);
        }
        catch {
            return false;
        } })();
        await this.prisma.adminUser.update({
            where: { id: user.id },
            data: {
                failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date(),
                ...(stale ? { passwordHash: await (0, exports.hashPassword)(password) } : {}),
            },
        });
        this.prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 86400000) } } }).catch(() => undefined);
        return { user: this.publicUser(user), ...(await this.issue(user.id, user.role, ua)) };
    }
    async issue(userId, role, ua) {
        const id = (0, crypto_1.randomUUID)();
        const raw = (0, crypto_1.randomBytes)(32).toString('base64url');
        await this.prisma.refreshToken.create({
            data: { id, userId, tokenHash: (0, util_1.sha256)(raw), userAgent: ua?.slice(0, 200), expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
        });
        const access = await this.jwt.signAsync({ sub: userId, role }, { secret: (0, config_1.secret)('JWT_ACCESS_SECRET'), expiresIn: ACCESS_TTL_S });
        return { access, refresh: `${id}.${raw}` };
    }
    async refresh(cookie, ua) {
        if (!cookie || !cookie.includes('.'))
            throw new common_1.UnauthorizedException();
        const [id, raw] = [cookie.slice(0, cookie.indexOf('.')), cookie.slice(cookie.indexOf('.') + 1)];
        const token = await this.prisma.refreshToken.findUnique({ where: { id }, include: { user: true } });
        if (!token)
            throw new common_1.UnauthorizedException();
        const a = Buffer.from((0, util_1.sha256)(raw));
        const b = Buffer.from(token.tokenHash);
        if (a.length !== b.length || !(0, crypto_1.timingSafeEqual)(a, b))
            throw new common_1.UnauthorizedException();
        if (token.revokedAt) {
            await this.prisma.refreshToken.updateMany({ where: { userId: token.userId, revokedAt: null }, data: { revokedAt: new Date() } });
            throw new common_1.UnauthorizedException('Session revoked');
        }
        if (token.expiresAt < new Date() || !token.user.isActive)
            throw new common_1.UnauthorizedException();
        const claimed = await this.prisma.refreshToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
        if (claimed.count === 0)
            throw new common_1.UnauthorizedException();
        return { user: this.publicUser(token.user), ...(await this.issue(token.userId, token.user.role, ua)) };
    }
    async logout(cookie) {
        const id = cookie?.split('.')[0];
        if (id)
            await this.prisma.refreshToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    logoutAll(userId) {
        return this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    async changePassword(userId, current, next) {
        const user = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: userId } });
        if (!(await argon2.verify(user.passwordHash, current).catch(() => false)))
            throw new common_1.UnauthorizedException('Current password is incorrect');
        await this.prisma.adminUser.update({ where: { id: userId }, data: { passwordHash: await (0, exports.hashPassword)(next) } });
        await this.logoutAll(userId);
    }
    socketToken(userId) {
        return this.jwt.signAsync({ sub: userId, typ: 'socket' }, { secret: (0, config_1.secret)('JWT_SOCKET_SECRET'), expiresIn: 60 });
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService, jwt_1.JwtService])
], AuthService);
function setCookies(res, access, refresh) {
    const o = (0, config_1.cookieOpts)();
    res.cookie(auth_1.ACCESS_COOKIE, access, { ...o, path: '/', maxAge: ACCESS_TTL_S * 1000 });
    res.cookie(auth_1.REFRESH_COOKIE, refresh, { ...o, path: '/api/v1/admin/auth', maxAge: REFRESH_TTL_MS });
}
function clearCookies(res) {
    const o = (0, config_1.cookieOpts)();
    res.clearCookie(auth_1.ACCESS_COOKIE, { ...o, path: '/' });
    res.clearCookie(auth_1.REFRESH_COOKIE, { ...o, path: '/api/v1/admin/auth' });
}
let AuthController = class AuthController {
    auth;
    constructor(auth) {
        this.auth = auth;
    }
    async login(dto, req, res) {
        const r = await this.auth.login(dto.email, dto.password, req.headers['user-agent']);
        setCookies(res, r.access, r.refresh);
        return { user: r.user };
    }
    async refresh(req, res) {
        try {
            const r = await this.auth.refresh(req.cookies?.[auth_1.REFRESH_COOKIE], req.headers['user-agent']);
            setCookies(res, r.access, r.refresh);
            return { user: r.user };
        }
        catch (e) {
            clearCookies(res);
            throw e;
        }
    }
    async logout(req, res) {
        await this.auth.logout(req.cookies?.[auth_1.REFRESH_COOKIE]);
        clearCookies(res);
        return { ok: true };
    }
};
exports.AuthController = AuthController;
__decorate([
    (0, common_1.Post)('login'),
    (0, common_1.HttpCode)(200),
    (0, throttler_1.Throttle)({ default: { limit: 8, ttl: 60_000 } }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [LoginDto, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "login", null);
__decorate([
    (0, common_1.Post)('refresh'),
    (0, common_1.HttpCode)(200),
    (0, throttler_1.Throttle)({ default: { limit: 30, ttl: 60_000 } }),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "refresh", null);
__decorate([
    (0, common_1.Post)('logout'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "logout", null);
exports.AuthController = AuthController = __decorate([
    (0, swagger_1.ApiTags)('admin/auth'),
    (0, common_1.Controller)('admin/auth'),
    (0, common_2.UseGuards)(auth_1.CsrfGuard),
    __metadata("design:paramtypes", [AuthService])
], AuthController);
let AuthSessionController = class AuthSessionController {
    auth;
    constructor(auth) {
        this.auth = auth;
    }
    me(user) { return { user }; }
    async logoutAll(user, res) {
        await this.auth.logoutAll(user.id);
        clearCookies(res);
        return { ok: true };
    }
    async change(user, dto, res) {
        await this.auth.changePassword(user.id, dto.currentPassword, dto.newPassword);
        clearCookies(res);
        return { ok: true };
    }
    async socket(user) { return { token: await this.auth.socketToken(user.id) }; }
};
exports.AuthSessionController = AuthSessionController;
__decorate([
    (0, common_1.Get)('me'),
    __param(0, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AuthSessionController.prototype, "me", null);
__decorate([
    (0, common_1.Post)('logout-all'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, auth_1.CurrentUser)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthSessionController.prototype, "logoutAll", null);
__decorate([
    (0, common_1.Post)('change-password'),
    (0, common_1.HttpCode)(200),
    (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 60_000 } }),
    __param(0, (0, auth_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, ChangePasswordDto, Object]),
    __metadata("design:returntype", Promise)
], AuthSessionController.prototype, "change", null);
__decorate([
    (0, common_1.Get)('socket-token'),
    __param(0, (0, auth_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthSessionController.prototype, "socket", null);
exports.AuthSessionController = AuthSessionController = __decorate([
    (0, swagger_1.ApiTags)('admin/auth'),
    (0, auth_1.AdminArea)(),
    (0, common_1.Controller)('admin/auth'),
    __metadata("design:paramtypes", [AuthService])
], AuthSessionController);
let AuthModule = class AuthModule {
};
exports.AuthModule = AuthModule;
exports.AuthModule = AuthModule = __decorate([
    (0, common_1.Module)({
        imports: [jwt_1.JwtModule.register({ global: true })],
        providers: [AuthService],
        controllers: [AuthController, AuthSessionController],
        exports: [AuthService],
    })
], AuthModule);
//# sourceMappingURL=auth.service.js.map