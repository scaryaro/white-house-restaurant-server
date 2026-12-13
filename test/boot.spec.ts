import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

/** Boots the real Nest app (all modules, guards, pipes) with an in-memory Prisma stub. */
jest.setTimeout(20_000);

describe('app boot + HTTP surface', () => {
  let app: INestApplication;
  let base: string;
  const prismaStub = {
    $connect: async () => undefined, $disconnect: async () => undefined, $queryRaw: async () => [{ '?column?': 1 }],
    setting: { findMany: async () => [] }, category: { findMany: async () => [] },
    adminUser: { findUnique: async () => null, update: async () => ({}) },
    refreshToken: { deleteMany: async () => ({}) }, auditLog: { create: async () => ({}) },
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PrismaService).useValue(prismaStub).compile();
    app = mod.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0);
    base = (await app.getUrl()).replace('[::1]', 'localhost') + '/api/v1';
  });
  afterAll(async () => { await app?.close(); });

  const call = (path: string, init?: RequestInit) => fetch(base + path, init);

  it('serves health, public settings (with defaults) and an empty menu', async () => {
    expect((await call('/health')).status).toBe(200);
    const s: any = await (await call("/settings")).json();
    expect(s.store.currency).toBe('NGN');
    expect(typeof s.isOpenNow).toBe('boolean');
    expect(s.bank.accountNumber).toBeDefined();
    expect(await (await call('/menu')).json()).toEqual([]);
  });

  it('protects every admin route without a session', async () => {
    for (const p of ['/admin/orders', '/admin/menu', '/admin/settings', '/admin/staff', '/admin/analytics/overview', '/admin/audit', '/admin/customers']) {
      expect((await call(p)).status).toBe(401);
    }
  });

  it('blocks state-changing admin calls that lack the CSRF header', async () => {
    const r = await call('/admin/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@b.co', password: 'x' }) });
    expect(r.status).toBe(403);
    const bad = await call('/admin/orders/x/payment/approve', { method: 'POST', headers: { 'x-requested-with': 'whitehouse', origin: 'https://evil.example' } });
    expect([401, 403]).toContain(bad.status);
  });

  it('rejects bad logins without revealing whether the account exists', async () => {
    const r = await call('/admin/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'whitehouse' }, body: JSON.stringify({ email: 'nobody@example.com', password: 'whatever' }) });
    expect(r.status).toBe(401);
    expect(((await r.json()) as any).message).toBe('Invalid email or password');
  });

  it('refuses an order with no proof file or a malformed payload', async () => {
    const fd = new FormData();
    fd.append('payload', JSON.stringify({ customerName: 'A', lines: [] }));
    expect((await call('/orders', { method: 'POST', body: fd })).status).toBe(400);
    const fd2 = new FormData(); fd2.append('payload', 'not json');
    expect((await call('/orders', { method: 'POST', body: fd2 })).status).toBe(400);
  });

  it('does not serve proof files without a valid signature', async () => {
    expect((await call('/files/view?key=proofs/2026-12/x.png&exp=9999999999&sig=bad')).status).toBe(403);
    expect((await call('/files/view?key=../../etc/passwd&exp=1&sig=x')).status).toBe(404);
  });
});
