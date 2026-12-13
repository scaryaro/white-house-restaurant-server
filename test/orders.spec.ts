import { OrdersService } from '../src/orders/orders.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { DEFAULTS, SettingsService } from '../src/settings/settings.service';
import { AuditService } from '../src/audit/audit.service';
import { StorageService } from '../src/storage/storage.service';
import { EventsGateway } from '../src/orders/events.gateway';
import { WhatsAppNotificationsService } from '../src/orders/whatsapp-notifications.service';

describe('OrdersService.create', () => {
  it('accepts an ASAP order while the store is marked closed', async () => {
    const item = {
      id: 'dish-1', name: 'Test dish', priceMinor: 100, isAvailable: true,
      category: { isActive: true }, optionGroups: [],
    };
    const createdOrder = {
      id: 'order-1', code: 'WH-ABCDE', customerName: 'Test customer', phone: '+2348012345678',
      fulfillment: 'PICKUP', status: 'AWAITING_VERIFICATION', totalMinor: 100,
      createdAt: new Date(), scheduledFor: null, deliveryZone: null,
      items: [{ quantity: 1 }], proofs: [],
    };
    const prisma = {
      menuItem: { findMany: jest.fn().mockResolvedValue([item]) },
      order: { create: jest.fn().mockResolvedValue(createdOrder) },
    };
    const settings = {
      getAll: jest.fn().mockResolvedValue({ ...DEFAULTS, store: { ...DEFAULTS.store, isOpen: false } }),
      isOpenAt: jest.fn().mockReturnValue(false),
    };
    const storage = { driver: { putPrivate: jest.fn(), deletePrivate: jest.fn() } };
    const gateway = { emitAdmin: jest.fn() };
    const service = new OrdersService(
      prisma as unknown as PrismaService,
      settings as unknown as SettingsService,
      storage as unknown as StorageService,
      {} as AuditService,
      gateway as unknown as EventsGateway,
      { sendOrderUpdate: jest.fn() } as unknown as WhatsAppNotificationsService,
    );
    const buffer = Buffer.from('%PDF-1.7\nProof data');
    const file = {
      buffer, size: buffer.length, originalname: 'proof.pdf', encoding: '7bit', mimetype: 'application/pdf',
      destination: '', filename: '', path: '',
    } as Express.Multer.File;

    await expect(service.create({
      customerName: 'Test customer', phone: '08012345678', fulfillment: 'PICKUP',
      lines: [{ itemId: 'dish-1', quantity: 1, choiceIds: [] }], expectedTotalMinor: 100,
    }, file)).resolves.toEqual({ code: 'WH-ABCDE', totalMinor: 100, status: 'AWAITING_VERIFICATION' });
    expect(settings.isOpenAt).not.toHaveBeenCalled();
  });
});
