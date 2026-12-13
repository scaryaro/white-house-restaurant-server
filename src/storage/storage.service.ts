import { Global, Injectable, Module, NotFoundException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import { v2 as cloudinary } from 'cloudinary';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { secret } from '../config';

export interface StorageDriver {
  putPublic(key: string, body: Buffer, contentType: string): Promise<string>;
  deletePublic(key: string): Promise<void>;
  putPrivate(key: string, body: Buffer, contentType: string): Promise<void>;
  privateUrl(key: string, ttlSeconds: number): Promise<string>;
  deletePrivate(key: string): Promise<void>;
}

const SAFE_KEY = /^[a-zA-Z0-9/_.-]+$/;
export const assertSafeKey = (key: string) => {
  if (!SAFE_KEY.test(key) || key.includes('..') || key.startsWith('/')) throw new NotFoundException();
};

export const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf',
};
export const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf',
};

function mediaResourceType(key: string): 'image' | 'video' | 'raw' {
  const extension = path.extname(key).slice(1).toLowerCase();
  if (['jpg', 'jpeg', 'png', 'webp'].includes(extension)) return 'image';
  if (['mp4', 'webm'].includes(extension)) return 'video';
  return 'raw';
}

function cloudinaryPublicId(key: string, resourceType: 'image' | 'video' | 'raw') {
  const normalized = key.replace(/\\/g, '/');
  return resourceType === 'raw' ? normalized : normalized.replace(/\.[^.]+$/, '');
}

export function publicStorageKey(url: string): string | null {
  const localMarker = '/api/v1/media/';
  const localIndex = url.indexOf(localMarker);
  if (localIndex >= 0) return decodeURIComponent(url.slice(localIndex + localMarker.length));
  const cloudinaryMarker = '/upload/';
  const cloudinaryIndex = url.indexOf(cloudinaryMarker);
  if (cloudinaryIndex >= 0) {
    const pathAfterUpload = url.slice(cloudinaryIndex + cloudinaryMarker.length).split('?')[0];
    return decodeURIComponent(pathAfterUpload.replace(/^v\d+\//, ''));
  }
  const publicIndex = url.indexOf('/public/');
  if (publicIndex >= 0) return decodeURIComponent(url.slice(publicIndex + '/public/'.length).split('?')[0]);
  return null;
}

export const uploadRoot = () => path.resolve(process.env.UPLOAD_DIR || './uploads');

export function signKey(key: string, exp: number): string {
  return createHmac('sha256', secret('FILE_SIGNING_SECRET')).update(`${key}.${exp}`).digest('base64url');
}
export function verifySignedKey(key: string, exp: number, sig: string): boolean {
  if (!key || !exp || !sig || exp < Date.now() / 1000) return false;
  const a = Buffer.from(signKey(key, exp));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

class LocalDriver implements StorageDriver {
  private file(scope: 'public' | 'private', key: string) {
    assertSafeKey(key);
    return path.join(uploadRoot(), scope, key);
  }
  async putPublic(key: string, body: Buffer) {
    const f = this.file('public', key);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, body);
    return `/api/v1/media/${key}`;
  }
  async deletePublic(key: string) { await fs.rm(this.file('public', key), { force: true }); }
  async putPrivate(key: string, body: Buffer) {
    const f = this.file('private', key);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, body);
  }
  async privateUrl(key: string, ttlSeconds: number) {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    return `/api/v1/files/view?key=${encodeURIComponent(key)}&exp=${exp}&sig=${signKey(key, exp)}`;
  }
  async deletePrivate(key: string) { await fs.rm(this.file('private', key), { force: true }); }
  async readPrivate(key: string) { return fs.readFile(this.file('private', key)); }
}

class S3Driver implements StorageDriver {
  private s3 = new S3Client({
    region: process.env.S3_REGION || 'auto',
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: !!process.env.S3_ENDPOINT,
    credentials: process.env.S3_ACCESS_KEY_ID
      ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '' }
      : undefined,
  });
  private bucket = process.env.S3_BUCKET || '';
  async putPublic(key: string, body: Buffer, contentType: string) {
    await this.s3.send(new PutObjectCommand({
      Bucket: this.bucket, Key: `public/${key}`, Body: body, ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    }));
    const base = (process.env.S3_PUBLIC_BASE_URL || '').replace(/\/$/, '');
    return `${base}/public/${key}`;
  }
  async deletePublic(key: string) { await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: `public/${key}` })); }
  async putPrivate(key: string, body: Buffer, contentType: string) {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: `private/${key}`, Body: body, ContentType: contentType }));
  }
  privateUrl(key: string, ttlSeconds: number) {
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucket, Key: `private/${key}` }), { expiresIn: ttlSeconds });
  }
  async deletePrivate(key: string) { await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: `private/${key}` })); }
}

class CloudinaryDriver implements StorageDriver {
  constructor() {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
      throw new Error('CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET are required when STORAGE_DRIVER=cloudinary');
    }
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  }

  private upload(key: string, body: Buffer, contentType: string, type: 'upload' | 'authenticated') {
    assertSafeKey(key);
    const resourceType = mediaResourceType(key);
    return new Promise<string>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream({
        public_id: cloudinaryPublicId(key, resourceType),
        resource_type: resourceType,
        type,
        overwrite: false,
        unique_filename: false,
      }, (error, result) => {
        if (error) return reject(error);
        if (!result?.secure_url) return reject(new Error('Cloudinary returned no secure asset URL'));
        resolve(result.secure_url);
      });
      uploadStream.on('error', reject);
      Readable.from([body]).pipe(uploadStream);
    });
  }

  putPublic(key: string, body: Buffer, contentType: string) {
    return this.upload(key, body, contentType, 'upload');
  }

  async deletePublic(key: string) {
    assertSafeKey(key);
    const resourceType = mediaResourceType(key);
    const result = await cloudinary.uploader.destroy(cloudinaryPublicId(key, resourceType), {
      resource_type: resourceType, type: 'upload', invalidate: true,
    });
    if (result.result !== 'ok' && result.result !== 'not found') {
      throw new Error(`Cloudinary public asset deletion failed: ${result.result}`);
    }
  }

  async putPrivate(key: string, body: Buffer, contentType: string) {
    await this.upload(key, body, contentType, 'authenticated');
  }

  privateUrl(key: string, ttlSeconds: number) {
    assertSafeKey(key);
    const resourceType = mediaResourceType(key);
    const extension = path.extname(key).slice(1).toLowerCase();
    return Promise.resolve(cloudinary.utils.private_download_url(
      cloudinaryPublicId(key, resourceType),
      extension,
      {
        expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
        resource_type: resourceType,
        type: 'authenticated',
      },
    ));
  }

  async deletePrivate(key: string) {
    assertSafeKey(key);
    const resourceType = mediaResourceType(key);
    const result = await cloudinary.uploader.destroy(cloudinaryPublicId(key, resourceType), {
      resource_type: resourceType, type: 'authenticated', invalidate: true,
    });
    if (result.result !== 'ok' && result.result !== 'not found') {
      throw new Error(`Cloudinary private asset deletion failed: ${result.result}`);
    }
  }
}

@Injectable()
export class StorageService {
  readonly isLocal = (process.env.STORAGE_DRIVER || 'local') === 'local';
  readonly driver: StorageDriver = (() => {
    const selected = process.env.STORAGE_DRIVER || 'local';
    if (selected === 'local') return new LocalDriver();
    if (selected === 's3') return new S3Driver();
    if (selected === 'cloudinary') return new CloudinaryDriver();
    throw new Error(`Unsupported STORAGE_DRIVER: ${selected}`);
  })();
  readPrivateLocal(key: string) { return (this.driver as LocalDriver).readPrivate(key); }
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
