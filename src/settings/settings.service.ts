import { BadRequestException, Body, Controller, Get, Injectable, Module, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { AdminArea, AuthUser, CurrentUser, Roles } from '../common/auth';
import { Hours, isWithinHours } from '../common/hours';
import { AuditModule, AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { whatsappConfig } from '../config';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const day = z.object({ closed: z.boolean(), open: hhmm, close: hhmm });

export const schemas = {
  bank: z.object({
    bankName: z.string().trim().min(2).max(80),
    accountNumber: z.string().trim().min(6).max(30),
    accountName: z.string().trim().min(2).max(100),
    note: z.string().max(300).default(''),
  }),
  store: z.object({
    isOpen: z.boolean(),
    currency: z.string().length(3),
    locale: z.string().min(2).max(20),
    timezone: z.string().min(3).max(60),
    announcement: z.object({ enabled: z.boolean(), text: z.string().max(240) }),
    phone: z.string().max(30).default(''),
    whatsapp: z.string().max(30).default(''),
    email: z.string().max(120).default(''),
    address: z.string().max(240).default(''),
    prepMinutes: z.number().int().min(5).max(240).default(35),
  }),
  delivery: z.object({
    deliveryEnabled: z.boolean(),
    pickupEnabled: z.boolean(),
    baseFeeMinor: z.number().int().min(0),
    freeAboveMinor: z.number().int().min(0).nullable(),
    minOrderMinor: z.number().int().min(0),
    zones: z.array(z.object({ name: z.string().trim().min(1).max(60), feeMinor: z.number().int().min(0) })).max(40),
  }),
  hours: z.object({ sun: day, mon: day, tue: day, wed: day, thu: day, fri: day, sat: day }),
  brand: z.object({
    tagline: z.string().max(160).default(''),
    logoImage: z.string().max(500).default(''),
    heroImage: z.string().max(500).default(''),
    aboutImage: z.string().max(500).default(''),
  }),
  assistant: z.object({
    enabled: z.boolean(),
    name: z.string().trim().min(1).max(80),
    tone: z.string().trim().min(1).max(500),
    afterHoursMessage: z.string().trim().max(240),
  }),
};
export type SettingKey = keyof typeof schemas;
export type StoreSettings = z.infer<typeof schemas.store>;
export type DeliverySettings = z.infer<typeof schemas.delivery>;
export type AllSettings = { [K in SettingKey]: z.infer<(typeof schemas)[K]> };

const open = { closed: false, open: '10:00', close: '22:00' };
export const DEFAULTS: AllSettings = {
  bank: { bankName: 'Set your bank in Admin > Settings', accountNumber: '0000000000', accountName: 'White House', note: 'Use your name or phone number as the transfer narration.' },
  store: {
    isOpen: true, currency: 'NGN', locale: 'en-NG', timezone: 'Africa/Lagos',
    announcement: { enabled: false, text: '' }, phone: '', whatsapp: '', email: '', address: '', prepMinutes: 35,
  },
  delivery: { deliveryEnabled: true, pickupEnabled: true, baseFeeMinor: 150000, freeAboveMinor: null, minOrderMinor: 0, zones: [] },
  hours: { sun: open, mon: open, tue: open, wed: open, thu: open, fri: open, sat: open },
  brand: { tagline: 'A table, a house, a welcome.', logoImage: '', heroImage: '', aboutImage: '' },
  assistant: {
    enabled: true,
    name: 'White House Assistant',
    tone: 'Warm, helpful, concise, and respectful.',
    afterHoursMessage: 'We are currently closed. Our team will be happy to help during opening hours.',
  },
};

@Injectable()
export class SettingsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async getAll(): Promise<AllSettings> {
    const rows = await this.prisma.setting.findMany();
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(schemas) as SettingKey[]) {
      const row = rows.find((r) => r.key === k);
      const merged = { ...(DEFAULTS[k] as object), ...((row?.value as object) || {}) };
      const parsed = schemas[k].safeParse(merged);
      out[k] = parsed.success ? parsed.data : DEFAULTS[k];
    }
    return out as AllSettings;
  }

  isOpenAt(s: AllSettings, date = new Date()) {
    return s.store.isOpen && isWithinHours(s.hours as Hours, s.store.timezone, date);
  }

  async publicView() {
    const s = await this.getAll();
    return { ...s, isOpenNow: this.isOpenAt(s), whatsappUpdatesEnabled: !!whatsappConfig(), serverTime: new Date().toISOString() };
  }

  async update(key: SettingKey, value: unknown, actor: AuthUser) {
    const schema = schemas[key];
    if (!schema) throw new BadRequestException('Unknown setting');
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    const before = (await this.getAll())[key];
    await this.prisma.setting.upsert({ where: { key }, create: { key, value: parsed.data }, update: { value: parsed.data } });
    await this.audit.log(actor.id, `settings.${key}.update`, 'Setting', key, { before, after: parsed.data } as never);
    return parsed.data;
  }
}

@ApiTags('settings')
@Controller('settings')
export class PublicSettingsController {
  constructor(private settings: SettingsService) {}
  @Get() get() { return this.settings.publicView(); }
}

@ApiTags('admin/settings')
@AdminArea()
@Controller('admin/settings')
export class AdminSettingsController {
  constructor(private settings: SettingsService) {}
  @Get() all() { return this.settings.getAll(); }
  @Put(':key') @Roles(Role.OWNER, Role.MANAGER)
  put(@Param('key') key: SettingKey, @Body() body: unknown, @CurrentUser() user: AuthUser) {
    return this.settings.update(key, body, user);
  }
}

@Module({
  imports: [AuditModule],
  providers: [SettingsService],
  controllers: [PublicSettingsController, AdminSettingsController],
  exports: [SettingsService],
})
export class SettingsModule {}
