import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module,
  NotFoundException, Param, Patch, Post, Query, UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { IsString, MaxLength } from 'class-validator';
import { randomUUID } from 'crypto';
import sharp from 'sharp';
import { AuditModule, AuditService } from '../audit/audit.service';
import { AdminArea, AuthUser, CurrentUser, Roles } from '../common/auth';
import { PrismaService } from '../prisma/prisma.service';
import { publicStorageKey, StorageService } from '../storage/storage.service';

const IMAGE_LIMIT = 10 * 1024 * 1024;
const VIDEO_LIMIT = 8 * 1024 * 1024;
const IMAGE_WIDTHS = [800, 1600, 2400] as const;
const VIDEO_EXTENSIONS: Record<'video/mp4' | 'video/webm', string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

export type MediaKind = 'IMAGE' | 'VIDEO';
export type MediaMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4' | 'video/webm';

export function detectMediaMime(buffer: Buffer): MediaMime | null {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') return 'video/mp4';
  if (
    buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) &&
    buffer.subarray(0, Math.min(buffer.length, 64 * 1024)).toString('latin1').toLowerCase().includes('webm')
  ) return 'video/webm';
  return null;
}

function assertSupportedFile(buffer: Buffer): MediaMime {
  const mime = detectMediaMime(buffer);
  if (!mime) {
    const header = buffer?.subarray(0, 512).toString('utf8').replace(/^\uFEFF/, '').trimStart().toLowerCase();
    if (header?.startsWith('<svg') || (header?.startsWith('<?xml') && header.includes('<svg'))) {
      throw new BadRequestException('SVG files are not supported. Upload a JPG, PNG, WEBP, MP4 or WebM file.');
    }
    throw new BadRequestException('Unsupported file. Upload a JPG, PNG, WEBP, MP4 or WebM file.');
  }
  const limit = mime.startsWith('image/') ? IMAGE_LIMIT : VIDEO_LIMIT;
  if (buffer.length > limit) {
    throw new BadRequestException(`${mime.startsWith('image/') ? 'Image' : 'Video'} files must be ${mime.startsWith('image/') ? '10' : '8'} MB or smaller.`);
  }
  return mime;
}

type Usage = { type: 'category' | 'menu item' | 'setting'; name: string; path?: string };

class UpdateMediaAltDto {
  @IsString() @MaxLength(500) alt: string;
}

@Injectable()
export class MediaService {
  constructor(private prisma: PrismaService, private storage: StorageService, private audit: AuditService) {}

  async list(kind?: string, q?: string, pageValue = '1') {
    if (kind && kind !== 'IMAGE' && kind !== 'VIDEO') throw new BadRequestException('kind must be IMAGE or VIDEO');
    const page = Math.max(1, Math.floor(Number(pageValue) || 1));
    const take = 40;
    const where = {
      ...(kind ? { kind } : {}),
      ...(q?.trim() ? { OR: [
        { alt: { contains: q.trim(), mode: 'insensitive' as const } },
        { url: { contains: q.trim(), mode: 'insensitive' as const } },
      ] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.mediaAsset.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip: (page - 1) * take }),
      this.prisma.mediaAsset.count({ where }),
    ]);
    return { rows, total, page, pageSize: take };
  }

  async upload(files: Express.Multer.File[], actor: AuthUser) {
    if (!files?.length) throw new BadRequestException('Upload at least one file');
    if (files.length > 10) throw new BadRequestException('Upload no more than 10 files at once');
    const prepared = files.map((file) => {
      if (!file?.buffer) throw new BadRequestException('Uploaded file data is missing');
      return { file, mime: assertSupportedFile(file.buffer) };
    });
    const assets = [];
    for (const entry of prepared) {
      assets.push(await this.store(entry.file, entry.mime, actor));
    }
    return assets;
  }

  private async store(file: Express.Multer.File, mime: MediaMime, actor: AuthUser) {
    if (mime === 'video/mp4' || mime === 'video/webm') {
      const key = `media/${randomUUID()}.${VIDEO_EXTENSIONS[mime]}`;
      const url = await this.storage.driver.putPublic(key, file.buffer, mime);
      try {
        const asset = await this.prisma.mediaAsset.create({
          data: {
            kind: 'VIDEO', url, srcSet: {}, width: 0, height: 0,
            alt: '', sizeBytes: file.buffer.length, createdById: actor.id,
          },
        });
        await this.audit.log(actor.id, 'media.create', 'MediaAsset', asset.id, { kind: 'VIDEO', sizeBytes: file.buffer.length });
        return asset;
      } catch (error) {
        await this.storage.driver.deletePublic(key);
        throw error;
      }
    }

    let prepared: {
      buffers: Map<number, Buffer>;
      dimensions: { width: number; height: number };
      dominantColor: string;
      blur: Buffer;
    };
    try {
      const metadata = await sharp(file.buffer, { limitInputPixels: 60_000_000, failOn: 'error' }).rotate().metadata();
      if (!metadata.width || !metadata.height) throw new Error('Image dimensions are missing');
      const stats = await sharp(file.buffer, { limitInputPixels: 60_000_000, failOn: 'error' }).stats();
      const dominantColor = `#${[stats.dominant.r, stats.dominant.g, stats.dominant.b]
        .map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
      const buffers = new Map<number, Buffer>();
      let dimensions = { width: metadata.width, height: metadata.height };
      for (const width of IMAGE_WIDTHS) {
        const result = await sharp(file.buffer, { limitInputPixels: 60_000_000, failOn: 'error' })
          .rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 84 })
          .toBuffer({ resolveWithObject: true });
        buffers.set(width, result.data);
        if (width === 1600) dimensions = { width: result.info.width, height: result.info.height };
      }
      const blur = await sharp(file.buffer, { limitInputPixels: 60_000_000, failOn: 'error' })
        .rotate().resize({ width: 24, height: 24, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 35 }).toBuffer();
      prepared = { buffers, dimensions, dominantColor, blur };
    } catch {
      throw new BadRequestException('That image could not be decoded or processed. Upload a valid JPG, PNG or WEBP image.');
    }

    const keys: string[] = [];
    const variants: Record<string, string> = {};
    try {
      for (const width of IMAGE_WIDTHS) {
        const key = `media/${randomUUID()}-${width}.webp`;
        keys.push(key);
        variants[String(width)] = await this.storage.driver.putPublic(key, prepared.buffers.get(width)!, 'image/webp');
      }
      const url = variants['1600'];
      const asset = await this.prisma.mediaAsset.create({
        data: {
          kind: 'IMAGE', url, srcSet: variants, ...prepared.dimensions,
          blurDataUrl: `data:image/webp;base64,${prepared.blur.toString('base64')}`,
          dominantColor: prepared.dominantColor, alt: '', sizeBytes: file.buffer.length, createdById: actor.id,
        },
      });
      await this.audit.log(actor.id, 'media.create', 'MediaAsset', asset.id, { kind: 'IMAGE', sizeBytes: file.buffer.length });
      return asset;
    } catch (error) {
      await Promise.all(keys.map((key) => this.storage.driver.deletePublic(key)));
      throw error;
    }
  }

  async updateAlt(id: string, alt: string, actor: AuthUser) {
    if (typeof alt !== 'string' || alt.length > 500) throw new BadRequestException('alt must be a string of 500 characters or fewer');
    if (!(await this.prisma.mediaAsset.findUnique({ where: { id } }))) throw new NotFoundException('Media asset not found');
    const asset = await this.prisma.mediaAsset.update({ where: { id }, data: { alt } });
    await this.audit.log(actor.id, 'media.update', 'MediaAsset', id, { alt });
    return asset;
  }

  async usage(id: string): Promise<Usage[]> {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException('Media asset not found');
    const urls = new Set<string>([asset.url]);
    if (asset.srcSet && typeof asset.srcSet === 'object' && !Array.isArray(asset.srcSet)) {
      for (const value of Object.values(asset.srcSet as Record<string, unknown>)) {
        if (typeof value === 'string') urls.add(value);
      }
    }
    const targets = new Set([...urls, id]);
    const uses: Usage[] = [];
    const [categories, items, settings] = await Promise.all([
      this.prisma.category.findMany({ select: { name: true, imageUrl: true } }),
      this.prisma.menuItem.findMany({ select: { name: true, imageUrl: true } }),
      this.prisma.setting.findMany({ select: { key: true, value: true } }),
    ]);
    for (const category of categories) {
      if (category.imageUrl && targets.has(category.imageUrl)) uses.push({ type: 'category', name: category.name });
    }
    for (const item of items) {
      if (item.imageUrl && targets.has(item.imageUrl)) uses.push({ type: 'menu item', name: item.name });
    }
    const visit = (value: unknown, key: string, path: string): void => {
      if (typeof value === 'string') {
        if (targets.has(value)) uses.push({ type: 'setting', name: key, path });
      } else if (Array.isArray(value)) {
        value.forEach((entry, index) => visit(entry, key, `${path}[${index}]`));
      } else if (value && typeof value === 'object') {
        for (const [childKey, child] of Object.entries(value)) visit(child, key, path ? `${path}.${childKey}` : childKey);
      }
    };
    for (const setting of settings) visit(setting.value, setting.key, '');
    return uses;
  }

  async remove(id: string, actor: AuthUser) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException('Media asset not found');
    const usages = await this.usage(id);
    if (usages.length) {
      throw new ConflictException({ message: 'Media asset is in use and cannot be deleted.', usages });
    }
    await this.prisma.mediaAsset.delete({ where: { id } });
    const keys = new Set<string>();
    for (const url of [asset.url, ...Object.values((asset.srcSet || {}) as Record<string, string>)]) {
      const key = publicStorageKey(url);
      if (key) keys.add(key);
    }
    await Promise.all([...keys].map((key) => this.storage.driver.deletePublic(key)));
    await this.audit.log(actor.id, 'media.delete', 'MediaAsset', id, { kind: asset.kind });
    return { ok: true };
  }
}

export { IMAGE_LIMIT, VIDEO_LIMIT };

@ApiTags('admin/media')
@AdminArea()
@Controller('admin/media')
export class AdminMediaController {
  constructor(private media: MediaService) {}

  @Post()
  @Roles(Role.OWNER, Role.MANAGER)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 10, { limits: { fileSize: IMAGE_LIMIT, files: 10 } }))
  upload(@UploadedFiles() files: Express.Multer.File[], @CurrentUser() user: AuthUser) {
    return this.media.upload(files, user);
  }

  @Get()
  @Roles(Role.OWNER, Role.MANAGER)
  list(@Query('kind') kind?: string, @Query('q') q?: string, @Query('page') page?: string) {
    return this.media.list(kind, q, page);
  }

  @Get(':id/usage')
  @Roles(Role.OWNER, Role.MANAGER)
  usage(@Param('id') id: string) { return this.media.usage(id); }

  @Patch(':id')
  @Roles(Role.OWNER, Role.MANAGER)
  updateAlt(@Param('id') id: string, @Body() body: UpdateMediaAltDto, @CurrentUser() user: AuthUser) {
    return this.media.updateAlt(id, body.alt, user);
  }

  @Delete(':id')
  @Roles(Role.OWNER, Role.MANAGER)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.media.remove(id, user);
  }
}

@Module({
  imports: [AuditModule],
  providers: [MediaService],
  controllers: [AdminMediaController],
})
export class MediaModule {}
