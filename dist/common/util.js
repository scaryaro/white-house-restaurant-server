"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.addMinutes = exports.sha256 = void 0;
exports.genOrderCode = genOrderCode;
exports.normalizeCode = normalizeCode;
exports.normalizePhone = normalizePhone;
exports.slugify = slugify;
exports.dayKey = dayKey;
const crypto_1 = require("crypto");
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
function genOrderCode() {
    let s = '';
    for (let i = 0; i < 5; i++)
        s += ALPHABET[(0, crypto_1.randomInt)(ALPHABET.length)];
    return `WH-${s}`;
}
function normalizeCode(code) {
    return (code || '').trim().toUpperCase();
}
function normalizePhone(raw, cc = process.env.DEFAULT_COUNTRY_CODE || '234') {
    if (!raw)
        return null;
    let s = raw.trim().replace(/[\s\-().]/g, '');
    if (s.startsWith('00'))
        s = '+' + s.slice(2);
    let digits;
    if (s.startsWith('+'))
        digits = s.slice(1);
    else if (s.startsWith('0'))
        digits = cc + s.slice(1);
    else if (s.startsWith(cc) && s.length >= cc.length + 9)
        digits = s;
    else
        digits = cc + s;
    if (!/^\d{10,15}$/.test(digits))
        return null;
    return '+' + digits;
}
function slugify(s) {
    return (s
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'item');
}
const sha256 = (data) => (0, crypto_1.createHash)('sha256').update(data).digest('hex');
exports.sha256 = sha256;
const addMinutes = (d, m) => new Date(d.getTime() + m * 60000);
exports.addMinutes = addMinutes;
function dayKey(d, tz) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
//# sourceMappingURL=util.js.map