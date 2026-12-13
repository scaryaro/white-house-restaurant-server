import {
  Body, Controller, Get, HttpCode, HttpException, Injectable, Module, Post, Req, Res, UnauthorizedException,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import * as argon2 from 'argon2';
import { randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { Request, Response } from 'express';
import { cookieOpts, secret } from '../config';
import { ACCESS_COOKIE, AdminArea, AuthUser, CsrfGuard, CurrentUser, REFRESH_COOKIE } from '../common/auth';
import { sha256 } from '../common/util';
import { PrismaService } from '../prisma/prisma.service';
import { UseGuards } from '@nestjs/common';

const ACCESS_TTL_S = 15 * 60;
const REFRESH_TTL_MS = 7 * 24 * 3600 * 1000;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
// OWASP baseline (m=19 MiB, t=2, p=1). The argon2 defaults (64 MiB, t=3, p=4) are four
// times heavier and can take many seconds on a small VPS or a busy dev machine.
const HASH_OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
let dummyHash: Promise<string> | undefined;

export class LoginDto {
  @IsEmail() @MaxLength(160) email: string;
  @IsString() @MinLength(1) @MaxLength(200) password: string;
}
export class ChangePasswordDto {
  @IsString() @MaxLength(200) currentPassword: string;
  @IsString() @MinLength(10) @MaxLength(200) newPassword: string;
}

export const hashPassword = (pw: string) => argon2.hash(pw, HASH_OPTS);

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private jwt: JwtService) {}

  private publicUser(u: { id: string; name: string; email: string; role: AuthUser['role'] }) {
    return { id: u.id, name: u.name, email: u.email, role: u.role };
  }

  async login(emailRaw: string, password: string, ua?: string) {
    const email = emailRaw.toLowerCase().trim();
    const user = await this.prisma.adminUser.findUnique({ where: { email } });
    dummyHash ??= hashPassword('not-a-real-password');
    const ok = await argon2.verify(user?.passwordHash ?? (await dummyHash), password).catch(() => false);

    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpException('Too many failed attempts. Try again in a few minutes.', 429);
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
      throw new UnauthorizedException('Invalid email or password');
    }
    // Upgrade hashes created with older, heavier parameters now that we know the password.
    const stale = (() => { try { return argon2.needsRehash(user.passwordHash, HASH_OPTS); } catch { return false; } })();
    await this.prisma.adminUser.update({
      where: { id: user.id },
      data: {
        failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date(),
        ...(stale ? { passwordHash: await hashPassword(password) } : {}),
      },
    });
    this.prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 86400000) } } }).catch(() => undefined);
    return { user: this.publicUser(user), ...(await this.issue(user.id, user.role, ua)) };
  }

  private async issue(userId: string, role: string, ua?: string) {
    const id = randomUUID();
    const raw = randomBytes(32).toString('base64url');
    await this.prisma.refreshToken.create({
      data: { id, userId, tokenHash: sha256(raw), userAgent: ua?.slice(0, 200), expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
    });
    const access = await this.jwt.signAsync({ sub: userId, role }, { secret: secret('JWT_ACCESS_SECRET'), expiresIn: ACCESS_TTL_S });
    return { access, refresh: `${id}.${raw}` };
  }

  /** Rotating refresh tokens with reuse detection. */
  async refresh(cookie: string | undefined, ua?: string) {
    if (!cookie || !cookie.includes('.')) throw new UnauthorizedException();
    const [id, raw] = [cookie.slice(0, cookie.indexOf('.')), cookie.slice(cookie.indexOf('.') + 1)];
    const token = await this.prisma.refreshToken.findUnique({ where: { id }, include: { user: true } });
    if (!token) throw new UnauthorizedException();
    const a = Buffer.from(sha256(raw));
    const b = Buffer.from(token.tokenHash);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException();
    if (token.revokedAt) {
      await this.prisma.refreshToken.updateMany({ where: { userId: token.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException('Session revoked');
    }
    if (token.expiresAt < new Date() || !token.user.isActive) throw new UnauthorizedException();
    const claimed = await this.prisma.refreshToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (claimed.count === 0) throw new UnauthorizedException();
    return { user: this.publicUser(token.user), ...(await this.issue(token.userId, token.user.role, ua)) };
  }

  async logout(cookie?: string) {
    const id = cookie?.split('.')[0];
    if (id) await this.prisma.refreshToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
  }
  logoutAll(userId: string) {
    return this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async changePassword(userId: string, current: string, next: string) {
    const user = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: userId } });
    if (!(await argon2.verify(user.passwordHash, current).catch(() => false))) throw new UnauthorizedException('Current password is incorrect');
    await this.prisma.adminUser.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next) } });
    await this.logoutAll(userId);
  }

  socketToken(userId: string) {
    return this.jwt.signAsync({ sub: userId, typ: 'socket' }, { secret: secret('JWT_SOCKET_SECRET'), expiresIn: 60 });
  }
}

function setCookies(res: Response, access: string, refresh: string) {
  const o = cookieOpts();
  res.cookie(ACCESS_COOKIE, access, { ...o, path: '/', maxAge: ACCESS_TTL_S * 1000 });
  res.cookie(REFRESH_COOKIE, refresh, { ...o, path: '/api/v1/admin/auth', maxAge: REFRESH_TTL_MS });
}
function clearCookies(res: Response) {
  const o = cookieOpts();
  res.clearCookie(ACCESS_COOKIE, { ...o, path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...o, path: '/api/v1/admin/auth' });
}

@ApiTags('admin/auth')
@Controller('admin/auth')
@UseGuards(CsrfGuard)
export class AuthController {
  constructor(private auth: AuthService) {}

  @Post('login') @HttpCode(200) @Throttle({ default: { limit: 8, ttl: 60_000 } })
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.login(dto.email, dto.password, req.headers['user-agent']);
    setCookies(res, r.access, r.refresh);
    return { user: r.user };
  }

  @Post('refresh') @HttpCode(200) @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const r = await this.auth.refresh(req.cookies?.[REFRESH_COOKIE], req.headers['user-agent']);
      setCookies(res, r.access, r.refresh);
      return { user: r.user };
    } catch (e) {
      clearCookies(res);
      throw e;
    }
  }

  @Post('logout') @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    clearCookies(res);
    return { ok: true };
  }
}

@ApiTags('admin/auth')
@AdminArea()
@Controller('admin/auth')
export class AuthSessionController {
  constructor(private auth: AuthService) {}
  @Get('me') me(@CurrentUser() user: AuthUser) { return { user }; }

  @Post('logout-all') @HttpCode(200)
  async logoutAll(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.auth.logoutAll(user.id);
    clearCookies(res);
    return { ok: true };
  }

  @Post('change-password') @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async change(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto, @Res({ passthrough: true }) res: Response) {
    await this.auth.changePassword(user.id, dto.currentPassword, dto.newPassword);
    clearCookies(res);
    return { ok: true };
  }

  @Get('socket-token') async socket(@CurrentUser() user: AuthUser) { return { token: await this.auth.socketToken(user.id) }; }
}

@Module({
  imports: [JwtModule.register({ global: true })],
  providers: [AuthService],
  controllers: [AuthController, AuthSessionController],
  exports: [AuthService],
})
export class AuthModule {}
