"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_PROOF_BYTES = exports.cookieOpts = exports.isProd = void 0;
exports.secret = secret;
exports.allowedOrigins = allowedOrigins;
exports.whatsappConfig = whatsappConfig;
const DEV_FALLBACKS = {
    JWT_ACCESS_SECRET: 'dev-access-secret-do-not-use-in-production-1234',
    JWT_SOCKET_SECRET: 'dev-socket-secret-do-not-use-in-production-1234',
    FILE_SIGNING_SECRET: 'dev-file-signing-secret-do-not-use-in-prod-1',
};
const isProd = () => process.env.NODE_ENV === 'production';
exports.isProd = isProd;
const WEAK_SECRET = /^(change-me|replace-me|local-dev|dev-|whitehouse$|admin$|secret$|password$)/i;
function secret(name) {
    const v = process.env[name];
    if (v && v.length >= 24 && !WEAK_SECRET.test(v))
        return v;
    if ((0, exports.isProd)())
        throw new Error(`${name} must be set to a strong secret (24+ chars, not a known default) in production`);
    return DEV_FALLBACKS[name];
}
const DEV_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];
function allowedOrigins() {
    const raw = [process.env.ALLOWED_ORIGINS, process.env.SITE_URL].filter(Boolean).join(',');
    if (!raw.trim())
        return (0, exports.isProd)() ? [] : [...DEV_ORIGINS];
    const origins = [];
    for (const part of raw.split(',')) {
        const value = part.trim();
        if (!value)
            continue;
        try {
            const url = new URL(value);
            if (url.protocol === 'http:' || url.protocol === 'https:')
                origins.push(url.origin);
        }
        catch {
        }
    }
    return [...new Set(origins)];
}
const cookieOpts = () => {
    const sameSite = (process.env.COOKIE_SAMESITE || 'lax');
    const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : (0, exports.isProd)() || sameSite === 'none';
    return { httpOnly: true, secure, sameSite };
};
exports.cookieOpts = cookieOpts;
exports.MAX_PROOF_BYTES = 5 * 1024 * 1024;
function whatsappConfig() {
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    const templateName = process.env.WHATSAPP_ORDER_TEMPLATE_NAME?.trim();
    const templateLanguage = process.env.WHATSAPP_ORDER_TEMPLATE_LANGUAGE?.trim();
    const graphApiVersion = process.env.WHATSAPP_GRAPH_API_VERSION?.trim();
    if (!accessToken || !phoneNumberId || !templateName || !templateLanguage || !graphApiVersion)
        return null;
    return { accessToken, phoneNumberId, templateName, templateLanguage, graphApiVersion };
}
//# sourceMappingURL=config.js.map