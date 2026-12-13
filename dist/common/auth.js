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
exports.AdminArea = exports.AdminGuard = exports.CsrfGuard = exports.CurrentUser = exports.Roles = exports.REFRESH_COOKIE = exports.ACCESS_COOKIE = exports.ROLES_KEY = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const jwt_1 = require("@nestjs/jwt");
const swagger_1 = require("@nestjs/swagger");
const config_1 = require("../config");
const prisma_service_1 = require("../prisma/prisma.service");
exports.ROLES_KEY = 'roles';
exports.ACCESS_COOKIE = 'wh_access';
exports.REFRESH_COOKIE = 'wh_refresh';
const Roles = (...roles) => (0, common_1.SetMetadata)(exports.ROLES_KEY, roles);
exports.Roles = Roles;
exports.CurrentUser = (0, common_1.createParamDecorator)((_, ctx) => ctx.switchToHttp().getRequest().user);
let CsrfGuard = class CsrfGuard {
    canActivate(ctx) {
        const req = ctx.switchToHttp().getRequest();
        if (['GET', 'HEAD', 'OPTIONS'].includes(req.method))
            return true;
        if (req.headers['x-requested-with'] !== 'whitehouse')
            throw new common_1.ForbiddenException('Missing CSRF header');
        const origin = req.headers.origin;
        if (origin && !(0, config_1.allowedOrigins)().includes(origin))
            throw new common_1.ForbiddenException('Origin not allowed');
        return true;
    }
};
exports.CsrfGuard = CsrfGuard;
exports.CsrfGuard = CsrfGuard = __decorate([
    (0, common_1.Injectable)()
], CsrfGuard);
let AdminGuard = class AdminGuard {
    jwt;
    prisma;
    reflector;
    constructor(jwt, prisma, reflector) {
        this.jwt = jwt;
        this.prisma = prisma;
        this.reflector = reflector;
    }
    async canActivate(ctx) {
        const req = ctx.switchToHttp().getRequest();
        const token = req.cookies?.[exports.ACCESS_COOKIE];
        if (!token)
            throw new common_1.UnauthorizedException('Not signed in');
        let sub;
        try {
            sub = (await this.jwt.verifyAsync(token, { secret: (0, config_1.secret)('JWT_ACCESS_SECRET') })).sub;
        }
        catch {
            throw new common_1.UnauthorizedException('Session expired');
        }
        const user = await this.prisma.adminUser.findUnique({
            where: { id: sub }, select: { id: true, name: true, email: true, role: true, isActive: true },
        });
        if (!user || !user.isActive)
            throw new common_1.UnauthorizedException('Account disabled');
        const roles = this.reflector.getAllAndOverride(exports.ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
        if (roles?.length && !roles.includes(user.role))
            throw new common_1.ForbiddenException('You do not have permission to do that');
        req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
        return true;
    }
};
exports.AdminGuard = AdminGuard;
exports.AdminGuard = AdminGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [jwt_1.JwtService, prisma_service_1.PrismaService, core_1.Reflector])
], AdminGuard);
const AdminArea = () => (0, common_1.applyDecorators)((0, common_1.UseGuards)(CsrfGuard, AdminGuard), (0, swagger_1.ApiCookieAuth)());
exports.AdminArea = AdminArea;
//# sourceMappingURL=auth.js.map