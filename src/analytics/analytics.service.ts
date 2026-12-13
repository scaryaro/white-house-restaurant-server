import { Controller, Get, Header, Injectable, Module, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { OrderStatus, Role } from '@prisma/client';
import { Response } from 'express';
import { AdminArea, Roles } from '../common/auth';
import { localParts, DAYS } from '../common/hours';
import { dayKey } from '../common/util';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsModule, SettingsService } from '../settings/settings.service';

const REVENUE: OrderStatus[] = ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED'];
const pct = (cur: number, prev: number) => (prev === 0 ? (cur > 0 ? 100 : 0) : Math.round(((cur - prev) / prev) * 100));
const csvCell = (v: unknown) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formulas
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService, private settings: SettingsService) {}

  async overview(daysRaw: number) {
    const days = [7, 30, 90].includes(daysRaw) ? daysRaw : 7;
    const { store } = await this.settings.getAll();
    const tz = store.timezone;
    const now = new Date();
    const since = new Date(now.getTime() - (days + 1) * 86400000);
    const orders = await this.prisma.order.findMany({
      where: { createdAt: { gte: since } },
      select: { id: true, status: true, totalMinor: true, createdAt: true, confirmedAt: true, readyAt: true, items: { select: { itemName: true, quantity: true, lineTotalMinor: true } } },
    });
    const today = dayKey(now, tz);
    const yesterday = dayKey(new Date(now.getTime() - 86400000), tz);
    const series = new Map<string, { date: string; orders: number; revenueMinor: number }>();
    for (let i = days - 1; i >= 0; i--) {
      const k = dayKey(new Date(now.getTime() - i * 86400000), tz);
      series.set(k, { date: k, orders: 0, revenueMinor: 0 });
    }
    const heat = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
    const top = new Map<string, { name: string; quantity: number; revenueMinor: number }>();
    const prep: number[] = [];
    let ordersToday = 0, ordersYesterday = 0, revToday = 0, revYesterday = 0;

    for (const o of orders) {
      const k = dayKey(o.createdAt, tz);
      const paid = REVENUE.includes(o.status);
      const counted = o.status !== 'CANCELLED' && o.status !== 'PAYMENT_REJECTED';
      if (k === today && counted) { ordersToday++; if (paid) revToday += o.totalMinor; }
      if (k === yesterday && counted) { ordersYesterday++; if (paid) revYesterday += o.totalMinor; }
      const bucket = series.get(k);
      if (bucket && counted) {
        bucket.orders++;
        if (paid) bucket.revenueMinor += o.totalMinor;
        const p = localParts(o.createdAt, tz);
        heat[DAYS.indexOf(p.day)][Math.floor(p.minutes / 60)]++;
      }
      if (bucket && paid) for (const it of o.items) {
        const t = top.get(it.itemName) ?? { name: it.itemName, quantity: 0, revenueMinor: 0 };
        t.quantity += it.quantity; t.revenueMinor += it.lineTotalMinor; top.set(it.itemName, t);
      }
      if (o.confirmedAt && o.readyAt && bucket) prep.push((o.readyAt.getTime() - o.confirmedAt.getTime()) / 60000);
    }
    const pending = await this.prisma.order.count({ where: { status: { in: ['AWAITING_VERIFICATION', 'CANCELLATION_REQUESTED'] } } });
    return {
      currency: store.currency, locale: store.locale, days,
      kpis: {
        ordersToday, ordersTodayChange: pct(ordersToday, ordersYesterday),
        revenueTodayMinor: revToday, revenueTodayChange: pct(revToday, revYesterday),
        pendingVerifications: pending,
        avgPrepMinutes: prep.length ? Math.round(prep.reduce((a, b) => a + b, 0) / prep.length) : null,
      },
      series: Array.from(series.values()),
      topItems: Array.from(top.values()).sort((a, b) => b.quantity - a.quantity).slice(0, 8),
      heatmap: { days: DAYS, grid: heat },
    };
  }

  async customers(q?: string) {
    const groups = await this.prisma.order.groupBy({
      by: ['phone'], _count: { _all: true }, _sum: { totalMinor: true }, _max: { createdAt: true },
      where: q ? { OR: [{ phone: { contains: q.replace(/[^\d+]/g, '') || '__none__' } }, { customerName: { contains: q, mode: 'insensitive' } }] } : undefined,
      orderBy: { _max: { createdAt: 'desc' } }, take: 300,
    });
    const names = await this.prisma.order.findMany({
      where: { phone: { in: groups.map((g) => g.phone) } }, distinct: ['phone'], orderBy: { createdAt: 'desc' }, select: { phone: true, customerName: true },
    });
    const nameBy = new Map(names.map((n) => [n.phone, n.customerName]));
    return groups.map((g) => ({
      phone: g.phone, name: nameBy.get(g.phone) ?? '', orders: g._count._all, totalMinor: g._sum.totalMinor ?? 0, lastOrderAt: g._max.createdAt,
    }));
  }

  async ordersCsv(from?: string, to?: string) {
    const where = { createdAt: { gte: from ? new Date(from) : undefined, lte: to ? new Date(`${to}T23:59:59.999Z`) : undefined } };
    const rows = await this.prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, take: 20000, include: { items: true } });
    const head = ['Code', 'Created', 'Status', 'Customer', 'Phone', 'Fulfillment', 'Zone', 'Items', 'Subtotal', 'Delivery fee', 'Total'];
    const lines = rows.map((o) => [
      o.code, o.createdAt.toISOString(), o.status, o.customerName, o.phone, o.fulfillment, o.deliveryZone ?? '',
      o.items.map((i) => `${i.quantity}x ${i.itemName}`).join('; '), o.subtotalMinor / 100, o.deliveryFeeMinor / 100, o.totalMinor / 100,
    ].map(csvCell).join(','));
    return [head.join(','), ...lines].join('\n');
  }
}

@ApiTags('admin/analytics')
@AdminArea()
@Controller('admin')
export class AnalyticsController {
  constructor(private a: AnalyticsService) {}
  @Get('analytics/overview') overview(@Query('days') days = '7') { return this.a.overview(Number(days)); }
  @Get('customers') @Roles(Role.OWNER, Role.MANAGER) customers(@Query('q') q?: string) { return this.a.customers(q); }
  @Get('reports/orders.csv') @Roles(Role.OWNER, Role.MANAGER) @Header('Content-Type', 'text/csv; charset=utf-8')
  async csv(@Query('from') from: string, @Query('to') to: string, @Res() res: Response) {
    res.setHeader('Content-Disposition', 'attachment; filename="white-house-orders.csv"');
    res.send(await this.a.ordersCsv(from, to));
  }
}

@Module({ imports: [SettingsModule], providers: [AnalyticsService], controllers: [AnalyticsController] })
export class AnalyticsModule {}
