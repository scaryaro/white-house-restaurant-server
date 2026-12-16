import {
  applyDecorators, CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable,
  Logger, SetMetadata, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ApiCookieAuth } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { allowedOrigins, secret } from '../config';
import { PrismaService } from '../prisma/prisma.service';

export interface AuthUser { id: string; name: string; email: string; role: Role }
export const ROLES_KEY = 'roles';
export const ACCESS_COOKIE = 'wh_access';
export const REFRESH_COOKIE = 'wh_refresh';

/** Restrict a handler to the given roles. Without it, any active admin may call it. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser =>
  ctx.switchToHttp().getRequest().user);

const csrfLogger = new Logger('CsrfGuard');

/** State-changing admin calls must carry a custom header (blocks cross-site form posts) and a trusted Origin. */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
    if (req.headers['x-requested-with'] !== 'whitehouse') throw new ForbiddenException('Missing CSRF header');
    const origin = req.headers.origin as string | undefined;
    if (origin && !allowedOrigins().includes(origin)) {
      csrfLogger.warn(`Origin not allowed: ${origin}`);
      throw new ForbiddenException('Origin not allowed');
    }
    return true;
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private jwt: JwtService, private prisma: PrismaService, private reflector: Reflector) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const token = req.cookies?.[ACCESS_COOKIE];
    if (!token) throw new UnauthorizedException('Not signed in');
    let sub: string;
    try {
      sub = (await this.jwt.verifyAsync(token, { secret: secret('JWT_ACCESS_SECRET') })).sub;
    } catch {
      throw new UnauthorizedException('Session expired');
    }
    const user = await this.prisma.adminUser.findUnique({
      where: { id: sub }, select: { id: true, name: true, email: true, role: true, isActive: true },
    });
    if (!user || !user.isActive) throw new UnauthorizedException('Account disabled');
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length && !roles.includes(user.role)) throw new ForbiddenException('You do not have permission to do that');
    req.user = { id: user.id, name: user.name, email: user.email, role: user.role } as AuthUser;
    return true;
  }
}

/** Class decorator for every admin controller. */
export const AdminArea = () => applyDecorators(UseGuards(CsrfGuard, AdminGuard), ApiCookieAuth());
