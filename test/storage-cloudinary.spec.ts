import { publicStorageKey, StorageService } from '../src/storage/storage.service';

const envKeys = ['STORAGE_DRIVER', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const;
const previousEnv = new Map<string, string | undefined>();

describe('Cloudinary storage driver', () => {
  beforeEach(() => {
    previousEnv.clear();
    for (const key of envKeys) previousEnv.set(key, process.env[key]);
    process.env.STORAGE_DRIVER = 'cloudinary';
    process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
    process.env.CLOUDINARY_API_KEY = 'test-key';
    process.env.CLOUDINARY_API_SECRET = 'test-secret';
  });

  afterEach(() => {
    for (const key of envKeys) {
      const value = previousEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('requires server-side Cloudinary credentials when selected', () => {
    delete process.env.CLOUDINARY_API_SECRET;
    expect(() => new StorageService()).toThrow('CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET');
  });

  it('creates expiring signed download URLs for authenticated proof assets', async () => {
    const storage = new StorageService();
    const link = await storage.driver.privateUrl('proofs/order-1.pdf', 300);
    const url = new URL(link);

    expect(url.pathname).toBe('/v1_1/test-cloud/raw/download');
    expect(url.searchParams.get('public_id')).toBe('proofs/order-1.pdf');
    expect(url.searchParams.get('type')).toBe('authenticated');
    expect(Number(url.searchParams.get('expires_at'))).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(url.searchParams.get('signature')).toBeTruthy();
  });

  it('resolves public URLs from local, S3-compatible and Cloudinary storage', () => {
    expect(publicStorageKey('/api/v1/media/media/image.webp')).toBe('media/image.webp');
    expect(publicStorageKey('https://cdn.example/public/media/image.webp')).toBe('media/image.webp');
    expect(publicStorageKey('https://res.cloudinary.com/test-cloud/image/upload/v123/media/image.webp'))
      .toBe('media/image.webp');
  });
});
