import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { IsBoolean, IsEmail, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { randomBytes } from 'crypto';
import { AuditModule, AuditService } from '../audit/audit.service';
import { hashPassword } from '../auth/auth.service';
import { AdminArea, AuthUser, CurrentUser, Roles } from '../common/auth';
import { PrismaService } from '../prisma/prisma.service';

class CreateStaffDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsEmail() @MaxLength(160) email: string;
  @IsEnum(Role) role: Role;
}
class UpdateStaffDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsEnum(Role) role?: Role;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

const tempPassword = () => `${randomBytes(9).toString('base64url')}#${Math.floor(10 + Math.random() * 89)}`;
const select = { id: true, name: true, email: true, role: true, isActive: true, lastLoginAt: true, createdAt: true } as const;

@Injectable()
export class StaffService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}
  list() { return this.prisma.adminUser.findMany({ select, orderBy: { createdAt: 'asc' } }); }

  async create(dto: CreateStaffDto, actor: AuthUser) {
    const email = dto.email.toLowerCase().trim();
    if (await this.prisma.adminUser.findUnique({ where: { email } })) throw new BadRequestException('That email already has an account');
    const password = tempPassword();
    const u = await this.prisma.adminUser.create({ data: { name: dto.name.trim(), email, role: dto.role, passwordHash: await hashPassword(password) }, select });
    await this.audit.log(actor.id, 'staff.create', 'AdminUser', u.id, { email, role: dto.role });
    return { user: u, temporaryPassword: password }; // shown once; there is no email service
  }

  async update(id: string, dto: UpdateStaffDto, actor: AuthUser) {
    const target = await this.prisma.adminUser.findUnique({ where: { id } });
    if (!target) throw new NotFoundException();
    const losingOwner = target.role === 'OWNER' && ((dto.role && dto.role !== 'OWNER') || dto.isActive === false);
    if (losingOwner) {
      if (id === actor.id) throw new BadRequestException('You cannot demote or deactivate yourself');
      const owners = await this.prisma.adminUser.count({ where: { role: 'OWNER', isActive: true } });
      if (owners <= 1) throw new BadRequestException('There must be at least one active owner');
    }
    if (id === actor.id && dto.isActive === false) throw new BadRequestException('You cannot deactivate yourself');
    const u = await this.prisma.adminUser.update({ where: { id }, data: dto, select });
    if (dto.isActive === false || dto.role) await this.prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log(actor.id, 'staff.update', 'AdminUser', id, dto as never);
    return u;
  }

  async resetPassword(id: string, actor: AuthUser) {
    if (!(await this.prisma.adminUser.findUnique({ where: { id } }))) throw new NotFoundException();
    const password = tempPassword();
    await this.prisma.adminUser.update({ where: { id }, data: { passwordHash: await hashPassword(password), failedAttempts: 0, lockedUntil: null } });
    await this.prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log(actor.id, 'staff.reset_password', 'AdminUser', id);
    return { temporaryPassword: password };
  }
}

@ApiTags('admin/staff')
@AdminArea()
@Roles(Role.OWNER)
@Controller('admin/staff')
export class StaffController {
  constructor(private staff: StaffService) {}
  @Get() list() { return this.staff.list(); }
  @Post() create(@Body() dto: CreateStaffDto, @CurrentUser() u: AuthUser) { return this.staff.create(dto, u); }
  @Patch(':id') update(@Param('id') id: string, @Body() dto: UpdateStaffDto, @CurrentUser() u: AuthUser) { return this.staff.update(id, dto, u); }
  @Post(':id/reset-password') @HttpCode(200) reset(@Param('id') id: string, @CurrentUser() u: AuthUser) { return this.staff.resetPassword(id, u); }
}

@Module({ imports: [AuditModule], providers: [StaffService], controllers: [StaffController] })
export class StaffModule {}
