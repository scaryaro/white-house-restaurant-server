import { DEFAULTS, schemas } from '../src/settings/settings.service';

describe('brand settings', () => {
  it('defaults the optional logo image to empty', () => {
    expect(DEFAULTS.brand.logoImage).toBe('');
    expect(schemas.brand.parse({ tagline: 'A welcome.', heroImage: '', aboutImage: '' }).logoImage).toBe('');
  });

  it('accepts a logo image URL', () => {
    const logoImage = '/api/v1/media/menu/logo.webp';
    expect(schemas.brand.parse({ tagline: '', logoImage, heroImage: '', aboutImage: '' }).logoImage).toBe(logoImage);
  });
});
