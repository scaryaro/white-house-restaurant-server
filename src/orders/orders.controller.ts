import {
  BadRequestException, Body, Controller, Get, HttpCode, Param, Patch, Post, Query, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { OrderStatus, Role } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength, validate } from 'class-validator';
import { AdminArea, AuthUser, CurrentUser, Roles } from '../common/auth';
import { MAX_PROOF_BYTES } from '../config';
import { CreateOrderDto } from './orders.dto';
import { OrdersService } from './orders.service';

const upload = () => FileInterceptor('proof', { limits: { fileSize: MAX_PROOF_BYTES, files: 1, fields: 4 } });

class StatusDto {
  @IsIn(['PREPARING', 'READY', 'COMPLETED', 'CANCELLED']) status: OrderStatus;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}
class ReasonDto { @IsString() @MaxLength(300) reason: string; }
class NotesDto { @IsString() @MaxLength(1000) internalNotes: string; }
class CancellationRequestDto {
  @IsString() @MaxLength(30) phone: string;
  @IsString() @MinLength(3) @MaxLength(300) reason: string;
}
class CancellationResolutionDto {
  @IsBoolean() approved: boolean;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

@ApiTags('orders')
@Controller('orders')
export class OrdersController {
  constructor(private orders: OrdersService) {}

  @Post() @ApiConsumes('multipart/form-data') @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @UseInterceptors(upload())
  async create(@Body('payload') payload: string, @UploadedFile() proof?: Express.Multer.File) {
    let raw: unknown;
    try { raw = JSON.parse(payload); } catch { throw new BadRequestException('Invalid order payload'); }
    const dto = plainToInstance(CreateOrderDto, raw);
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length) throw new BadRequestException(errors.flatMap((e) => Object.values(e.constraints || {})).slice(0, 3).join('. '));
    return this.orders.create(dto, proof);
  }

  @Get('track') @Throttle({ default: { limit: 12, ttl: 60_000 } })
  track(@Query('code') code: string, @Query('phone') phone: string) { return this.orders.track(code, phone); }

  @Post(':code/proof') @HttpCode(200) @ApiConsumes('multipart/form-data') @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseInterceptors(upload())
  reupload(@Param('code') code: string, @Body('phone') phone: string, @UploadedFile() proof?: Express.Multer.File) {
    return this.orders.reuploadProof(code, phone, proof);
  }

  @Post(':code/cancellation-request') @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 60_000 } })
  requestCancellation(@Param('code') code: string, @Body() dto: CancellationRequestDto) {
    return this.orders.requestCancellation(code, dto.phone, dto.reason);
  }
}

@ApiTags('admin/orders')
@AdminArea()
@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private orders: OrdersService) {}
  @Get() list(@Query() q: { status?: string; q?: string; from?: string; to?: string; take?: string }) { return this.orders.list(q); }
  @Get(':id') detail(@Param('id') id: string) { return this.orders.detail(id); }

  @Post(':id/payment/approve') @HttpCode(200) @Roles(Role.OWNER, Role.MANAGER)
  approve(@Param('id') id: string, @CurrentUser() u: AuthUser) { return this.orders.approvePayment(id, u); }
  @Post(':id/payment/reject') @HttpCode(200) @Roles(Role.OWNER, Role.MANAGER)
  reject(@Param('id') id: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser) { return this.orders.rejectPayment(id, dto.reason, u); }
  @Post(':id/cancellation/resolve') @HttpCode(200) @Roles(Role.OWNER, Role.MANAGER)
  resolveCancellation(@Param('id') id: string, @Body() dto: CancellationResolutionDto, @CurrentUser() u: AuthUser) {
    return this.orders.resolveCancellation(id, dto.approved, dto.reason, u);
  }
  @Patch(':id/status')
  status(@Param('id') id: string, @Body() dto: StatusDto, @CurrentUser() u: AuthUser) { return this.orders.changeStatus(id, dto.status, dto.reason, u); }
  @Patch(':id/notes')
  notes(@Param('id') id: string, @Body() dto: NotesDto, @CurrentUser() u: AuthUser) { return this.orders.setNotes(id, dto.internalNotes, u); }
}
