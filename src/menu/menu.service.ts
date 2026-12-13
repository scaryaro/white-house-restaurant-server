import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, Patch, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { randomUUID } from 'crypto';
import sharp from 'sharp';
import { AuditModule, AuditService } from '../audit/audit.service';
import { AdminArea, AuthUser, CurrentUser, Roles } from '../common/auth';
import { slugify } from '../common/util';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { detectMime } from '../orders/proof';

const TAGS = ['veg', 'spicy', 'popular', 'new', 'chef'];

class ChoiceDto {
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsInt() @Min(-10_000_000) @Max(10_000_000) priceDeltaMinor: number;
}
class GroupDto {
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsBoolean() required: boolean;
  @IsInt() @Min(0) @Max(20) minSelect: number;
  @IsInt() @Min(1) @Max(20) maxSelect: number;
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => ChoiceDto) choices: ChoiceDto[];
}
export class ItemDto {
  @IsString() categoryId: string;
  @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsString() @MaxLength(600) description: string;
  @IsInt() @Min(0) @Max(100_000_000) priceMinor: number;
  @IsOptional() @IsString() @MaxLength(500) imageUrl?: string | null;
  @IsBoolean() isAvailable: boolean;
  @IsBoolean() isFeatured: boolean;
  @IsArray() @IsIn(TAGS, { each: true }) tags: string[];
  @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => GroupDto) optionGroups: GroupDto[];
}
export class CategoryDto {
  @IsString() @MinLength(2) @MaxLength(60) name: string;
  @IsBoolean() isActive: boolean;
}
class ReorderDto { @IsArray() @IsString({ each: true }) ids: string[]; }
class BulkDto {
  @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) ids: string[];
  @IsIn(['available', 'unavailable', 'feature', 'unfeature', 'delete', 'move']) action: string;
  @IsOptional() @IsString() categoryId?: string;
}

const itemInclude = { optionGroups: { orderBy: { sortOrder: 'asc' as const }, include: { choices: { orderBy: { sortOrder: 'asc' as const } } } } };

@Injectable()
export class MenuService {
  constructor(private prisma: PrismaService, private audit: AuditService, private storage: StorageService) {}

  publicMenu() {
    return this.prisma.category.findMany({
      where: { isActive: true }, orderBy: { sortOrder: 'asc' },
      include: { items: { orderBy: { sortOrder: 'asc' }, include: itemInclude } },
    });
  }
  adminMenu() {
    return this.prisma.category.findMany({
      orderBy: { sortOrder: 'asc' }, include: { items: { orderBy: { sortOrder: 'asc' }, include: itemInclude } },
    });
  }

  private async uniqueSlug(table: 'category' | 'menuItem', base: string, exceptId?: string) {
    let slug = slugify(base);
    for (let i = 2; ; i++) {
      const found = await (this.prisma[table] as any).findUnique({ where: { slug } });
      if (!found || found.id === exceptId) return slug;
      slug = `${slugify(base)}-${i}`;
    }
  }

  private validateGroups(groups: GroupDto[]) {
    for (const g of groups) {
      if (g.minSelect > g.maxSelect) throw new BadRequestException(`"${g.name}": minimum cannot exceed maximum`);
      if (g.choices.length === 0) throw new BadRequestException(`"${g.name}" needs at least one choice`);
      if (g.maxSelect > g.choices.length) throw new BadRequestException(`"${g.name}": maximum exceeds the number of choices`);
    }
  }
  private groupsData(groups: GroupDto[]) {
    return groups.map((g, gi) => ({
      name: g.name, required: g.required, minSelect: g.minSelect, maxSelect: g.maxSelect, sortOrder: gi,
      choices: { create: g.choices.map((c, ci) => ({ name: c.name, priceDeltaMinor: c.priceDeltaMinor, sortOrder: ci })) },
    }));
  }

  async createCategory(dto: CategoryDto, actor: AuthUser) {
    const max = await this.prisma.category.aggregate({ _max: { sortOrder: true } });
    const c = await this.prisma.category.create({
      data: { name: dto.name, isActive: dto.isActive, slug: await this.uniqueSlug('category', dto.name), sortOrder: (max._max.sortOrder ?? -1) + 1 },
    });
    await this.audit.log(actor.id, 'category.create', 'Category', c.id, { name: c.name });
    return c;
  }
  async updateCategory(id: string, dto: CategoryDto, actor: AuthUser) {
    const c = await this.prisma.category.update({ where: { id }, data: { name: dto.name, isActive: dto.isActive } }).catch(() => null);
    if (!c) throw new NotFoundException();
    await this.audit.log(actor.id, 'category.update', 'Category', id, dto as never);
    return c;
  }
  async deleteCategory(id: string, actor: AuthUser) {
    const n = await this.prisma.menuItem.count({ where: { categoryId: id } });
    if (n) throw new BadRequestException('Move or delete the items in this category first');
    await this.prisma.category.delete({ where: { id } }).catch(() => { throw new NotFoundException(); });
    await this.audit.log(actor.id, 'category.delete', 'Category', id);
  }
  async reorderCategories(ids: string[]) {
    await this.prisma.$transaction(ids.map((id, i) => this.prisma.category.update({ where: { id }, data: { sortOrder: i } })));
    return { ok: true };
  }
  async reorderItems(ids: string[]) {
    await this.prisma.$transaction(ids.map((id, i) => this.prisma.menuItem.update({ where: { id }, data: { sortOrder: i } })));
    return { ok: true };
  }

  async createItem(dto: ItemDto, actor: AuthUser) {
    this.validateGroups(dto.optionGroups);
    if (!(await this.prisma.category.findUnique({ where: { id: dto.categoryId } }))) throw new BadRequestException('Unknown category');
    const max = await this.prisma.menuItem.aggregate({ where: { categoryId: dto.categoryId }, _max: { sortOrder: true } });
    const item = await this.prisma.menuItem.create({
      data: {
        categoryId: dto.categoryId, name: dto.name, slug: await this.uniqueSlug('menuItem', dto.name), description: dto.description,
        priceMinor: dto.priceMinor, imageUrl: dto.imageUrl || null, isAvailable: dto.isAvailable, isFeatured: dto.isFeatured,
        tags: dto.tags, sortOrder: (max._max.sortOrder ?? -1) + 1, optionGroups: { create: this.groupsData(dto.optionGroups) },
      },
      include: itemInclude,
    });
    await this.audit.log(actor.id, 'item.create', 'MenuItem', item.id, { name: item.name, priceMinor: item.priceMinor });
    return item;
  }

  async updateItem(id: string, dto: ItemDto, actor: AuthUser) {
    this.validateGroups(dto.optionGroups);
    const existing = await this.prisma.menuItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException();
    const item = await this.prisma.$transaction(async (tx) => {
      await tx.optionGroup.deleteMany({ where: { menuItemId: id } });
      return tx.menuItem.update({
        where: { id },
        data: {
          categoryId: dto.categoryId, name: dto.name, description: dto.description, priceMinor: dto.priceMinor,
          imageUrl: dto.imageUrl || null, isAvailable: dto.isAvailable, isFeatured: dto.isFeatured, tags: dto.tags,
          optionGroups: { create: this.groupsData(dto.optionGroups) },
        },
        include: itemInclude,
      });
    });
    if (existing.priceMinor !== dto.priceMinor) {
      await this.audit.log(actor.id, 'item.price_change', 'MenuItem', id, { name: dto.name, from: existing.priceMinor, to: dto.priceMinor });
    } else await this.audit.log(actor.id, 'item.update', 'MenuItem', id, { name: dto.name });
    return item;
  }

  async setAvailability(id: string, isAvailable: boolean, actor: AuthUser) {
    const item = await this.prisma.menuItem.update({ where: { id }, data: { isAvailable } }).catch(() => null);
    if (!item) throw new NotFoundException();
    await this.audit.log(actor.id, 'item.availability', 'MenuItem', id, { isAvailable });
    return item;
  }

  async deleteItem(id: string, actor: AuthUser) {
    await this.prisma.menuItem.delete({ where: { id } }).catch(() => { throw new NotFoundException(); });
    await this.audit.log(actor.id, 'item.delete', 'MenuItem', id);
  }

  async bulk(dto: BulkDto, actor: AuthUser) {
    const where = { id: { in: dto.ids } };
    if (dto.action === 'available' || dto.action === 'unavailable')
      await this.prisma.menuItem.updateMany({ where, data: { isAvailable: dto.action === 'available' } });
    else if (dto.action === 'feature' || dto.action === 'unfeature')
      await this.prisma.menuItem.updateMany({ where, data: { isFeatured: dto.action === 'feature' } });
    else if (dto.action === 'delete') await this.prisma.menuItem.deleteMany({ where });
    else if (dto.action === 'move') {
      if (!dto.categoryId || !(await this.prisma.category.findUnique({ where: { id: dto.categoryId } }))) throw new BadRequestException('Choose a category');
      await this.prisma.menuItem.updateMany({ where, data: { categoryId: dto.categoryId } });
    }
    await this.audit.log(actor.id, `item.bulk.${dto.action}`, 'MenuItem', null, { ids: dto.ids });
    return { ok: true, count: dto.ids.length };
  }

  /** Resize + convert to WebP, store publicly. Used for menu photos and brand images. */
  async uploadImage(file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('No file');
    const mime = detectMime(file.buffer);
    if (!mime || mime === 'application/pdf') throw new BadRequestException('Upload a JPG, PNG or WEBP image');
    const out = await sharp(file.buffer, { limitInputPixels: 60_000_000 })
      .rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toBuffer();
    const url = await this.storage.driver.putPublic(`menu/${randomUUID()}.webp`, out, 'image/webp');
    return { url };
  }
}

@ApiTags('menu')
@Controller('menu')
export class PublicMenuController {
  constructor(private menu: MenuService) {}
  @Get() list() { return this.menu.publicMenu(); }
}

@ApiTags('admin/menu')
@AdminArea()
@Controller('admin/menu')
export class AdminMenuController {
  constructor(private menu: MenuService) {}
  @Get() list() { return this.menu.adminMenu(); }

  @Post('categories') @Roles(Role.OWNER, Role.MANAGER)
  createCategory(@Body() dto: CategoryDto, @CurrentUser() u: AuthUser) { return this.menu.createCategory(dto, u); }
  @Put('categories/reorder') @Roles(Role.OWNER, Role.MANAGER)
  reorderCategories(@Body() dto: ReorderDto) { return this.menu.reorderCategories(dto.ids); }
  @Put('categories/:id') @Roles(Role.OWNER, Role.MANAGER)
  updateCategory(@Param('id') id: string, @Body() dto: CategoryDto, @CurrentUser() u: AuthUser) { return this.menu.updateCategory(id, dto, u); }
  @Delete('categories/:id') @HttpCode(204) @Roles(Role.OWNER, Role.MANAGER)
  deleteCategory(@Param('id') id: string, @CurrentUser() u: AuthUser) { return this.menu.deleteCategory(id, u); }

  @Post('items') @Roles(Role.OWNER, Role.MANAGER)
  createItem(@Body() dto: ItemDto, @CurrentUser() u: AuthUser) { return this.menu.createItem(dto, u); }
  @Put('items/reorder') @Roles(Role.OWNER, Role.MANAGER)
  reorderItems(@Body() dto: ReorderDto) { return this.menu.reorderItems(dto.ids); }
  @Post('items/bulk') @HttpCode(200) @Roles(Role.OWNER, Role.MANAGER)
  bulk(@Body() dto: BulkDto, @CurrentUser() u: AuthUser) { return this.menu.bulk(dto, u); }
  @Put('items/:id') @Roles(Role.OWNER, Role.MANAGER)
  updateItem(@Param('id') id: string, @Body() dto: ItemDto, @CurrentUser() u: AuthUser) { return this.menu.updateItem(id, dto, u); }
  @Patch('items/:id/availability') // kitchen staff can mark items sold out
  availability(@Param('id') id: string, @Body() body: { isAvailable: boolean }, @CurrentUser() u: AuthUser) {
    return this.menu.setAvailability(id, !!body.isAvailable, u);
  }
  @Delete('items/:id') @HttpCode(204) @Roles(Role.OWNER, Role.MANAGER)
  deleteItem(@Param('id') id: string, @CurrentUser() u: AuthUser) { return this.menu.deleteItem(id, u); }

  @Post('upload') @HttpCode(200) @Roles(Role.OWNER, Role.MANAGER) @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024, files: 1 } }))
  upload(@UploadedFile() file: Express.Multer.File) { return this.menu.uploadImage(file); }
}

@Module({
  imports: [AuditModule],
  providers: [MenuService],
  controllers: [PublicMenuController, AdminMenuController],
  exports: [MenuService],
})
export class MenuModule {}
