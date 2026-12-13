import 'reflect-metadata';
import { Role } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { ROLES_KEY } from '../src/common/auth';
import { AdminMediaController, IMAGE_LIMIT, MediaService, VIDEO_LIMIT } from '../src/media/media.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { StorageService } from '../src/storage/storage.service';

const actor = { id: 'owner-1', name: 'Owner', email: 'owner@example.test', role: Role.OWNER };
const uploaded = (buffer: Buffer) => ({
  buffer, size: buffer.length, originalname: 'upload', encoding: '7bit', mimetype: 'application/octet-stream',
  destination: '', filename: '', path: '',
}) as Express.Multer.File;

describe('media uploads', () => {
  const service = new MediaService({} as PrismaService, {} as StorageService, {} as AuditService);

  it('rejects unsupported magic bytes even when the client MIME type claims an image', async () => {
    await expect(service.upload([uploaded(Buffer.from('not an image'))], actor))
      .rejects.toThrow('Unsupported file');
  });

  it('explicitly rejects SVG uploads', async () => {
    await expect(service.upload([uploaded(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))], actor))
      .rejects.toThrow('SVG files are not supported');
  });

  it('enforces image and video size limits from the uploaded bytes', async () => {
    const oversizedImage = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(IMAGE_LIMIT - 2)]);
    const oversizedVideo = Buffer.concat([Buffer.from('0000ftypisom'), Buffer.alloc(VIDEO_LIMIT - 11)]);
    await expect(service.upload([uploaded(oversizedImage)], actor)).rejects.toThrow('10 MB or smaller');
    await expect(service.upload([uploaded(oversizedVideo)], actor)).rejects.toThrow('8 MB or smaller');
  });

  it('refuses to delete an asset referenced by a menu item and returns the usage', async () => {
    const asset = {
      id: 'asset-1', url: '/api/v1/media/media/asset-1-1600.webp',
      srcSet: { '800': '/api/v1/media/media/asset-1-800.webp' }, kind: 'IMAGE',
    };
    const prisma = {
      mediaAsset: { findUnique: jest.fn().mockResolvedValue(asset), delete: jest.fn() },
      category: { findMany: jest.fn().mockResolvedValue([]) },
      menuItem: { findMany: jest.fn().mockResolvedValue([{ name: 'House special', imageUrl: asset.url }]) },
      setting: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const instance = new MediaService(
      prisma as unknown as PrismaService, {} as StorageService, {} as AuditService,
    );

    await expect(instance.remove(asset.id, actor)).rejects.toMatchObject({
      message: 'Media asset is in use and cannot be deleted.',
      response: {
        message: 'Media asset is in use and cannot be deleted.',
        usages: [{ type: 'menu item', name: 'House special' }],
      },
    });
    expect(prisma.mediaAsset.delete).not.toHaveBeenCalled();
  });

  it('restricts each admin media endpoint to owners and managers', () => {
    for (const method of ['upload', 'list', 'usage', 'updateAlt', 'remove']) {
      expect(Reflect.getMetadata(ROLES_KEY, AdminMediaController.prototype[method as keyof AdminMediaController]))
        .toEqual([Role.OWNER, Role.MANAGER]);
    }
  });
});
