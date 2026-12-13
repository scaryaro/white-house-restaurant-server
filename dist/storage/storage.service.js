"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.StorageModule = exports.StorageService = exports.uploadRoot = exports.EXT_MIME = exports.MIME_EXT = exports.assertSafeKey = void 0;
exports.publicStorageKey = publicStorageKey;
exports.signKey = signKey;
exports.verifySignedKey = verifySignedKey;
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const fs_1 = require("fs");
const path = __importStar(require("path"));
const stream_1 = require("stream");
const cloudinary_1 = require("cloudinary");
const client_s3_1 = require("@aws-sdk/client-s3");
const s3_request_presigner_1 = require("@aws-sdk/s3-request-presigner");
const config_1 = require("../config");
const SAFE_KEY = /^[a-zA-Z0-9/_.-]+$/;
const assertSafeKey = (key) => {
    if (!SAFE_KEY.test(key) || key.includes('..') || key.startsWith('/'))
        throw new common_1.NotFoundException();
};
exports.assertSafeKey = assertSafeKey;
exports.MIME_EXT = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf',
};
exports.EXT_MIME = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf',
};
function mediaResourceType(key) {
    const extension = path.extname(key).slice(1).toLowerCase();
    if (['jpg', 'jpeg', 'png', 'webp'].includes(extension))
        return 'image';
    if (['mp4', 'webm'].includes(extension))
        return 'video';
    return 'raw';
}
function cloudinaryPublicId(key, resourceType) {
    const normalized = key.replace(/\\/g, '/');
    return resourceType === 'raw' ? normalized : normalized.replace(/\.[^.]+$/, '');
}
function publicStorageKey(url) {
    const localMarker = '/api/v1/media/';
    const localIndex = url.indexOf(localMarker);
    if (localIndex >= 0)
        return decodeURIComponent(url.slice(localIndex + localMarker.length));
    const cloudinaryMarker = '/upload/';
    const cloudinaryIndex = url.indexOf(cloudinaryMarker);
    if (cloudinaryIndex >= 0) {
        const pathAfterUpload = url.slice(cloudinaryIndex + cloudinaryMarker.length).split('?')[0];
        return decodeURIComponent(pathAfterUpload.replace(/^v\d+\//, ''));
    }
    const publicIndex = url.indexOf('/public/');
    if (publicIndex >= 0)
        return decodeURIComponent(url.slice(publicIndex + '/public/'.length).split('?')[0]);
    return null;
}
const uploadRoot = () => path.resolve(process.env.UPLOAD_DIR || './uploads');
exports.uploadRoot = uploadRoot;
function signKey(key, exp) {
    return (0, crypto_1.createHmac)('sha256', (0, config_1.secret)('FILE_SIGNING_SECRET')).update(`${key}.${exp}`).digest('base64url');
}
function verifySignedKey(key, exp, sig) {
    if (!key || !exp || !sig || exp < Date.now() / 1000)
        return false;
    const a = Buffer.from(signKey(key, exp));
    const b = Buffer.from(sig);
    return a.length === b.length && (0, crypto_1.timingSafeEqual)(a, b);
}
class LocalDriver {
    file(scope, key) {
        (0, exports.assertSafeKey)(key);
        return path.join((0, exports.uploadRoot)(), scope, key);
    }
    async putPublic(key, body) {
        const f = this.file('public', key);
        await fs_1.promises.mkdir(path.dirname(f), { recursive: true });
        await fs_1.promises.writeFile(f, body);
        return `/api/v1/media/${key}`;
    }
    async deletePublic(key) { await fs_1.promises.rm(this.file('public', key), { force: true }); }
    async putPrivate(key, body) {
        const f = this.file('private', key);
        await fs_1.promises.mkdir(path.dirname(f), { recursive: true });
        await fs_1.promises.writeFile(f, body);
    }
    async privateUrl(key, ttlSeconds) {
        const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
        return `/api/v1/files/view?key=${encodeURIComponent(key)}&exp=${exp}&sig=${signKey(key, exp)}`;
    }
    async deletePrivate(key) { await fs_1.promises.rm(this.file('private', key), { force: true }); }
    async readPrivate(key) { return fs_1.promises.readFile(this.file('private', key)); }
}
class S3Driver {
    s3 = new client_s3_1.S3Client({
        region: process.env.S3_REGION || 'auto',
        endpoint: process.env.S3_ENDPOINT || undefined,
        forcePathStyle: !!process.env.S3_ENDPOINT,
        credentials: process.env.S3_ACCESS_KEY_ID
            ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '' }
            : undefined,
    });
    bucket = process.env.S3_BUCKET || '';
    async putPublic(key, body, contentType) {
        await this.s3.send(new client_s3_1.PutObjectCommand({
            Bucket: this.bucket, Key: `public/${key}`, Body: body, ContentType: contentType,
            CacheControl: 'public, max-age=31536000, immutable',
        }));
        const base = (process.env.S3_PUBLIC_BASE_URL || '').replace(/\/$/, '');
        return `${base}/public/${key}`;
    }
    async deletePublic(key) { await this.s3.send(new client_s3_1.DeleteObjectCommand({ Bucket: this.bucket, Key: `public/${key}` })); }
    async putPrivate(key, body, contentType) {
        await this.s3.send(new client_s3_1.PutObjectCommand({ Bucket: this.bucket, Key: `private/${key}`, Body: body, ContentType: contentType }));
    }
    privateUrl(key, ttlSeconds) {
        return (0, s3_request_presigner_1.getSignedUrl)(this.s3, new client_s3_1.GetObjectCommand({ Bucket: this.bucket, Key: `private/${key}` }), { expiresIn: ttlSeconds });
    }
    async deletePrivate(key) { await this.s3.send(new client_s3_1.DeleteObjectCommand({ Bucket: this.bucket, Key: `private/${key}` })); }
}
class CloudinaryDriver {
    constructor() {
        const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
        const apiKey = process.env.CLOUDINARY_API_KEY;
        const apiSecret = process.env.CLOUDINARY_API_SECRET;
        if (!cloudName || !apiKey || !apiSecret) {
            throw new Error('CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET are required when STORAGE_DRIVER=cloudinary');
        }
        cloudinary_1.v2.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
    }
    upload(key, body, contentType, type) {
        (0, exports.assertSafeKey)(key);
        const resourceType = mediaResourceType(key);
        return new Promise((resolve, reject) => {
            const uploadStream = cloudinary_1.v2.uploader.upload_stream({
                public_id: cloudinaryPublicId(key, resourceType),
                resource_type: resourceType,
                type,
                overwrite: false,
                unique_filename: false,
            }, (error, result) => {
                if (error)
                    return reject(error);
                if (!result?.secure_url)
                    return reject(new Error('Cloudinary returned no secure asset URL'));
                resolve(result.secure_url);
            });
            uploadStream.on('error', reject);
            stream_1.Readable.from([body]).pipe(uploadStream);
        });
    }
    putPublic(key, body, contentType) {
        return this.upload(key, body, contentType, 'upload');
    }
    async deletePublic(key) {
        (0, exports.assertSafeKey)(key);
        const resourceType = mediaResourceType(key);
        const result = await cloudinary_1.v2.uploader.destroy(cloudinaryPublicId(key, resourceType), {
            resource_type: resourceType, type: 'upload', invalidate: true,
        });
        if (result.result !== 'ok' && result.result !== 'not found') {
            throw new Error(`Cloudinary public asset deletion failed: ${result.result}`);
        }
    }
    async putPrivate(key, body, contentType) {
        await this.upload(key, body, contentType, 'authenticated');
    }
    privateUrl(key, ttlSeconds) {
        (0, exports.assertSafeKey)(key);
        const resourceType = mediaResourceType(key);
        const extension = path.extname(key).slice(1).toLowerCase();
        return Promise.resolve(cloudinary_1.v2.utils.private_download_url(cloudinaryPublicId(key, resourceType), extension, {
            expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
            resource_type: resourceType,
            type: 'authenticated',
        }));
    }
    async deletePrivate(key) {
        (0, exports.assertSafeKey)(key);
        const resourceType = mediaResourceType(key);
        const result = await cloudinary_1.v2.uploader.destroy(cloudinaryPublicId(key, resourceType), {
            resource_type: resourceType, type: 'authenticated', invalidate: true,
        });
        if (result.result !== 'ok' && result.result !== 'not found') {
            throw new Error(`Cloudinary private asset deletion failed: ${result.result}`);
        }
    }
}
let StorageService = class StorageService {
    isLocal = (process.env.STORAGE_DRIVER || 'local') === 'local';
    driver = (() => {
        const selected = process.env.STORAGE_DRIVER || 'local';
        if (selected === 'local')
            return new LocalDriver();
        if (selected === 's3')
            return new S3Driver();
        if (selected === 'cloudinary')
            return new CloudinaryDriver();
        throw new Error(`Unsupported STORAGE_DRIVER: ${selected}`);
    })();
    readPrivateLocal(key) { return this.driver.readPrivate(key); }
};
exports.StorageService = StorageService;
exports.StorageService = StorageService = __decorate([
    (0, common_1.Injectable)()
], StorageService);
let StorageModule = class StorageModule {
};
exports.StorageModule = StorageModule;
exports.StorageModule = StorageModule = __decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({ providers: [StorageService], exports: [StorageService] })
], StorageModule);
//# sourceMappingURL=storage.service.js.map