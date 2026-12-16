const DEV_FALLBACKS: Record<string, string> = {
  JWT_ACCESS_SECRET: 'dev-access-secret-do-not-use-in-production-1234',
  JWT_SOCKET_SECRET: 'dev-socket-secret-do-not-use-in-production-1234',
  FILE_SIGNING_SECRET: 'dev-file-signing-secret-do-not-use-in-prod-1',
};

export const isProd = () => process.env.NODE_ENV === 'production';

const WEAK_SECRET = /^(change-me|replace-me|local-dev|dev-|whitehouse$|admin$|secret$|password$)/i;

export function secret(name: keyof typeof DEV_FALLBACKS): string {
  const v = process.env[name];
  if (v && v.length >= 24 && !WEAK_SECRET.test(v)) return v;
  if (isProd()) throw new Error(`${name} must be set to a strong secret (24+ chars, not a known default) in production`);
  return DEV_FALLBACKS[name];
}

const DEV_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];

/** Exact browser origins trusted by CORS and the CSRF guard. URL-normalised so a stray
 *  trailing slash or path in an env var cannot silently block every login. */
export function allowedOrigins(): string[] {
  const raw = [process.env.ALLOWED_ORIGINS, process.env.SITE_URL].filter(Boolean).join(',');
  if (!raw.trim()) return isProd() ? [] : [...DEV_ORIGINS];
  const origins: string[] = [];
  for (const part of raw.split(',')) {
    const value = part.trim();
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol === 'http:' || url.protocol === 'https:') origins.push(url.origin);
    } catch {
      // Malformed entries are ignored; bootstrap refuses to start in production with none left.
    }
  }
  return [...new Set(origins)];
}

export const cookieOpts = () => {
  const sameSite = (process.env.COOKIE_SAMESITE || 'lax') as 'lax' | 'strict' | 'none';
  const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd() || sameSite === 'none';
  return { httpOnly: true, secure, sameSite } as const;
};

export const MAX_PROOF_BYTES = 5 * 1024 * 1024;

export function whatsappConfig() {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const templateName = process.env.WHATSAPP_ORDER_TEMPLATE_NAME?.trim();
  const templateLanguage = process.env.WHATSAPP_ORDER_TEMPLATE_LANGUAGE?.trim();
  const graphApiVersion = process.env.WHATSAPP_GRAPH_API_VERSION?.trim();
  if (!accessToken || !phoneNumberId || !templateName || !templateLanguage || !graphApiVersion) return null;
  return { accessToken, phoneNumberId, templateName, templateLanguage, graphApiVersion };
}
