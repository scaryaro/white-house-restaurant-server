import { BadRequestException } from '@nestjs/common';
import { OrdersService } from '../src/orders/orders.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/settings/settings.service';
import { AuditService } from '../src/audit/audit.service';
import { StorageService } from '../src/storage/storage.service';
import { EventsGateway } from '../src/orders/events.gateway';
import { WhatsAppNotificationsService } from '../src/orders/whatsapp-notifications.service';

describe('OrdersService cancellation requests', () => {
  const serviceFor = (prisma: Partial<PrismaService>) => new OrdersService(
    prisma as PrismaService,
    {} as SettingsService,
    {} as StorageService,
    {} as AuditService,
    { emitAdmin: jest.fn(), emitOrder: jest.fn() } as unknown as EventsGateway,
    { sendOrderUpdate: jest.fn() } as unknown as WhatsAppNotificationsService,
  );

  it('only accepts cancellation requests before payment approval', async () => {
    const prisma = {
      order: { findFirst: jest.fn().mockResolvedValue({ id: 'order-1', status: 'CONFIRMED' }) },
      $transaction: jest.fn(),
    };
    await expect(serviceFor(prisma as unknown as PrismaService).requestCancellation('WH-ABCDE', '08012345678', 'Changed my mind'))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('records an eligible request and returns its pending state', async () => {
    const createdAt = new Date();
    const base = {
      id: 'order-1', code: 'WH-ABCDE', customerName: 'Ada', phone: '2348012345678',
      status: 'AWAITING_VERIFICATION', fulfillment: 'PICKUP', createdAt, scheduledFor: null,
      rejectionReason: null, subtotalMinor: 1000, deliveryFeeMinor: 0, totalMinor: 1000,
      items: [], events: [],
    };
    const event = { type: 'CANCELLATION_REQUESTED', meta: { status: 'CANCELLATION_REQUESTED', reason: 'Changed my mind' }, createdAt };
    const tx = {
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      orderEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn((fn: (value: typeof tx) => Promise<void>) => fn(tx)),
      order: {
        findFirst: jest.fn()
          .mockResolvedValueOnce(base)
          .mockResolvedValueOnce({ ...base, status: 'CANCELLATION_REQUESTED', events: [event] }),
        findUnique: jest.fn()
          .mockResolvedValueOnce({ ...base, status: 'CANCELLATION_REQUESTED', items: [{ quantity: 1 }], proofs: [] })
          .mockResolvedValueOnce({ ...base, status: 'CANCELLATION_REQUESTED', events: [event] }),
      },
    };

    const result = await serviceFor(prisma as unknown as PrismaService)
      .requestCancellation('WH-ABCDE', '08012345678', 'Changed my mind');

    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'order-1', status: 'AWAITING_VERIFICATION' },
      data: { status: 'CANCELLATION_REQUESTED' },
    });
    expect(tx.orderEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'CANCELLATION_REQUESTED' }),
    }));
    expect(result.status).toBe('CANCELLATION_REQUESTED');
    expect(result.cancellationRequest).toMatchObject({ state: 'PENDING', reason: 'Changed my mind' });
  });
});
