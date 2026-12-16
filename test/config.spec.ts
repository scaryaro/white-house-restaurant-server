import { allowedOrigins } from '../src/config';

describe('allowedOrigins', () => {
  const keys = ['ALLOWED_ORIGINS', 'SITE_URL', 'NODE_ENV'];
  const original = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  afterEach(() => {
    for (const k of keys) {
      const v = original[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('normalises commas, whitespace and trailing slashes', () => {
    process.env.NODE_ENV = 'production';
    process.env.ALLOWED_ORIGINS = ' https://app.vercel.app/ , http://localhost:3000/path , ,not-a-url';
    delete process.env.SITE_URL;
    expect(allowedOrigins()).toEqual(['https://app.vercel.app', 'http://localhost:3000']);
  });

  it('falls back to SITE_URL and de-duplicates', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOWED_ORIGINS;
    process.env.SITE_URL = 'https://app.example.com/';
    expect(allowedOrigins()).toEqual(['https://app.example.com']);
  });

  it('defaults to localhost in development but never guesses in production', () => {
    delete process.env.ALLOWED_ORIGINS;
    delete process.env.SITE_URL;
    process.env.NODE_ENV = 'development';
    expect(allowedOrigins()).toContain('http://localhost:3000');
    process.env.NODE_ENV = 'production';
    expect(allowedOrigins()).toEqual([]);
  });
});
