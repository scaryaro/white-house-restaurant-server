import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma, Role } from '@prisma/client';
import { AdminArea, Roles } from '../common/auth';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}
  log(actorId: string | null, action: string, entity: string, entityId?: string | null, diff?: Prisma.InputJsonValue) {
    return this.prisma.auditLog
      .create({ data: { actorId, action, entity, entityId: entityId ?? null, diff } })
      .catch(() => undefined);
  }
}

@ApiTags('admin/audit')
@AdminArea()
@Controller('admin/audit')
export class AuditController {
  constructor(private prisma: PrismaService) {}
  @Get()
  @Roles(Role.OWNER, Role.MANAGER)
  async list(@Query('page') page = '1', @Query('entity') entity?: string) {
    const take = 50;
    const skip = (Math.max(1, Number(page) || 1) - 1) * take;
    const where: Prisma.AuditLogWhereInput = entity ? { entity } : {};
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip, include: { actor: { select: { name: true, role: true } } } }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { rows, total, page: Number(page) || 1, pageSize: take };
  }
}

@Module({ providers: [AuditService], controllers: [AuditController], exports: [AuditService] })
export class AuditModule {}
